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

const deleteHandler = router.stack
  .find((layer) => layer.route?.path === "/:id" && layer.route.methods.delete)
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

function makeClient(flag) {
  const client = {
    query: jest.fn(async (sql) => {
      if (sql.includes("SELECT id, reference_no, flag_status")) {
        return { rows: [flag] };
      }
      return { rows: [] };
    }),
    release: jest.fn(),
  };
  pool.connect.mockResolvedValue(client);
  return client;
}

describe("DELETE /api/fraud-flags/:id", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("allows an unlinked confirmed flag and audits the cleanup", async () => {
    const client = makeClient({
      id: FLAG_ID,
      reference_no: "FLG-2026-001234",
      flag_status: "confirmed",
      beneficiary_type: "senior_citizen",
      beneficiary_id: null,
    });
    const res = makeRes();
    const next = jest.fn();

    await deleteHandler(
      { params: { id: FLAG_ID }, user: { id: "staff-id", role: "osca_admin" } },
      res,
      next,
    );

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
    expect(res.body.message).toMatch(/permanently deleted/i);
    const auditCall = client.query.mock.calls.find(([sql]) =>
      sql.includes("INSERT INTO audit_logs"),
    );
    expect(JSON.parse(auditCall[1][2])).toMatchObject({
      flag_status: "confirmed",
      reason: "confirmed_unlinked_flag_cleanup",
    });
    expect(client.query).toHaveBeenCalledWith(
      "DELETE FROM fraud_flags WHERE id = $1",
      [FLAG_ID],
    );
    expect(client.query.mock.calls.at(-1)[0]).toBe("COMMIT");
    expect(client.release).toHaveBeenCalled();
  });

  test("does not allow deleting a linked confirmed flag", async () => {
    const client = makeClient({
      id: FLAG_ID,
      reference_no: "FLG-2026-001234",
      flag_status: "confirmed",
      beneficiary_type: "senior_citizen",
      beneficiary_id: "a12b3c4d-5e6f-4789-8a0b-1c2d3e4f5a6b",
    });
    const res = makeRes();

    await deleteHandler(
      { params: { id: FLAG_ID }, user: { id: "staff-id", role: "osca_admin" } },
      res,
      jest.fn(),
    );

    expect(res.statusCode).toBe(400);
    expect(res.body.message).toMatch(/without a linked beneficiary/i);
    expect(
      client.query.mock.calls.some(([sql]) =>
        sql.includes("DELETE FROM fraud_flags"),
      ),
    ).toBe(false);
    expect(client.query).toHaveBeenCalledWith("ROLLBACK");
  });
});
