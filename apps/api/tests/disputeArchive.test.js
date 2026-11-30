let mockCurrentUser = null;

jest.mock("../src/config/database", () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));
jest.mock("../src/middleware/auth", () => ({
  authenticate: (req, res, next) => {
    req.user = mockCurrentUser;
    next();
  },
  authenticateBeneficiary: (req, res, next) => next(),
  authenticateEstablishment: (req, res, next) => next(),
  requireRole: () => (req, res, next) => next(),
}));
jest.mock("../src/services/fcmService", () => ({
  sendPushNotification: jest.fn(),
}));
jest.mock("../src/services/smsService", () => ({ sendSms: jest.fn() }));
jest.mock("../src/services/storageService", () => ({
  uploadDisputeDocument: jest.fn(),
  buildAbsoluteApiUploadUrl: jest.fn(),
}));

const jwt = require("jsonwebtoken");
const pool = require("../src/config/database");
const router = require("../src/routes/disputes");

const STAFF_ID = "00000000-0000-4000-8000-000000000001";
const DISPUTE_ID = "00000000-0000-4000-8000-000000000002";
const SECRET = "test-staff-secret";
process.env.JWT_SECRET_STAFF = SECRET;

function routeStack(method, path) {
  return router.stack
    .find((layer) => layer.route?.path === path && layer.route.methods[method])
    .route.stack.map((layer) => layer.handle);
}

async function runRoute(stack, req, res) {
  for (const handler of stack) {
    const outcome = await new Promise((resolve) => {
      let settled = false;
      const done = (value) => {
        if (!settled) {
          settled = true;
          resolve(value);
        }
      };
      const next = (err) => done(err ? { error: err } : { next: true });
      Promise.resolve(handler(req, res, next)).then(
        () => done({ finished: true }),
        (err) => done({ error: err }),
      );
    });
    if (outcome.error) return outcome;
    if (outcome.finished) return outcome;
  }
  return { finished: true };
}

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

function makeStepUpToken() {
  return jwt.sign({ id: STAFF_ID, step_up: true }, SECRET, {
    expiresIn: "1m",
  });
}

function makeClient(dispute) {
  const client = {
    query: jest.fn(),
    release: jest.fn(),
  };
  client.query
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: dispute ? [dispute] : [] })
    .mockResolvedValueOnce({ rows: [{ archived_at: "2026-03-01T10:00:00Z" }] })
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [] });
  return client;
}

function makeRequest(stepUpToken = makeStepUpToken(), portalRole = "osca_admin") {
  mockCurrentUser = { id: STAFF_ID, portalRole };
  return {
    params: { id: DISPUTE_ID },
    headers: stepUpToken ? { "x-step-up-token": stepUpToken } : {},
    user: mockCurrentUser,
  };
}

beforeEach(() => {
  pool.query.mockReset();
  pool.connect.mockReset();
});

describe("PATCH /api/disputes/:id/archive", () => {
  const stack = routeStack("patch", "/:id/archive");

  test("requires step-up proof before opening a transaction", async () => {
    const res = makeRes();
    await runRoute(stack, makeRequest(null), res);

    expect(res.statusCode).toBe(401);
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test.each(["resolved", "rejected"])(
    "archives a %s dispute and preserves its history in the transaction",
    async (status) => {
      const dispute = {
        id: DISPUTE_ID,
        reference_no: "DSP-2026-000123",
        dispute_type: "wrong_denial",
        status,
        beneficiary_type: "senior_citizen",
        archived_at: null,
      };
      const client = makeClient(dispute);
      pool.connect.mockResolvedValue(client);

      const res = makeRes();
      const outcome = await runRoute(stack, makeRequest(), res);

      expect(outcome.error).toBeUndefined();
      expect(res.body.message).toMatch(
        /history and supporting document are retained/,
      );
      expect(client.query).toHaveBeenCalledWith(
        expect.stringMatching(/INSERT INTO dispute_status_logs/),
        [DISPUTE_ID, status, STAFF_ID],
      );
      expect(client.query).toHaveBeenCalledWith(
        expect.stringMatching(/'dispute_archived'/),
        [
          STAFF_ID,
          DISPUTE_ID,
          JSON.stringify({
            reference_no: "DSP-2026-000123",
            dispute_type: "wrong_denial",
            status,
          }),
        ],
      );
      expect(
        client.query.mock.calls[client.query.mock.calls.length - 1][0],
      ).toBe("COMMIT");
      expect(client.release).toHaveBeenCalled();
    },
  );

  test("rejects non-terminal disputes without updating or auditing them", async () => {
    const client = makeClient({
      id: DISPUTE_ID,
      dispute_type: "wrong_denial",
      status: "under_review",
      beneficiary_type: "senior_citizen",
      archived_at: null,
    });
    pool.connect.mockResolvedValue(client);

    const outcome = await runRoute(stack, makeRequest(), makeRes());

    expect(outcome.error.statusCode).toBe(409);
    expect(client.query).toHaveBeenCalledWith("ROLLBACK");
    expect(client.query.mock.calls.some(([sql]) => /UPDATE disputes/.test(sql))).toBe(
      false,
    );
    expect(client.query.mock.calls.some(([sql]) => /INSERT INTO audit_logs/.test(sql))).toBe(
      false,
    );
  });

  test("enforces office scope before archiving", async () => {
    const client = makeClient({
      id: DISPUTE_ID,
      dispute_type: "wrong_denial",
      status: "resolved",
      beneficiary_type: "pwd",
      archived_at: null,
    });
    pool.connect.mockResolvedValue(client);

    const outcome = await runRoute(stack, makeRequest(undefined, "osca_admin"), makeRes());

    expect(outcome.error.statusCode).toBe(403);
    expect(client.query).toHaveBeenCalledWith("ROLLBACK");
    expect(client.query.mock.calls.some(([sql]) => /UPDATE disputes/.test(sql))).toBe(
      false,
    );
  });
});
