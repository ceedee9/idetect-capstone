jest.mock("../src/config/database", () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));
jest.mock("../src/middleware/auth", () => ({
  authenticate: (req, res, next) => next(),
  requireRole: () => (req, res, next) => next(),
}));
jest.mock("../src/middleware/stepUp", () => ({
  requireStepUp: (req, res, next) => next(),
}));
jest.mock("../src/services/smsService", () => ({ sendSms: jest.fn() }));
jest.mock("../src/services/fcmService", () => ({
  sendPushNotification: jest.fn(),
}));

const pool = require("../src/config/database");
const router = require("../src/routes/beneficiaries");
const { requireStepUp } = require("../src/middleware/stepUp");

const BENEFICIARY_ID = "a12b3c4d-5e6f-4789-8a0b-1c2d3e4f5a6b";

const deleteRoute = router.stack.find(
  (layer) =>
    layer.route?.methods.delete && layer.route.path.includes("0-9a-fA-F"),
);
const deleteHandler = deleteRoute.route.stack.at(-1).handle;

function makeClient({ total = 0, activeList = 0, archived = 0 } = {}) {
  const client = {
    query: jest.fn(async (sql) => {
      if (sql.includes("SELECT id, beneficiary_type, status")) {
        return {
          rows: [
            {
              id: BENEFICIARY_ID,
              id_number: "SC-123",
              full_name: "Test Beneficiary",
              beneficiary_type: "senior_citizen",
              status: "revoked",
            },
          ],
        };
      }
      if (sql.includes("COUNT(*) FILTER (WHERE d.archived_at")) {
        return {
          rows: [
            {
              total_count: total,
              active_list_count: activeList,
              archived_count: archived,
            },
          ],
        };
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
    params: { id: BENEFICIARY_ID },
    body: { reason: "Duplicate record confirmed by staff" },
    user: { id: "staff-id", role: "osca_admin" },
  };
}

describe("DELETE /api/beneficiaries/:id", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("requires fresh step-up authentication", () => {
    expect(
      deleteRoute.route.stack.some((layer) => layer.handle === requireStepUp),
    ).toBe(true);
  });

  test("retains archived disputes while deleting the beneficiary", async () => {
    const client = makeClient({ total: 2, activeList: 0, archived: 2 });
    const next = jest.fn();
    const res = {
      body: null,
      json(value) {
        this.body = value;
        return this;
      },
    };

    await deleteHandler(makeReq(), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.body.message).toMatch(/archived dispute history.*retained/i);
    expect(client.query).toHaveBeenCalledWith(
      "DELETE FROM beneficiaries WHERE id = $1",
      [BENEFICIARY_ID],
    );
    const auditCall = client.query.mock.calls.find(([sql]) =>
      sql.includes("INSERT INTO audit_logs"),
    );
    const auditMetadata = JSON.parse(auditCall[1][2]);
    expect(auditMetadata).toMatchObject({
      beneficiary_type: "senior_citizen",
      reason: "Duplicate record confirmed by staff",
      archived_disputes_retained: 2,
    });
    expect(auditMetadata).not.toHaveProperty("id_number");
    expect(auditMetadata).not.toHaveProperty("full_name");
    expect(client.release).toHaveBeenCalled();
  });

  test("blocks deletion while an unarchived dispute remains", async () => {
    const client = makeClient({ total: 3, activeList: 1, archived: 2 });
    const next = jest.fn();

    await deleteHandler(makeReq(), {}, next);

    const error = next.mock.calls[0][0];
    expect(error.statusCode).toBe(409);
    expect(error.message).toContain("1 dispute(s)");
    expect(error.message).toContain("resolved and archived");
    expect(
      client.query.mock.calls.some(([sql]) =>
        sql.includes("DELETE FROM beneficiaries"),
      ),
    ).toBe(false);
    expect(client.query).toHaveBeenCalledWith("ROLLBACK");
  });

  test("continues deletion when no disputes reference the beneficiary", async () => {
    const client = makeClient();
    const res = {
      body: null,
      json(value) {
        this.body = value;
        return this;
      },
    };
    const next = jest.fn();

    await deleteHandler(makeReq(), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.body.message).toMatch(/permanently deleted/i);
    expect(client.query).toHaveBeenCalledWith(
      "DELETE FROM beneficiaries WHERE id = $1",
      [BENEFICIARY_ID],
    );
    expect(client.query.mock.calls.at(-1)[0]).toBe("COMMIT");
  });
});
