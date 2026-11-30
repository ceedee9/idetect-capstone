jest.mock("../src/config/database", () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));
jest.mock("../src/middleware/auth", () => ({
  authenticate: (req, res, next) => next(),
  requireRole: () => (req, res, next) => next(),
}));
jest.mock("../src/services/smsService", () => ({
  sendSms: jest.fn(() => Promise.resolve()),
}));
jest.mock("../src/services/emailService", () => ({
  sendEstablishmentSetupLink: jest.fn(() =>
    Promise.resolve({ success: true }),
  ),
}));

const pool = require("../src/config/database");
const router = require("../src/routes/establishments");

const deleteHandler = router.stack.find(
  (layer) => layer.route?.path === "/:id" && layer.route.methods.delete,
).route.stack.at(-1).handle;

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function makeReq() {
  return {
    params: { id: "11111111-2222-4333-8444-555555555555" },
    user: { id: "admin-1" },
  };
}

describe("establishment deletion", () => {
  let client;

  beforeEach(() => {
    jest.clearAllMocks();
    client = {
      query: jest.fn(async (sql) => {
        if (sql.includes("SELECT id, business_name, status")) {
          return {
            rows: [
              {
                id: "11111111-2222-4333-8444-555555555555",
                business_name: "Test Establishment",
                status: "revoked",
              },
            ],
          };
        }
        if (sql.startsWith("DELETE FROM establishments")) {
          return { rowCount: 1 };
        }
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    pool.connect.mockResolvedValue(client);
  });

  test("writes the deletion audit row only after the delete succeeds", async () => {
    const res = makeRes();
    const next = jest.fn();

    await deleteHandler(makeReq(), res, next);

    const statements = client.query.mock.calls.map(([sql]) => sql);
    const deleteIndex = statements.findIndex((sql) =>
      sql.startsWith("DELETE FROM establishments"),
    );
    const auditIndex = statements.findIndex((sql) =>
      sql.includes("INSERT INTO audit_logs"),
    );

    expect(next).not.toHaveBeenCalled();
    expect(res.body.message).toContain("Test Establishment");
    expect(statements[0]).toBe("BEGIN");
    expect(statements[1]).toContain("FOR UPDATE");
    expect(deleteIndex).toBeGreaterThan(0);
    expect(auditIndex).toBeGreaterThan(deleteIndex);
    expect(statements.at(-1)).toBe("COMMIT");
    expect(client.release).toHaveBeenCalled();
  });

  test("rolls back and reports linked-history blockers without logging a deletion", async () => {
    const foreignKeyError = Object.assign(new Error("foreign key violation"), {
      code: "23503",
    });
    client.query.mockImplementation(async (sql) => {
      if (sql.includes("SELECT id, business_name, status")) {
        return {
          rows: [
            {
              id: "11111111-2222-4333-8444-555555555555",
              business_name: "Test Establishment",
              status: "revoked",
            },
          ],
        };
      }
      if (sql.startsWith("DELETE FROM establishments")) {
        throw foreignKeyError;
      }
      return { rows: [] };
    });
    const res = makeRes();
    const next = jest.fn();

    await deleteHandler(makeReq(), res, next);

    const statements = client.query.mock.calls.map(([sql]) => sql);
    const error = next.mock.calls[0][0];

    expect(statements).toContain("ROLLBACK");
    expect(statements.some((sql) => sql.includes("INSERT INTO audit_logs"))).toBe(
      false,
    );
    expect(statements).not.toContain("COMMIT");
    expect(error.statusCode).toBe(409);
    expect(error.message).toContain("linked records");
    expect(client.release).toHaveBeenCalled();
  });
});
