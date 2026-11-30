import { useState, useMemo, useCallback, useEffect } from "react";
import {
  Scale,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  MessageSquare,
  User,
  Store,
  FileText,
  Archive,
} from "lucide-react";
import { disputesAPI, getStaffToken } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { getStepUpToken } from "../utils/stepUp";
import ConfirmModal from "../components/ConfirmModal";
import StatusBadge from "../components/StatusBadge";
import EmptyState from "../components/EmptyState";
import { fmtDateTime, fmtRelative } from "../utils/date";

// Open a protected document by fetching it with the staff JWT and creating
// a temporary blob URL. The blob URL is revoked after 60 s to free memory.
async function openAuthDocument(url) {
  try {
    const token = getStaffToken();
    const res = await fetch(
      url,
      token ? { headers: { Authorization: `Bearer ${token}` } } : {},
    );
    if (!res.ok) throw new Error("Document not accessible");
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    window.open(blobUrl, "_blank");
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  } catch {
    alert("Could not open document. Please try again.");
  }
}

// ── Data hook ─────────────────────────────────────────────────────────────────
function useDisputes(archived) {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadDisputes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await disputesAPI.list({ archived });
      const raw = res.data?.data ?? res.data;
      setData(Array.isArray(raw) ? raw : []);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load disputes.");
    } finally {
      setLoading(false);
    }
  }, [archived]);

  useEffect(() => {
    setData([]);
    loadDisputes();
  }, [loadDisputes]);

  return { data, loading, error, refetch: loadDisputes };
}

// ── Constants ─────────────────────────────────────────────────────────────────
const STATUS_TABS = [
  { value: "", label: "All" },
  { value: "submitted", label: "New" },
  { value: "acknowledged", label: "Acknowledged" },
  { value: "under_review", label: "Under Review" },
  { value: "resolved", label: "Resolved" },
  { value: "rejected", label: "Rejected" },
];

const DISPUTE_TYPE_LABELS = {
  wrong_denial: "Wrong Denial",
  unauthorized_use: "Unauthorized Use",
  business_refusal: "Business Refusal",
  incorrect_db_info: "Incorrect DB Info",
  other: "Other",
};

const REQUEST_CHANNEL_LABELS = {
  in_person: "in person",
  phone: "by phone",
  written: "in writing",
};

