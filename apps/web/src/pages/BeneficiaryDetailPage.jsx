import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  ArrowLeft,
  Accessibility,
  User,
  MapPin,
  Phone,
  Calendar,
  Hash,
  UserCheck,
  UserX,
  AlertCircle,
  CheckCircle2,
  FileText,
  ShieldCheck,
  Clock,
  Mail,
  Pencil,
  RefreshCw,
  Trash2,
  Ban,
  Eye,
  EyeOff,
} from "lucide-react";
import { useBeneficiary } from "../hooks/useBeneficiaries";
import { authAPI, beneficiariesAPI } from "../services/api";
import { useAuth } from "../context/AuthContext";
import StatusBadge from "../components/StatusBadge";
import RecordHistoryPanel from "../components/RecordHistoryPanel";
import ConfirmModal from "../components/ConfirmModal";
import { PDAO_DISABILITY_OPTIONS } from "../constants/disabilityTypes";
import { getStepUpToken } from "../utils/stepUp";
import {
  calcAge,
  fmtDate,
  fmtDateTime,
  fmtRelative,
} from "../utils/date";

// Maps each action modal to the status it sets.
const STATUS_FOR_MODAL = {
  activate: "active",
  suspend: "suspended",
  revoke: "revoked",
  expire: "expired",
};

function InfoRow({ icon: Icon, label, value, mono = false }) {
  return (
    <div className="flex items-start gap-3 py-3.5 border-b border-slate-50 last:border-0">
      <div className="w-8 h-8 bg-slate-50 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5">
        <Icon className="w-4 h-4 text-slate-400" />
      </div>
      <div>
        <p className="text-xs text-slate-400 font-semibold uppercase tracking-wider">
          {label}
        </p>
        <p
          className={`text-sm text-slate-900 mt-0.5 font-medium ${mono ? "font-mono" : ""}`}
        >
          {value || "—"}
        </p>
      </div>
    </div>
  );
}

function TimelineDot({ done, color = "teal" }) {
  const colors = {
    teal: "bg-gov-500",
    warn: "bg-warn-500",
    red: "bg-danger-500",
    gray: "bg-slate-300",
  };
  return (
    <div
      className={`w-3 h-3 rounded-full border-2 border-white shadow-sm flex-shrink-0 mt-1
      ${done ? colors[color] : "bg-slate-200"}`}
    />
  );
}

