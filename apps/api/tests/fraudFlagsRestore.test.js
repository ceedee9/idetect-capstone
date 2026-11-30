jest.mock("../src/config/database", () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));
jest.mock("../src/middleware/auth", () => ({
  authenticate: (req, res, next) => next(),
  authenticateEstablishment: (req, res, next) => next(),
  requireRole: () => (req, res, next) => next(),
}));
jest.mock("../src/services/staffAlerts", () => ({
  createStaffAlert: jest.fn().mockResolvedValue(null),
}));

const pool = require("../src/config/database");
const router = require("../src/routes/fraudFlags");

const FLAG_ID = "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b";
const BENEFICIARY_ID = "a12b3c4d-5e6f-4789-8a0b-1c2d3e4f5a6b";

const restoreHandler = router.stack
  .find(
    (layer) =>
      layer.route?.path === "/:id/restore" && layer.route.methods.patch,
  )
  .route.stack.at(-1).handle;

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
  };
}

function makeClient({ auditError } = {}) {
  const client = {
    query: jest.fn(async (sql) => {
      if (sql.includes("SELECT * FROM fraud_flags")) {
        return {
          rows: [
            {
              id: FLAG_ID,
              beneficiary_id: BENEFICIARY_ID,
              beneficiary_type: "senior_citizen",
              flag_status: "confirmed",
            },
          ],
        };
      }
      if (sql.includes("INSERT INTO audit_logs") && auditError) {
        throw auditError;
      }
      return { rows: [] };
    }),
    release: jest.fn(),
  };
  pool.connect.mockResolvedValue(client);
  return client;
}

function makeReq() {
  return {
    params: { id: FLAG_ID },
    body: { staff_notes: "Identity confirmed" },
    user: { id: "staff-id", role: "osca_admin" },
  };
}

describe("PATCH /api/fraud-flags/:id/restore", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("commits the flag, beneficiary, and audit updates together", async () => {
    const client = makeClient();
    const res = makeRes();
    const next = jest.fn();

    await restoreHandler(makeReq(), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
    expect(res.body.message).toMatch(/restored to active/i);
    expect(client.query.mock.calls.map(([sql]) => sql.trim())).toEqual(
      expect.arrayContaining(["BEGIN", "COMMIT"]),
    );
    expect(client.query.mock.calls.at(-1)[0]).toBe("COMMIT");
    expect(client.query.mock.calls[1][0]).toMatch(/FOR UPDATE/);
    expect(client.query.mock.calls[2][1][0]).toBe(
      "[RESTORED AFTER DISPUTE] Identity confirmed",
    );
    expect(client.release).toHaveBeenCalled();
  });

  test("rolls back all restore updates when the audit insert fails", async () => {
    const auditError = new Error("audit insert failed");
    const client = makeClient({ auditError });
    const res = makeRes();
    const next = jest.fn();

    await restoreHandler(makeReq(), res, next);

    expect(res.body).toBeNull();
    expect(next).toHaveBeenCalledWith(auditError);
    expect(client.query.mock.calls.map(([sql]) => sql.trim())).toContain(
      "ROLLBACK",
    );
    expect(client.query.mock.calls.map(([sql]) => sql.trim())).not.toContain(
      "COMMIT",
    );
    expect(client.release).toHaveBeenCalled();
  });
});