function TypeBadge({ type }) {
  const map = {
    wrong_denial: "bg-purple-50 text-purple-700 border-purple-100",
    unauthorized_use: "bg-red-50 text-red-700 border-red-100",
    business_refusal: "bg-orange-50 text-orange-700 border-orange-100",
    incorrect_db_info: "bg-cyan-50 text-cyan-700 border-cyan-100",
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border ${map[type] ?? "bg-slate-50 text-slate-600"}`}
    >
      {DISPUTE_TYPE_LABELS[type] ?? type}
    </span>
  );
}

// ── SLA indicator ─────────────────────────────────────────────────────────────
function SlaIndicator({ dispute }) {
  if (dispute.status === "resolved" || dispute.status === "rejected")
    return null;
  const submitted = new Date(dispute.submitted_at);
  const now = new Date();
  const hoursElapsed = (now - submitted) / (1000 * 60 * 60);

  if (dispute.status === "submitted" && hoursElapsed > 24) {
    return (
      <span className="text-xs text-danger-600 font-semibold">
        ⚠ SLA Overdue (24h ack)
      </span>
    );
  }
  if (
    ["acknowledged", "under_review"].includes(dispute.status) &&
    hoursElapsed > 72
  ) {
    return (
      <span className="text-xs text-danger-600 font-semibold">
        ⚠ SLA Overdue (72h resolve)
      </span>
    );
  }
  return null;
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function DisputesPage() {
  const { user } = useAuth();
  const [showArchived, setShowArchived] = useState(false);
  const disputeScope =
    user?.portalRole === "bplo_admin"
      ? "Business Refusals"
      : user?.portalRole === "pdao_admin"
        ? "PWD Records"
        : "Senior Citizens";
  const { data: disputes, loading, error, refetch } =
    useDisputes(showArchived);
  const [statusFilter, setStatusFilter] = useState("");
  const [selected, setSelected] = useState(null);
  const [modal, setModal] = useState(null); // { dispute, action: 'acknowledge'|'resolve'|'reject' }
  const [staffResponse, setStaffResponse] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState("");
  const [toast, setToast] = useState(null);

  const filtered = useMemo(
    () => disputes.filter((d) => !statusFilter || d.status === statusFilter),
    [disputes, statusFilter],
  );

  const counts = useMemo(() => {
    const t = { "": disputes.length };
    STATUS_TABS.forEach((tab) => {
      if (tab.value) t[tab.value] = 0;
    });
    disputes.forEach((d) => {
      if (t[d.status] !== undefined) t[d.status]++;
    });
    return t;
  }, [disputes]);

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }

  async function handleClaim(claim) {
    try {
      if (claim) {
        await disputesAPI.claim(selected.id);
        showToast("Dispute claimed.");
      } else {
        await disputesAPI.release(selected.id);
        showToast("Dispute released.");
      }
      setSelected((prev) => ({
        ...prev,
        claimed_by_email: claim ? user?.email : null,
      }));
      refetch();
    } catch (err) {
      showToast(
        err.response?.data?.error ||
          err.response?.data?.message ||
          "Action failed.",
      );
    }
  }

  async function handleAction() {
    if (!modal) return;
    setActionLoading(true);
    setActionError("");
    try {
      if (modal.action === "acknowledge") {
        await disputesAPI.acknowledge(modal.dispute.id);
        showToast("Dispute acknowledged successfully.");
      } else if (modal.action === "archive") {
        const stepUpToken = await getStepUpToken(
          "Confirm your password to archive this dispute.",
          { force: true },
        );
        await disputesAPI.archive(modal.dispute.id, stepUpToken);
        showToast("Dispute archived. You can find it in Archived.");
      } else {
        const decision = modal.action === "resolve" ? "resolved" : "rejected";
        await disputesAPI.resolve(modal.dispute.id, decision, staffResponse);
        showToast(`Dispute ${decision} successfully.`);
      }
      setModal(null);
      setStaffResponse("");
      setSelected(null);
      refetch();
    } catch (err) {
      if (err.message === "cancelled") {
        setModal(null);
        return;
      }
      setActionError(
        err.response?.data?.message ||
          err.response?.data?.error ||
          "Action failed.",
      );
    } finally {
      setActionLoading(false);
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-bold leading-tight text-slate-800">
            {showArchived ? "Archived Disputes" : "Dispute Resolution"}
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-500">
            {showArchived
              ? `Previously resolved or rejected disputes (${disputeScope}). History and supporting documents are retained.`
              : `Review and resolve beneficiary disputes (${disputeScope})`}
          </p>
        </div>
        <div className="flex gap-2 self-start">
          <button
            onClick={() => {
              setShowArchived((current) => !current);
              setStatusFilter("");
              setSelected(null);
            }}
            className="btn-secondary"
          >
            {showArchived ? "Back to active" : "View archived"}
          </button>
          <button
            onClick={refetch}
            disabled={loading}
            className="btn-secondary"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />{" "}
            Refresh
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="p-4 bg-danger-50 text-danger-700 rounded-lg border border-danger-100">
          <AlertCircle className="w-5 h-5 inline mr-2" />
          {error}
        </div>
      )}

      {/* Status tabs */}
      <div className="flex gap-1 border-b border-slate-200 w-fit overflow-x-auto">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.value}
            onClick={() => setStatusFilter(tab.value)}
            className={`px-3 py-2 border-b-2 text-sm font-medium transition-colors ${
              statusFilter === tab.value
                ? `${user?.portalRole === "pdao_admin" ? "border-pdao-600 text-pdao-700" : user?.portalRole === "osca_admin" ? "border-osca-600 text-osca-700" : "border-gov-600 text-gov-700"}`
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
          >
            {tab.label}{" "}
            <span className="ml-1 font-mono text-[10px] px-1.5 py-0.5 rounded-registry bg-slate-100 text-slate-500">
              ({counts[tab.value] ?? 0})
            </span>
          </button>
        ))}
      </div>

      {/* Two-column layout: list + detail */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* List */}
        <div className="lg:col-span-2 space-y-2">
          {loading && !disputes.length ? (
            <div className="text-center py-12 text-slate-400">
              Loading disputes…
            </div>
          ) : filtered.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-registry-lg">
              <EmptyState
                icon={Scale}
                tone={
                  user?.portalRole === "pdao_admin"
                    ? "pdao"
                    : user?.portalRole === "osca_admin"
                      ? "osca"
                      : "gov"
                }
                title={showArchived ? "No archived disputes" : "No disputes found"}
                description={
                  showArchived
                    ? "Archived disputes will appear here."
                    : "There are no disputes matching this filter."
                }
              />
            </div>
          ) : (
            filtered.map((d) => (
              <button
                key={d.id}
                onClick={() => setSelected(d)}
                className={`w-full text-left p-3 rounded-registry-lg border transition-colors ${
                  selected?.id === d.id
                    ? "bg-purple-50 border-purple-200 shadow-sm"
                    : "bg-white border-slate-200 hover:border-slate-300"
                }`}
              >
                <div className="flex items-start justify-between mb-2">
                  <TypeBadge type={d.dispute_type} />
                  <StatusBadge status={d.status} />
                </div>
                {d.filed_on_behalf && (
                  <p className="inline-block text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 mb-2">
                    On behalf · {REQUEST_CHANNEL_LABELS[d.request_channel] || d.request_channel}
                  </p>
                )}
                <p className="text-sm font-medium text-slate-800 truncate">
                  <User className="w-3.5 h-3.5 inline mr-1" />
                  {d.beneficiary_deleted
                    ? "Beneficiary record deleted"
                    : d.beneficiary_name || d.beneficiary_id_number || "Unknown"}
                </p>
                <p className="text-xs text-slate-500 mt-1 truncate">
                  {d.establishment_name && (
                    <>
                      <Store className="w-3 h-3 inline mr-1" />
                      {d.establishment_name} ·{" "}
                    </>
                  )}
                  {fmtRelative(d.submitted_at)}
                </p>
                <SlaIndicator dispute={d} />
              </button>
            ))
          )}
        </div>

        {/* Detail panel */}
        <div className="lg:col-span-3">
          {selected ? (
            <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-5 sticky top-6">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs text-slate-400 font-mono tabular-nums">
                    Ref: {selected.reference_no}
                  </p>
                  <h2 className="text-lg font-bold text-slate-800 mt-1">
                    {DISPUTE_TYPE_LABELS[selected.dispute_type]}
                  </h2>
                </div>
                <StatusBadge status={selected.status} />
              </div>

              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-slate-400 text-xs mb-1">Beneficiary</p>
                  <p className="font-medium">
                    {selected.beneficiary_deleted
                      ? "Beneficiary record deleted"
                      : selected.beneficiary_name ||
                        selected.beneficiary_id_number ||
                        "—"}
                  </p>
                  {selected.beneficiary_name ? (
                    <p className="text-xs text-slate-500 font-mono">
                      {selected.beneficiary_id_number}
                    </p>
                  ) : selected.beneficiary_deleted ? (
                    <p className="text-xs text-slate-500">
                      This archived case is retained without its beneficiary account link.
                    </p>
                  ) : (
                    <p className="text-xs text-slate-500">
                      Name withheld. Full identity is held by OSCA/PDAO.
                    </p>
                  )}
                </div>
                <div>
                  <p className="text-slate-400 text-xs mb-1">Establishment</p>
                  <p className="font-medium">
                    {selected.establishment_name ||
                      selected.filed_by_establishment_name ||
                      "N/A"}
                  </p>
                </div>
                {selected.filed_on_behalf && (
                  <div className="col-span-2 rounded-lg bg-amber-50 border border-amber-200 p-3">
                    <p className="text-xs font-medium text-amber-800 mb-1">
                      Filed on behalf of the beneficiary
                    </p>
                    <p className="text-sm text-amber-900">
                      {selected.filed_by_establishment_name || "An establishment"}{" "}
                      filed this {REQUEST_CHANNEL_LABELS[selected.request_channel] || ""} request
                      because the beneficiary could not file it in the app.
                    </p>
                  </div>
                )}
                <div>
                  <p className="text-slate-400 text-xs mb-1">Submitted</p>
                  <p className="font-medium font-mono">
                    {fmtDateTime(selected.submitted_at)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400 text-xs mb-1">
                    Verification Result
                  </p>
                  <p className="font-medium">
                    {selected.verification_result || "N/A"}
                  </p>
                </div>
                {selected.acknowledged_at && (
                  <div>
                    <p className="text-slate-400 text-xs mb-1">Acknowledged</p>
                    <p className="font-medium font-mono">
                      {fmtDateTime(selected.acknowledged_at)}
                    </p>
                  </div>
                )}
                {selected.resolved_at && (
                  <div>
                    <p className="text-slate-400 text-xs mb-1">Resolved</p>
                    <p className="font-medium font-mono">
                      {fmtDateTime(selected.resolved_at)}
                    </p>
                  </div>
                )}
              </div>

              <SlaIndicator dispute={selected} />
              {selected.archived_at && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
                  Archived {fmtDateTime(selected.archived_at)}
                  {selected.archived_by_email
                    ? ` by ${selected.archived_by_email}`
                    : ""}
                </div>
              )}

              {/* Beneficiary explanation */}
              <div>
                <p className="text-xs text-slate-400 mb-1 flex items-center gap-1">
                  <MessageSquare className="w-3.5 h-3.5" /> Beneficiary
                  Explanation
                </p>
                <div className="p-3 bg-slate-50 rounded-lg text-sm text-slate-700 whitespace-pre-wrap">
                  {selected.explanation}
                </div>
              </div>

              {selected.supporting_doc_path && (
                <div>
                  <p className="text-xs text-slate-400 mb-1 flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5" /> Supporting Document
                  </p>
                  <button
                    onClick={() =>
                      openAuthDocument(selected.supporting_doc_path)
                    }
                    className="text-sm text-blue-600 hover:underline"
                  >
                    View attached document
                  </button>
                </div>
              )}

              {/* Staff response */}
              {selected.staff_response && (
                <div>
                  <p className="text-xs text-slate-400 mb-1">Staff Response</p>
                  <div className="p-3 bg-green-50 rounded-lg text-sm text-green-800 whitespace-pre-wrap">
                    {selected.staff_response}
                  </div>
                  {selected.handled_by_email && (
                    <p className="text-xs text-slate-400 mt-1">
                      Handled by: {selected.handled_by_email}
                    </p>
                  )}
                </div>
              )}

              {/* Claim */}
              <div className="flex items-center justify-between gap-3 p-3 bg-slate-50 rounded-lg">
                <div>
                  <p className="text-xs text-slate-400">Claimed by</p>
                  <p className="text-sm font-medium">
                    {selected.claimed_by_email || "Nobody yet"}
                  </p>
                </div>
                {["submitted", "acknowledged", "under_review"].includes(
                  selected.status,
                ) &&
                  (!selected.claimed_by_email ? (
                    <button
                      onClick={() => handleClaim(true)}
                      className="px-3 py-1.5 text-sm font-medium text-purple-700 bg-purple-100 rounded-lg hover:bg-purple-200"
                    >
                      Claim
                    </button>
                  ) : selected.claimed_by_email === user?.email ? (
                    <button
                      onClick={() => handleClaim(false)}
                      className="px-3 py-1.5 text-sm font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                    >
                      Release
                    </button>
                  ) : null)}
              </div>
              {selected.beneficiary_acknowledged_at && (
                <p className="text-xs text-green-700">
                  Beneficiary acknowledged the response on{" "}
                  {fmtDateTime(selected.beneficiary_acknowledged_at)}
                </p>
              )}

              {/* Actions */}
              <div className="flex gap-3 pt-2 border-t border-slate-100">
                {!selected.archived_at && selected.status === "submitted" && (
                  <button
                    onClick={() =>
                      setModal({ dispute: selected, action: "acknowledge" })
                    }
                    className="flex-1 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors"
                  >
                    Acknowledge
                  </button>
                )}
                {!selected.archived_at &&
                  ["acknowledged", "under_review"].includes(selected.status) && (
                  <>
                    <button
                      onClick={() => {
                        setStaffResponse("");
                        setModal({ dispute: selected, action: "resolve" });
                      }}
                      className="flex-1 py-2.5 text-sm font-semibold text-white bg-green-600 rounded-lg hover:bg-green-700 transition-colors"
                    >
                      Resolve
                    </button>
                    <button
                      onClick={() => {
                        setStaffResponse("");
                        setModal({ dispute: selected, action: "reject" });
                      }}
                      className="flex-1 py-2.5 text-sm font-semibold text-white bg-danger-600 rounded-lg hover:bg-danger-700 transition-colors"
                    >
                      Reject
                    </button>
                  </>
                  )}
                {!selected.archived_at &&
                  ["resolved", "rejected"].includes(selected.status) && (
                    <button
                      onClick={() =>
                        setModal({ dispute: selected, action: "archive" })
                      }
                      className="flex-1 py-2.5 text-sm font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors"
                    >
                      <Archive className="w-4 h-4 inline mr-2" />
                      Archive
                    </button>
                  )}
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400">
              <Scale className="w-12 h-12 mx-auto mb-3 opacity-30" />
              <p className="text-sm">Select a dispute to view details</p>
            </div>
          )}
        </div>
      </div>

      {/* Action modal */}
      {modal && (
        <ConfirmModal
          open={Boolean(modal)}
          title={
            modal.action === "acknowledge"
              ? "Acknowledge Dispute"
              : modal.action === "archive"
                ? "Archive Dispute"
              : modal.action === "resolve"
                ? "Resolve Dispute"
                : "Reject Dispute"
          }
          description={
            modal.action === "acknowledge"
              ? `Acknowledge dispute from ${modal.dispute.beneficiary_name || `beneficiary ${modal.dispute.beneficiary_id_number}`}? This confirms receipt within the 24h SLA.`
              : modal.action === "archive"
                ? "Move this resolved or rejected dispute out of the active queue? Its full record, status history, and supporting document will be retained in Archived. You will be asked to confirm your password."
              : `${modal.action === "resolve" ? "Resolve" : "Reject"} this dispute? Please provide your response below.`
          }
          confirmLabel={
            modal.action === "acknowledge"
              ? "Acknowledge"
              : modal.action === "archive"
                ? "Archive"
              : modal.action === "resolve"
                ? "Resolve"
                : "Reject"
          }
          variant={
            modal.action === "archive"
              ? "warn"
              : modal.action === "reject"
                ? "danger"
                : "primary"
          }
          loading={actionLoading}
          onConfirm={handleAction}
          onClose={() => {
            setModal(null);
            setStaffResponse("");
            setActionError("");
          }}
        >
          {["resolve", "reject"].includes(modal.action) && (
            <div className="mt-4">
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Staff Response *
              </label>
              <textarea
                value={staffResponse}
                onChange={(e) => setStaffResponse(e.target.value)}
                rows={4}
                placeholder="Provide explanation for the beneficiary..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              />
            </div>
          )}
          {actionError && (
            <p className="text-sm text-danger-600 mt-2">{actionError}</p>
          )}
        </ConfirmModal>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 right-6 bg-slate-800 text-white px-5 py-3 rounded-lg shadow-lg text-sm z-50 animate-fade-in">
          <CheckCircle2 className="w-4 h-4 inline mr-2" />
          {toast}
        </div>
      )}
    </div>
  );
}