export default function BeneficiaryDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isOsca = user?.portalRole === "osca_admin";
  const recordLabel = isOsca ? "Senior Citizens" : "PWD Records";
  const beneficiaryTypeLabel = isOsca ? "Senior Citizen" : "PWD";
  const raText = isOsca ? "RA 9994" : "RA 10754";
  const discountText = isOsca ? "Senior Citizen privileges" : "PWD benefits";
  const { data: b, loading, error, refetch } = useBeneficiary(id);

  const [modal, setModal] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionReason, setActionReason] = useState("");
  const [actionAcknowledged, setActionAcknowledged] = useState(false);
  const [suspensionStartDate, setSuspensionStartDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [suspensionEndDate, setSuspensionEndDate] = useState("");
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleteReason, setDeleteReason] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [revealedId, setRevealedId] = useState(null);
  const [detailBirthdate, setDetailBirthdate] = useState(null);
  const [detailAccessPrompted, setDetailAccessPrompted] = useState(false);
  const [revealLoading, setRevealLoading] = useState(false);
  const [revealError, setRevealError] = useState("");
  const [reauthPassword, setReauthPassword] = useState("");
  const [showReauthPassword, setShowReauthPassword] = useState(false);
  const [stepUpToken, setStepUpToken] = useState(null);

  // Edit record state
  const [editForm, setEditForm] = useState(null); // null = closed
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState("");

  // Renew state
  const [renewForm, setRenewForm] = useState(null); // null = closed
  const [renewLoading, setRenewLoading] = useState(false);
  const [renewError, setRenewError] = useState("");

  useEffect(() => {
    if (b && !detailAccessPrompted) {
      setDetailAccessPrompted(true);
      setModal("reveal_sensitive");
    }
  }, [b, detailAccessPrompted]);

  function closeActionModal() {
    setModal(null);
    setActionError("");
    setActionReason("");
    setActionAcknowledged(false);
    setSuspensionStartDate(new Date().toISOString().slice(0, 10));
    setSuspensionEndDate("");
  }

  async function handleAction() {
    const newStatus = STATUS_FOR_MODAL[modal];
    if (!newStatus) return;
    if (newStatus === "suspended" && !actionReason.trim()) {
      setActionError("A suspension reason is required.");
      return;
    }
    if (newStatus === "suspended" && !suspensionEndDate) {
      setActionError("A suspension end date is required.");
      return;
    }
    if (
      newStatus === "suspended" &&
      suspensionEndDate < suspensionStartDate
    ) {
      setActionError("Suspension end date cannot be earlier than the start date.");
      return;
    }
    setActionLoading(true);
    setActionError("");
    try {
      await beneficiariesAPI.updateStatus(
        id,
        newStatus,
        actionReason.trim() || undefined,
        modal === "suspend" ? suspensionStartDate : undefined,
        modal === "suspend" ? suspensionEndDate : undefined,
      );
      setSuccessMsg(`Status updated to ${newStatus} successfully.`);
      closeActionModal();
      await refetch();
    } catch (err) {
      setActionError(err.response?.data?.message || "Action failed.");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleDelete() {
    const reason = deleteReason.trim();
    if (reason.length < 3) {
      setDeleteError("Enter a deletion reason of at least 3 characters.");
      return;
    }

    setDeleteLoading(true);
    setDeleteError("");
    try {
      const stepUpToken = await getStepUpToken(
        "Confirm your password to permanently delete this beneficiary.",
        { force: true },
      );
      await beneficiariesAPI.delete(id, reason, stepUpToken);
      navigate("/beneficiaries");
    } catch (err) {
      setDeleteError(
        err.response?.data?.error ||
          err.response?.data?.message ||
          "Permanent deletion failed.",
      );
    } finally {
      setDeleteLoading(false);
    }
  }

  function openEdit() {
    setEditError("");
    setEditForm({
      full_name: b.full_name || "",
      issuing_office: b.issuing_office || "",
      contact_number: b.contact_number || b.registered_mobile || "",
      email: b.email || "",
      address: b.address || "",
      notes: b.notes || "",
      disability_type: (b.disability_type || "").toLowerCase(),
      reason: "",
    });
  }

  async function handleEdit(e) {
    e.preventDefault();
    setEditLoading(true);
    setEditError("");
    const contact = editForm.contact_number.trim();
    const payload = {
      full_name: editForm.full_name.trim(),
      issuing_office: editForm.issuing_office.trim() || undefined,
      contact_number: contact || null,
      email: editForm.email.trim() || null,
      address: editForm.address.trim() || null,
      notes: editForm.notes.trim() || null,
      reason: editForm.reason.trim(),
    };
    // registered_mobile is the OTP number; keep it in step with the displayed contact number.
    if (contact) payload.registered_mobile = contact;
    if (!isOsca) payload.disability_type = editForm.disability_type || null;
    try {
      const { data } = await beneficiariesAPI.update(id, payload);
      setSuccessMsg(
        data?.unchanged
          ? "No changes were made to the record."
          : data?.owner_notified
            ? "Record updated. The ID owner has been notified."
            : "Record updated. The reason was saved in the audit log.",
      );
      setEditForm(null);
      await refetch();
    } catch (err) {
      const data = err.response?.data;
      setEditError(data?.message || data?.errors?.[0]?.msg || "Update failed.");
    } finally {
      setEditLoading(false);
    }
  }

  // Keeps a stored disability value selectable even if it is not in the standard list.
  function editDisabilityOptions() {
    const current = editForm?.disability_type;
    if (!current || PDAO_DISABILITY_OPTIONS.some((o) => o.value === current))
      return PDAO_DISABILITY_OPTIONS;
    return [...PDAO_DISABILITY_OPTIONS, { value: current, label: current }];
  }

  function openRenew() {
    setRenewError("");
    const today = new Date().toISOString().slice(0, 10);
    const oneYear = new Date();
    oneYear.setFullYear(oneYear.getFullYear() + 1);
    setRenewForm({
      validity_start: today,
      validity_end: oneYear.toISOString().slice(0, 10),
    });
  }

  async function handleRenew(e) {
    e.preventDefault();
    setRenewLoading(true);
    setRenewError("");
    try {
      const res = await beneficiariesAPI.renew(
        id,
        renewForm.validity_start,
        renewForm.validity_end,
      );
      setSuccessMsg(res.data?.message || "ID renewed successfully.");
      setRenewForm(null);
      await refetch();
    } catch (err) {
      setRenewError(err.response?.data?.message || "Renewal failed.");
    } finally {
      setRenewLoading(false);
    }
  }

  async function openSensitiveDetail() {
    setRevealLoading(true);
    setRevealError("");
    try {
      const proof = stepUpToken || (await authAPI.reauthenticate(reauthPassword)).data.step_up_token;
      setStepUpToken(proof);
      const response = await beneficiariesAPI.getSensitiveDetail(id, proof);
      const birthdate = response.data?.birthdate;
      if (!birthdate) {
        throw new Error("The API returned no date of birth.");
      }
      setDetailBirthdate(birthdate);
      return true;
    } catch (err) {
      setRevealError(
        err.response?.data?.error ||
          err.response?.data?.message ||
          err.message ||
          "Unable to reveal the ID number.",
      );
      return false;
    } finally {
      setRevealLoading(false);
    }
  }

  async function revealSensitiveId() {
    try {
      const response = await beneficiariesAPI.revealId(id);
      const fullId = response.data?.id_number;
      if (!fullId) throw new Error("The API returned no ID number.");
      setRevealedId(fullId);
      setRevealError("");
    } catch (err) {
      setRevealError(
        err.response?.data?.error ||
          err.response?.data?.message ||
          err.message ||
          "Unable to reveal the ID number.",
      );
    }
  }

  if (loading)
    return (
      <div className="px-6 lg:px-8 py-8 max-w-7xl mx-auto space-y-6">
        <div className="skeleton h-5 w-40 rounded" />
        <div className="grid md:grid-cols-3 gap-6">
          <div className="md:col-span-2 card space-y-4">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="flex gap-3">
                <div className="skeleton w-8 h-8 rounded-xl" />
                <div className="flex-1 space-y-1.5">
                  <div className="skeleton h-3 w-20" />
                  <div className="skeleton h-4 w-44" />
                </div>
              </div>
            ))}
          </div>
          <div className="card">
            <div className="skeleton h-4 w-32 mb-4" />
            <div className="space-y-3">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="skeleton h-3 w-full" />
              ))}
            </div>
          </div>
        </div>
      </div>
    );

  if (error || !b)
    return (
      <div className="px-6 lg:px-8 py-8 max-w-4xl mx-auto">
        <Link to="/beneficiaries" className="btn-ghost mb-6 inline-flex">
          <ArrowLeft className="w-4 h-4" /> Beneficiaries
        </Link>
        <div className="card text-center py-12">
          <AlertCircle className="w-10 h-10 text-danger-400 mx-auto mb-3" />
          <p className="font-semibold text-slate-700">
            {error || "Beneficiary not found."}
          </p>
          <button
            onClick={() => navigate("/beneficiaries")}
            className="btn-secondary mt-4"
          >
            Back to list
          </button>
        </div>
      </div>
    );

  const fullName =
    b.last_name || b.first_name
      ? `${b.last_name || ""}${b.last_name && b.first_name ? "," : ""} ${b.first_name || ""}${b.middle_name ? " " + b.middle_name : ""}`.trim()
      : b.full_name || "Unknown beneficiary";
  const initials =
    [b.first_name?.[0], b.last_name?.[0]].filter(Boolean).join("") ||
    fullName
      .split(/\s+/)
      .map((x) => x[0])
      .filter(Boolean)
      .slice(0, 2)
      .join("")
      .toUpperCase();

  return (
    <div className="px-6 lg:px-8 py-8 max-w-4xl mx-auto space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-slate-400">
        <Link
          to="/beneficiaries"
          className="hover:text-gov-600 flex items-center gap-1 font-semibold"
        >
          <ArrowLeft className="w-4 h-4" /> {recordLabel}
        </Link>
        <span>/</span>
        <span className="text-slate-900 font-semibold truncate">
          {fullName}
        </span>
      </div>

      {/* Page header */}
      <div className="flex flex-col gap-5">
        <div className="flex items-start gap-4">
          <div className="w-16 h-16 bg-gov-100 rounded-2xl flex items-center justify-center flex-shrink-0">
            <span className="text-xl font-bold text-gov-700">
              {initials || "?"}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-heading font-bold text-3xl leading-tight text-slate-900 break-words">
                {fullName}
              </h1>
              <StatusBadge status={b.status} />
            </div>
            <p className="text-slate-400 text-sm mt-0.5 font-medium">
              {beneficiaryTypeLabel} ·{" "}
              {b.id_number}
            </p>
            <p className="font-mono text-xs text-slate-400 mt-0.5">
              Ref: {b.reference_no}
            </p>
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex items-center gap-2 flex-wrap pl-20">
          <button onClick={openEdit} className="btn-secondary">
            <Pencil className="w-4 h-4" />
            Edit Record
          </button>
          <button onClick={openRenew} className="btn-secondary">
            <RefreshCw className="w-4 h-4" />
            Process Renewal
          </button>
          {b.status === "suspended" && (
            <button
              onClick={() => setModal("activate")}
              className="btn-primary"
            >
              <UserCheck className="w-4 h-4" />
              Activate
            </button>
          )}
          {b.status === "active" && (
            <button onClick={() => setModal("suspend")} className="btn-danger">
              <UserX className="w-4 h-4" />
              Suspend
            </button>
          )}
          {["active", "suspended"].includes(b.status) && (
            <button
              onClick={() => setModal("expire")}
              className="btn-secondary"
            >
              <Clock className="w-4 h-4" />
              Mark Expired
            </button>
          )}
          {b.status !== "revoked" && (
            <button onClick={() => setModal("revoke")} className="btn-danger">
              <Ban className="w-4 h-4" />
              Revoke
            </button>
          )}
          {b.status === "revoked" && (
            <button
              onClick={() => {
                setDeleteError("");
                setDeleteReason("");
                setModal("delete");
              }}
              className="btn-danger"
            >
              <Trash2 className="w-4 h-4" />
              Delete Permanently
            </button>
          )}
        </div>
      </div>

      {/* Success banner */}
      {successMsg && (
        <div className="flex items-center gap-2.5 px-4 py-3 bg-gov-50 border border-gov-100 rounded-xl text-gov-700 text-sm font-medium">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          {successMsg}
        </div>
      )}

      <div className="grid md:grid-cols-3 gap-6">
        {/* Main info */}
        <div className="md:col-span-2 space-y-5">
          <div className="card">
            <h2 className="font-heading font-bold text-slate-900 mb-0.5">
              Personal Information
            </h2>
            <p className="text-xs text-slate-400 font-medium mb-4">
              Official {isOsca ? "OSCA" : "PDAO"} registry record
            </p>
            <div>
              <div className="flex items-start gap-3 py-3.5 border-b border-slate-50">
                <div className="w-8 h-8 bg-slate-50 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Hash className="w-4 h-4 text-slate-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-slate-400 font-semibold uppercase tracking-wider">
                    ID Number
                  </p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <p className="text-sm text-slate-900 font-medium font-mono">
                      {revealedId || b.id_number || "—"}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        revealedId ? setRevealedId(null) : revealSensitiveId()
                      }
                      disabled={revealLoading}
                      aria-label={revealedId ? "Hide full ID number" : "Reveal full ID number"}
                      title={revealedId ? "Hide full ID number" : "Reveal full ID number"}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gov-200 px-2.5 py-1 text-xs font-semibold text-gov-700 hover:bg-gov-50 hover:text-gov-900 disabled:opacity-50"
                    >
                      {revealLoading ? (
                        <span
                          className="w-3.5 h-3.5 border-2 border-gov-200 border-t-gov-700 rounded-full animate-spin"
                          aria-label="Loading"
                        />
                      ) : revealedId ? (
                        <>
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                          Hide ID
                        </>
                      ) : (
                        <>
                          <Eye className="w-4 h-4" aria-hidden="true" />
                          Reveal ID
                        </>
                      )}
                    </button>
                  </div>
                  {revealError && (
                    <p className="text-xs text-danger-600 mt-1 max-w-sm">
                      {revealError} Try refreshing the page if the problem
                      persists.
                    </p>
                  )}
                </div>
              </div>
              <InfoRow icon={User} label="Full Name" value={fullName} />
              {!isOsca && (
                <InfoRow
                  icon={Accessibility}
                  label="Disability Type"
                  value={b.disability_type || "Not recorded"}
                />
              )}
              {b.status === "suspended" && (
                <InfoRow
                  icon={Clock}
                  label="Suspension period"
                  value={`${fmtDate(b.suspension_start_date)} to ${fmtDate(b.suspension_end_date)}`}
                />
              )}
              <div className="flex items-start gap-3 py-3.5 border-b border-slate-50">
                <div className="w-8 h-8 bg-slate-50 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Calendar className="w-4 h-4 text-slate-400" />
                </div>
                <div>
                  <p className="text-xs text-slate-400 font-semibold uppercase tracking-wider">
                    Date of Birth
                  </p>
                  {detailBirthdate ? (
                    <p className="text-sm text-slate-900 mt-0.5 font-medium">
                      {fmtDate(detailBirthdate)}
                    </p>
                  ) : (
                    <p className="text-sm text-slate-500 mt-0.5">
                      Acknowledgement required to view
                    </p>
                  )}
                </div>
              </div>
              <InfoRow
                icon={Calendar}
                label="Age"
                value={
                  detailBirthdate
                    ? `${calcAge(detailBirthdate)} years`
                    : "Acknowledgement required to view"
                }
              />
              <InfoRow
                icon={MapPin}
                label="Address"
                value={b.address || "Not captured in current record"}
              />
              <InfoRow
                icon={Phone}
                label="Contact Number"
                value={
                  b.contact_number || b.registered_mobile || "Not provided"
                }
              />
              <InfoRow
                icon={Mail}
                label="Email"
                value={b.email || "Not provided"}
              />
              <InfoRow
                icon={FileText}
                label="Notes"
                value={b.notes || "No notes"}
              />
            </div>
          </div>

          <div className="card">
            <h2 className="font-heading font-bold text-slate-900 mb-0.5">
              Record Metadata
            </h2>
            <p className="text-xs text-slate-400 font-medium mb-4">
              System timestamps and audit info
            </p>
            <div>
              <InfoRow
                icon={Clock}
                label="Date Registered"
                value={fmtDate(b.created_at)}
              />
              <InfoRow
                icon={Clock}
                label="Last Updated"
                value={`${fmtDateTime(b.updated_at)} (${fmtRelative(b.updated_at)})`}
              />
              <InfoRow
                icon={ShieldCheck}
                label="Issuing Office"
                value={b.issuing_office}
              />
              <InfoRow
                icon={Clock}
                label="Validity"
                value={`${fmtDate(b.validity_start)} to ${fmtDate(b.validity_end || b.id_expiry_date)}`}
              />
              <InfoRow
                icon={ShieldCheck}
                label="Beneficiary Type"
                value={`${beneficiaryTypeLabel} (${raText})`}
              />
            </div>
          </div>
        </div>

        {/* Sidebar */}
        <div className="space-y-5">
          {/* Status card */}
          <div className="card">
            <h3 className="font-heading font-semibold text-slate-900 text-sm mb-4">
              Status Timeline
            </h3>
            <div className="relative pl-5 space-y-4">
              {/* Vertical line */}
              <div className="absolute left-[5px] top-1 bottom-1 w-0.5 bg-slate-100" />

              {[
                {
                  label: "Record created",
                  sub: fmtDate(b.created_at),
                  done: true,
                  color: "teal",
                },
                {
                  label: "Active — eligible for discounts",
                  sub: b.status !== "inactive" ? "Verified" : null,
                  done: ["active", "suspended", "expired", "revoked"].includes(
                    b.status,
                  ),
                  color: "teal",
                },
                {
                  label: "Suspended",
                  sub:
                    b.status === "suspended" ? fmtRelative(b.updated_at) : null,
                  done: b.status === "suspended",
                  color: "warn",
                },
                {
                  label: "Expired",
                  sub:
                    b.status === "expired"
                      ? fmtDate(b.validity_end || b.id_expiry_date)
                      : null,
                  done: b.status === "expired",
                  color: "red",
                },
                {
                  label: "Revoked",
                  sub:
                    b.status === "revoked" ? fmtRelative(b.updated_at) : null,
                  done: b.status === "revoked",
                  color: "red",
                },
              ].map(({ label, sub, done, color }) => (
                <div key={label} className="flex items-start gap-3">
                  <TimelineDot done={done} color={color} />
                  <div>
                    <p
                      className={`text-sm font-semibold ${done ? "text-slate-800" : "text-slate-300"}`}
                    >
                      {label}
                    </p>
                    {sub && (
                      <p className="text-xs text-slate-400 font-medium mt-0.5">
                        {sub}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Verification eligibility */}
          <div
            className={`card border ${b.status === "active" ? "border-gov-100 bg-gov-50" : "border-slate-100"}`}
          >
            <h3 className="font-heading font-semibold text-slate-900 text-sm mb-2">
              Scan Eligibility
            </h3>
            <div className="flex items-start gap-2.5">
              {b.status === "active" ? (
                <>
                  <CheckCircle2 className="w-5 h-5 text-gov-600 flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-gov-700 font-medium">
                    VALID — will return green on scans
                  </p>
                </>
              ) : b.status === "suspended" ? (
                <>
                  <AlertCircle className="w-5 h-5 text-warn-600 flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-warn-700 font-medium">
                    SUSPICIOUS — will flag on scans
                  </p>
                </>
              ) : (
                <>
                  <AlertCircle className="w-5 h-5 text-danger-500 flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-danger-700 font-medium">
                    INVALID — will be denied on scans
                  </p>
                </>
              )}
            </div>
          </div>
          <RecordHistoryPanel targetTable="beneficiaries" targetId={b.id} />
        </div>
      </div>

      {/* Sensitive date-of-birth warning */}
      <ConfirmModal
        open={modal === "reveal_sensitive"}
        onClose={() => navigate("/beneficiaries")}
        onConfirm={async () => {
          if (await openSensitiveDetail()) {
            setReauthPassword("");
            setModal(null);
          }
        }}
        title="Open Sensitive Beneficiary Details"
        description="This view contains sensitive personal information, including the exact date of birth. The ID number will stay masked unless you reveal it. Continue only for an authorized task. This access will be recorded in the audit log."
        confirmLabel="Open Details"
        variant="warn"
        loading={revealLoading}
      >
        <div className="relative">
          <input
            type={showReauthPassword ? "text" : "password"}
            value={reauthPassword}
            onChange={(event) => setReauthPassword(event.target.value)}
            placeholder="Enter your current password"
            autoComplete="current-password"
            className="input w-full pr-10"
            disabled={revealLoading}
          />
          <button
            type="button"
            onClick={() => setShowReauthPassword((visible) => !visible)}
            aria-label={showReauthPassword ? "Hide password" : "Show password"}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            disabled={revealLoading}
          >
            {showReauthPassword ? (
              <EyeOff className="w-4 h-4" />
            ) : (
              <Eye className="w-4 h-4" />
            )}
          </button>
        </div>
        {revealError && (
          <p className="text-sm text-danger-600 flex items-center gap-1.5 mt-2">
            <AlertCircle className="w-4 h-4" />
            {revealError}
          </p>
        )}
      </ConfirmModal>

      {/* Activate modal */}
      <ConfirmModal
        open={modal === "activate"}
        onClose={closeActionModal}
        onConfirm={handleAction}
        title="Activate Beneficiary"
        description={`Restore active status for ${fullName}? They will be eligible for ${discountText} immediately.`}
        confirmLabel="Activate"
        variant="primary"
        loading={actionLoading}
        confirmDisabled={!actionAcknowledged}
      >
        <label className="flex items-start gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={actionAcknowledged} onChange={(e) => setActionAcknowledged(e.target.checked)} className="mt-1" />
          <span>I understand that this will reinstate the beneficiary and restore active eligibility.</span>
        </label>
        {actionError && (
          <p className="text-sm text-danger-600 flex items-center gap-1.5 mt-2">
            <AlertCircle className="w-4 h-4" />
            {actionError}
          </p>
        )}
      </ConfirmModal>

      {/* Suspend modal */}
      <ConfirmModal
        open={modal === "suspend"}
        onClose={closeActionModal}
        onConfirm={handleAction}
        title="Suspend Beneficiary"
        description={`Suspend ${fullName}? Their ID will return SUSPICIOUS on all establishment scans until reinstated.`}
        confirmLabel="Suspend"
        variant="warn"
        loading={actionLoading}
        confirmDisabled={!actionAcknowledged}
      >
        <label className="flex items-start gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={actionAcknowledged} onChange={(e) => setActionAcknowledged(e.target.checked)} className="mt-1" />
          <span>I understand that this will suspend the beneficiary and affect establishment scan results.</span>
        </label>
        <textarea
          className="input mt-3 min-h-20 resize-y"
          placeholder="Suspension reason (required)"
          maxLength={2500}
          value={actionReason}
          onChange={(e) => setActionReason(e.target.value)}
        />
        <p className="text-right text-xs text-slate-400 mt-1">
          {actionReason.length} / 2,500 characters
        </p>
        <label className="block text-xs font-semibold text-slate-500 mt-3">
          Suspension start date
          <input
            type="date"
            className="input mt-1"
            min={new Date().toISOString().slice(0, 10)}
            value={suspensionStartDate}
            onChange={(e) => setSuspensionStartDate(e.target.value)}
          />
        </label>
        <label className="block text-xs font-semibold text-slate-500 mt-3">
          Suspension end date
          <input
            type="date"
            className="input mt-1"
            min={suspensionStartDate}
            value={suspensionEndDate}
            onChange={(e) => setSuspensionEndDate(e.target.value)}
          />
        </label>
        {actionError && (
          <p className="text-sm text-danger-600 flex items-center gap-1.5 mt-2">
            <AlertCircle className="w-4 h-4" />
            {actionError}
          </p>
        )}
      </ConfirmModal>

      {/* Mark expired modal */}
      <ConfirmModal
        open={modal === "expire"}
        onClose={closeActionModal}
        onConfirm={handleAction}
        title="Mark as Expired"
        description={`Mark ${fullName}'s ID as expired? Scans will be denied until the ID is renewed.`}
        confirmLabel="Mark Expired"
        variant="warn"
        loading={actionLoading}
      >
        {actionError && (
          <p className="text-sm text-danger-600 flex items-center gap-1.5 mt-2">
            <AlertCircle className="w-4 h-4" />
            {actionError}
          </p>
        )}
      </ConfirmModal>

      {/* Revoke modal */}
      <ConfirmModal
        open={modal === "revoke"}
        onClose={closeActionModal}
        onConfirm={handleAction}
        title="Revoke Beneficiary"
        description={`Revoke ${fullName}? Their ID will be permanently blocked on all scans. Only revoked records can be deleted.`}
        confirmLabel="Revoke"
        variant="danger"
        loading={actionLoading}
      >
        <input
          className="input mt-3"
          placeholder="Revocation reason (required)"
          maxLength={2500}
          value={actionReason}
          onChange={(e) => setActionReason(e.target.value)}
        />
        {actionError && (
          <p className="text-sm text-danger-600 flex items-center gap-1.5 mt-2">
            <AlertCircle className="w-4 h-4" />
            {actionError}
          </p>
        )}
      </ConfirmModal>

      {/* Permanent deletion is available only for revoked records. */}
      <ConfirmModal
        open={modal === "delete"}
        onClose={() => {
          setModal(null);
          setDeleteError("");
          setDeleteReason("");
        }}
        onConfirm={handleDelete}
        title="Delete Beneficiary Permanently"
        description={`Permanently delete ${fullName} (ID ${b.id_number})? Archived dispute records and supporting files will remain available without this beneficiary link. Unarchived disputes must be resolved and archived first. A reason and password confirmation are required.`}
        confirmLabel="Delete Permanently"
        variant="danger"
        loading={deleteLoading}
      >
        <div className="mt-3">
          <label htmlFor="beneficiary-delete-reason" className="label text-xs">
            Reason for deletion (required)
          </label>
          <textarea
            id="beneficiary-delete-reason"
            className="input text-sm min-h-20"
            maxLength={500}
            value={deleteReason}
            onChange={(event) => setDeleteReason(event.target.value)}
            disabled={deleteLoading}
            placeholder="Explain why this revoked record should be permanently deleted."
          />
        </div>
        {deleteError && (
          <p className="text-sm text-danger-600 flex items-center gap-1.5 mt-2">
            <AlertCircle className="w-4 h-4" />
            {deleteError}
          </p>
        )}
      </ConfirmModal>

      {/* Edit Record modal (portaled to body so it centers in the viewport) */}
      {editForm &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <form
              onSubmit={handleEdit}
              className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] flex flex-col"
            >
              <div className="px-6 pt-6 pb-2 shrink-0">
                <h2 className="font-heading font-bold text-lg text-slate-900">
                  Edit Record
                </h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  Correct beneficiary information. ID number cannot be changed.
                </p>
              </div>
              <div className="px-6 py-4 space-y-4 overflow-y-auto">
                <div>
                  <label className="label">Full Name</label>
                  <input
                    className="input"
                    value={editForm.full_name}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, full_name: e.target.value }))
                    }
                    required
                  />
                </div>
                <div>
                  <label className="label">Issuing Office</label>
                  <input
                    className="input"
                    value={editForm.issuing_office}
                    onChange={(e) =>
                      setEditForm((f) => ({
                        ...f,
                        issuing_office: e.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <label className="label">Contact Number</label>
                  <input
                    className="input"
                    value={editForm.contact_number}
                    onChange={(e) =>
                      setEditForm((f) => ({
                        ...f,
                        contact_number: e.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <label className="label">Email</label>
                  <input
                    type="email"
                    className="input"
                    value={editForm.email}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, email: e.target.value }))
                    }
                  />
                </div>
                <div>
                  <label className="label">Address</label>
                  <textarea
                    className="input min-h-[72px]"
                    value={editForm.address}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, address: e.target.value }))
                    }
                  />
                </div>
                {!isOsca && (
                  <div>
                    <label className="label">Disability Type</label>
                    <select
                      className="input"
                      value={editForm.disability_type}
                      onChange={(e) =>
                        setEditForm((f) => ({
                          ...f,
                          disability_type: e.target.value,
                        }))
                      }
                    >
                      {editDisabilityOptions().map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="label">Notes</label>
                  <textarea
                    className="input min-h-[96px]"
                    value={editForm.notes}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, notes: e.target.value }))
                    }
                  />
                </div>
                <div>
                  <label className="label">Reason for the edit</label>
                  <textarea
                    className="input min-h-[72px]"
                    value={editForm.reason}
                    maxLength={500}
                    required
                    placeholder="e.g. Corrected misspelled name after presenting a birth certificate"
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, reason: e.target.value }))
                    }
                  />
                  <p className="text-xs text-slate-500 mt-1 flex justify-between gap-3">
                    <span>
                      Saved in the audit log. The ID owner is notified of what
                      kind of details changed and this reason, so do not
                      include ID numbers or other personal details.
                    </span>
                    <span className="shrink-0">
                      {editForm.reason.length}/500
                    </span>
                  </p>
                </div>
                {editError && (
                  <p className="text-sm text-danger-600 flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4" />
                    {editError}
                  </p>
                )}
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-slate-100 shrink-0">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setEditForm(null)}
                  disabled={editLoading}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={editLoading}
                >
                  {editLoading ? "Saving…" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>,
          document.body,
        )}

      {/* Process Renewal modal (portaled to body so it centers in the viewport) */}
      {renewForm &&
        createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md">
            <div className="px-6 pt-6 pb-2">
              <h2 className="font-heading font-bold text-lg text-slate-900">
                Process ID Renewal
              </h2>
              <p className="text-sm text-slate-500 mt-0.5">
                Extend the validity period for {fullName}. If the ID is
                currently expired, it will be reactivated.
              </p>
            </div>
            <form onSubmit={handleRenew} className="px-6 py-4 space-y-4">
              <div>
                <label className="label">New Validity Start</label>
                <input
                  type="date"
                  className="input"
                  value={renewForm.validity_start}
                  onChange={(e) =>
                    setRenewForm((f) => ({
                      ...f,
                      validity_start: e.target.value,
                    }))
                  }
                  required
                />
              </div>
              <div>
                <label className="label">New Validity End</label>
                <input
                  type="date"
                  className="input"
                  value={renewForm.validity_end}
                  onChange={(e) =>
                    setRenewForm((f) => ({
                      ...f,
                      validity_end: e.target.value,
                    }))
                  }
                  required
                />
              </div>
              {renewError && (
                <p className="text-sm text-danger-600 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4" />
                  {renewError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setRenewForm(null)}
                  disabled={renewLoading}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={renewLoading}
                >
                  {renewLoading ? "Processing…" : "Confirm Renewal"}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
