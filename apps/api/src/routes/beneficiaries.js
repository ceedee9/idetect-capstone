// src/routes/beneficiaries.js
// Beneficiary record management for OSCA and PDAO portals.
//
//   GET    /api/beneficiaries         — List records (filtered by role)
//   GET    /api/beneficiaries/:id     — Get single record
//   POST   /api/beneficiaries         — Create new record
//   PATCH  /api/beneficiaries/:id     — Update record
//   PATCH  /api/beneficiaries/:id/status — Change status (active/suspended/revoked)

const express = require("express");
const { body, param, validationResult } = require("express-validator");
const pool = require("../config/database");
const { authenticate, requireRole } = require("../middleware/auth");
const { createError } = require("../middleware/errorHandler");
const { requireStepUp } = require("../middleware/stepUp");
const { maskBeneficiary } = require("../utils/privacy");
const { sendSms } = require("../services/smsService");
const { sendPushNotification } = require("../services/fcmService");
const {
  REASON_MAX_LENGTH,
  changedFields,
  ownerVisibleLabels,
  buildEditNotice,
} = require("../utils/recordEdit");

const router = express.Router();
const DEFAULT_MAX_IMPORT_ROWS = 20000;
const parsedMaxImportRows = parseInt(
  process.env.BENEFICIARY_IMPORT_MAX_ROWS || "",
  10,
);
const MAX_IMPORT_ROWS =
  Number.isFinite(parsedMaxImportRows) && parsedMaxImportRows > 0
    ? parsedMaxImportRows
    : DEFAULT_MAX_IMPORT_ROWS;
const IMPORT_INSERT_CHUNK_SIZE = 500;

// All routes require staff authentication
router.use(authenticate);
router.use(requireRole(["osca_admin", "pdao_admin"]));

// Helper: get the beneficiary_type this admin can access
const getTypeForRole = (role) => {
  return role === "osca_admin" || role === "osca_super_admin"
    ? "senior_citizen"
    : "pwd";
};

const PWD_ID_PATTERN = /^\d{2}-\d{4}-\d{3}-\d{7}$/;

const normalizeDate = (value) => {
  if (!value) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    return parsed.toISOString().slice(0, 10);
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return null;
};

const normalizeMobile = (value) => {
  if (!value) return null;
  const cleaned = String(value)
    .replace(/[^\d+]/g, "")
    .trim();
  return cleaned || null;
};

const normalizeImportRecord = (raw, type) => {
  const id_number = String(raw.id_number || "")
    .trim()
    .toUpperCase();
  const full_name = String(raw.full_name || "")
    .trim()
    .replace(/\s+/g, " ");
  const birthdate = normalizeDate(raw.birthdate);
  const validity_start =
    normalizeDate(raw.validity_start) || new Date().toISOString().slice(0, 10);

  let validity_end = normalizeDate(raw.validity_end);
  if (!validity_end) {
    const nextYear = new Date(validity_start);
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    validity_end = nextYear.toISOString().slice(0, 10);
  }

  const issuing_office =
    String(raw.issuing_office || "").trim() ||
    (type === "senior_citizen" ? "OSCA Valenzuela" : "PDAO Valenzuela");
  const registered_mobile = normalizeMobile(raw.registered_mobile);
  const disability_type =
    type === "pwd" ? String(raw.disability_type || "").trim() || null : null;

  if (!id_number) return { error: "id_number is required" };
  if (type === "pwd" && !PWD_ID_PATTERN.test(id_number)) {
    return { error: "id_number must match PWD format 00-0000-000-0000000" };
  }
  if (!full_name) return { error: "full_name is required" };
  if (!birthdate) return { error: "birthdate must be a valid date" };
  if (!validity_start) return { error: "validity_start must be a valid date" };
  if (!validity_end) return { error: "validity_end must be a valid date" };
  if (new Date(validity_end) < new Date(validity_start)) {
    return { error: "validity_end must not be earlier than validity_start" };
  }

  return {
    record: {
      // Normalize id_number for storage: strip all non-alphanumeric characters
      // and uppercase. Matches the normalization applied at verification query
      // time in verification.js so lookups are always consistent.
      id_number: id_number.replace(/[^A-Z0-9]/g, ""),
      full_name,
      birthdate,
      issuing_office,
      validity_start,
      validity_end,
      registered_mobile,
      disability_type,
    },
  };
};

// ── GET /api/beneficiaries ─────────────────────────────────────
router.get("/", async (req, res, next) => {
  try {
    const type = getTypeForRole(req.user.role);
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const offset = (page - 1) * limit;
    const search = req.query.search || "";
    const status = req.query.status || null;

    let query = `
      SELECT id, reference_no, id_number, full_name, birthdate, beneficiary_type,
             issuing_office, validity_start, validity_end, status,
             disability_type, suspension_start_date, suspension_end_date,
             created_at
      FROM beneficiaries
      WHERE beneficiary_type = $1
    `;
    const params = [type];
    let paramIdx = 2;

    if (search) {
      query += ` AND (full_name ILIKE $${paramIdx} OR id_number ILIKE $${paramIdx} OR reference_no ILIKE $${paramIdx})`;
      params.push(`%${search}%`);
      paramIdx++;
    }
    if (status) {
      query += ` AND status = $${paramIdx}`;
      params.push(status);
      paramIdx++;
    }

    query += ` ORDER BY full_name ASC LIMIT $${paramIdx} OFFSET $${paramIdx + 1}`;
    params.push(limit, offset);

    const result = await pool.query(query, params);

    const countParams = [type];
    let countQuery =
      "SELECT COUNT(*) FROM beneficiaries WHERE beneficiary_type = $1";
    if (search) {
      countQuery += ` AND (full_name ILIKE $2 OR id_number ILIKE $2 OR reference_no ILIKE $2)`;
      countParams.push(`%${search}%`);
    }

    const countResult = await pool.query(countQuery, countParams);

    res.json({
      data: result.rows.map(maskBeneficiary),
      pagination: {
        page,
        limit,
        total: parseInt(countResult.rows[0].count),
        pages: Math.ceil(countResult.rows[0].count / limit),
      },
    });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/beneficiaries/:id ─────────────────────────────────
router.get("/:id([0-9a-fA-F-]{36})/sensitive", async (req, res, next) => {
  try {
    const type = getTypeForRole(req.user.role);
    const result = await pool.query(
      `SELECT id, id_number, beneficiary_type
       FROM beneficiaries
       WHERE id = $1 AND beneficiary_type = $2`,
      [req.params.id, type],
    );

    if (!result.rows.length) throw createError(404, "Beneficiary not found");

    res.json({ id_number: result.rows[0].id_number });
  } catch (err) {
    next(err);
  }
});

router.get("/:id([0-9a-fA-F-]{36})/sensitive-detail", requireStepUp, async (req, res, next) => {
  try {
    const type = getTypeForRole(req.user.role);
    const result = await pool.query(
      `SELECT *
       FROM beneficiaries
       WHERE id = $1 AND beneficiary_type = $2`,
      [req.params.id, type],
    );

    if (!result.rows.length) throw createError(404, "Beneficiary not found");

    const detail = maskBeneficiary(result.rows[0]);
    delete detail.age_band;
    detail.birthdate = result.rows[0].birthdate;

    await pool.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, metadata)
       VALUES ($1, 'sensitive_data_revealed', 'beneficiaries', $2, $3)`,
      [
        req.user.id,
        req.params.id,
        JSON.stringify({
          fields: ["beneficiary_detail", "birthdate"],
          beneficiary_type: result.rows[0].beneficiary_type,
        }),
      ],
    );

    res.json(detail);
  } catch (err) {
    next(err);
  }
});

router.get("/:id([0-9a-fA-F-]{36})", async (req, res, next) => {
  try {
    const type = getTypeForRole(req.user.role);

    const result = await pool.query(
      "SELECT * FROM beneficiaries WHERE id = $1 AND beneficiary_type = $2",
      [req.params.id, type],
    );

    if (!result.rows.length) throw createError(404, "Beneficiary not found");
    res.json(maskBeneficiary(result.rows[0]));
  } catch (err) {
    next(err);
  }
});

// ── DELETE /api/beneficiaries/:id ─────────────────────────────
// Only revoked records can be permanently deleted.
router.delete(
  "/:id([0-9a-fA-F-]{36})",
  param("id").isUUID(),
  requireStepUp,
  body("reason").isString().trim().isLength({ min: 3, max: 500 }),
  async (req, res, next) => {
    const client = await pool.connect();
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const type = getTypeForRole(req.user.role);
      await client.query("BEGIN");

      const existing = await client.query(
        `SELECT id, beneficiary_type, status
         FROM beneficiaries
         WHERE id = $1 AND beneficiary_type = $2
         FOR UPDATE`,
        [req.params.id, type],
      );

      if (!existing.rows.length)
        throw createError(404, "Beneficiary not found");
      if (existing.rows[0].status !== "revoked") {
        throw createError(
          400,
          "Only revoked beneficiaries can be deleted. Revoke the record first.",
        );
      }

      const linkedDisputes = await client.query(
        `SELECT
           COUNT(*) FILTER (WHERE d.archived_at IS NULL)::int AS active_list_count,
           COUNT(*) FILTER (WHERE d.archived_at IS NOT NULL)::int AS archived_count
         FROM disputes d
         JOIN beneficiary_accounts ba ON ba.id = d.beneficiary_account_id
         WHERE ba.beneficiary_id = $1`,
        [req.params.id],
      );
      const disputeCounts = linkedDisputes.rows[0];
      const activeDisputeCount = Number(disputeCounts.active_list_count);
      const archivedDisputeCount = Number(disputeCounts.archived_count);
      if (activeDisputeCount > 0) {
        throw createError(
          409,
          `This beneficiary is linked to ${activeDisputeCount} dispute(s) that must be resolved and archived before deletion.`,
        );
      }

      await client.query("DELETE FROM beneficiaries WHERE id = $1", [
        req.params.id,
      ]);
      await client.query(
        `INSERT INTO audit_logs (user_id, action, target_table, target_id, metadata)
         VALUES ($1, 'beneficiary_deleted', 'beneficiaries', $2, $3)`,
        [
          req.user.id,
          req.params.id,
          JSON.stringify({
            beneficiary_type: existing.rows[0].beneficiary_type,
            previous_status: existing.rows[0].status,
            reason: req.body.reason.trim(),
            archived_disputes_retained: archivedDisputeCount,
            deleted_by: req.user.id,
          }),
        ],
      );

      await client.query("COMMIT");
      res.json({
        message:
          "Beneficiary record permanently deleted. Archived dispute history and supporting files were retained without the beneficiary account link.",
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      if (err.code === "23503") {
        return next(
          createError(
            409,
            err.constraint === "disputes_beneficiary_account_id_fkey"
              ? "This beneficiary is linked to a dispute that must be archived before deletion."
              : "A retained record still references this beneficiary, so it cannot be permanently deleted.",
          ),
        );
      }
      next(err);
    } finally {
      client.release();
    }
  },
);

// ── POST /api/beneficiaries/import ─────────────────────────────
router.post("/import", async (req, res, next) => {
  try {
    const type = getTypeForRole(req.user.role);
    const rows = Array.isArray(req.body?.records) ? req.body.records : null;

    if (!rows || rows.length === 0) {
      return res
        .status(400)
        .json({ message: "records must be a non-empty array" });
    }

    if (rows.length > MAX_IMPORT_ROWS) {
      return res
        .status(400)
        .json({ message: `Maximum ${MAX_IMPORT_ROWS} rows per import.` });
    }

    const invalidRows = [];
    const validRows = [];

    rows.forEach((row, index) => {
      const normalized = normalizeImportRecord(row, type);
      if (normalized.error) {
        invalidRows.push({ row: index + 1, error: normalized.error });
      } else {
        validRows.push(normalized.record);
      }
    });

    if (validRows.length === 0) {
      return res.status(400).json({
        message: "No valid rows found in import payload.",
        summary: {
          total: rows.length,
          valid: 0,
          inserted: 0,
          duplicates: 0,
          invalid: invalidRows.length,
        },
        invalidRows,
      });
    }

    let inserted = 0;
    let duplicates = 0;

    // Split rows into 500-row chunks
    const chunks = [];
    for (let i = 0; i < validRows.length; i += IMPORT_INSERT_CHUNK_SIZE) {
      chunks.push(validRows.slice(i, i + IMPORT_INSERT_CHUNK_SIZE));
    }

    const insertSql = `INSERT INTO beneficiaries
        (id_number, full_name, birthdate, beneficiary_type,
         issuing_office, validity_start, validity_end,
         registered_mobile, disability_type, created_by, updated_by)
       VALUES %VALUES%
       ON CONFLICT DO NOTHING
       RETURNING id_number`;

    // Process chunks in parallel batches of 5 (respects the pool size of 10).
    // Each chunk runs in its own transaction on its own connection, so no
    // single connection is held open for the full import duration.
    const PARALLEL_WORKERS = 5;
    try {
      for (let b = 0; b < chunks.length; b += PARALLEL_WORKERS) {
        const batch = chunks.slice(b, b + PARALLEL_WORKERS);
        const batchResults = await Promise.all(
          batch.map(async (chunk) => {
            const c = await pool.connect();
            try {
              await c.query("BEGIN");

              const values = [];
              const placeholders = [];
              chunk.forEach((row, idx) => {
                const base = idx * 11;
                placeholders.push(
                  `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9},$${base + 10},$${base + 11})`,
                );
                values.push(
                  row.id_number,
                  row.full_name,
                  row.birthdate,
                  type,
                  row.issuing_office,
                  row.validity_start,
                  row.validity_end,
                  row.registered_mobile,
                  row.disability_type,
                  req.user.id,
                  req.user.id,
                );
              });

              const result = await c.query(
                insertSql.replace("%VALUES%", placeholders.join(",")),
                values,
              );

              await c.query("COMMIT");
              return {
                ins: result.rowCount,
                dup: chunk.length - result.rowCount,
              };
            } catch (chunkErr) {
              await c.query("ROLLBACK");
              throw chunkErr;
            } finally {
              c.release();
            }
          }),
        );

        for (const r of batchResults) {
          inserted += r.ins;
          duplicates += r.dup;
        }
      }

      // Audit log written after all chunks complete
      await pool.query(
        `INSERT INTO audit_logs (user_id, action, target_table, metadata)
         VALUES ($1, 'beneficiary_bulk_import', 'beneficiaries', $2)`,
        [
          req.user.id,
          JSON.stringify({
            beneficiary_type: type,
            total: rows.length,
            valid: validRows.length,
            inserted,
            duplicates,
            invalid: invalidRows.length,
          }),
        ],
      );
    } catch (dbErr) {
      throw dbErr;
    }

    return res.status(200).json({
      message: "Bulk import processed.",
      summary: {
        total: rows.length,
        valid: validRows.length,
        inserted,
        duplicates,
        invalid: invalidRows.length,
      },
      invalidRows,
    });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/beneficiaries/recently-auto-suspended ─────────────
// Returns beneficiaries that were automatically suspended in the last N hours
// (default 24h) due to flag threshold being reached. Used by OSCA/PDAO
// BeneficiariesPage to show a staff-facing alert banner.
router.get("/recently-auto-suspended", async (req, res, next) => {
  try {
    const type = getTypeForRole(req.user.role);
    const hours = Math.min(parseInt(req.query.hours) || 24, 168); // max 7 days

    const result = await pool.query(
      `SELECT
         b.id, b.id_number, b.full_name, b.beneficiary_type,
         al.created_at AS suspended_at,
         (al.metadata->>'distinct_flaggers')::int AS distinct_flaggers,
         (al.metadata->>'threshold')::int         AS threshold
       FROM audit_logs al
       JOIN beneficiaries b ON b.id = al.target_id
       WHERE al.action = 'flag_confirmed'
         AND al.target_table = 'beneficiaries'
         AND (al.metadata->>'auto_suspended')::boolean = true
         AND al.created_at >= NOW() - ($1::int * INTERVAL '1 hour')
         AND b.beneficiary_type = $2
         AND b.status = 'suspended'
       ORDER BY al.created_at DESC
       LIMIT 20`,
      [hours, type],
    );

    res.json({
      data: result.rows.map(maskBeneficiary),
      total: result.rows.length,
      window_hours: hours,
    });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/beneficiaries/expiring-soon ───────────────────────
router.get("/expiring-soon", async (req, res, next) => {
  try {
    const type = getTypeForRole(req.user.role);
    const days = parseInt(req.query.days) || 30;
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);

    const result = await pool.query(
      `SELECT id, id_number, full_name, beneficiary_type,
              validity_end, status, registered_mobile,
              (validity_end - CURRENT_DATE) AS days_remaining
       FROM beneficiaries
       WHERE beneficiary_type = $1
         AND status = 'active'
         AND validity_end BETWEEN CURRENT_DATE AND (CURRENT_DATE + $2::int)
       ORDER BY validity_end ASC
       LIMIT $3`,
      [type, days, limit],
    );

    res.json({
      data: result.rows.map(maskBeneficiary),
      total: result.rows.length,
      window_days: days,
    });
  } catch (err) {
    next(err);
  }
});

// ── POST /api/beneficiaries ────────────────────────────────────
router.post(
  "/",
  [
    body("id_number").notEmpty().trim().toUpperCase(),
    body("full_name").notEmpty().trim(),
    body("birthdate").isDate(),
    body("issuing_office").notEmpty().trim(),
    body("validity_start").isDate(),
    body("validity_end").isDate(),
    body("registered_mobile").optional().isMobilePhone(),
    body("disability_type").optional().isString().trim(),
    body("address").optional().isString().trim(),
    body("contact_number").optional().isString().trim(),
    body("email").optional().isEmail().normalizeEmail(),
  ],
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const type = getTypeForRole(req.user.role);
      const {
        id_number,
        full_name,
        birthdate,
        issuing_office,
        validity_start,
        validity_end,
        registered_mobile,
        disability_type,
        address,
        contact_number,
        email,
      } = req.body;

      if (type === "pwd" && !PWD_ID_PATTERN.test(String(id_number || ""))) {
        return res.status(400).json({
          message: "PWD ID format must be 00-0000-000-0000000",
        });
      }

      // Normalize id_number for storage: strip punctuation, uppercase.
      // Matches the normalization in normalizeIdNumber() used at verification
      // query time, so the unique expression index on the normalized form works.
      const storedIdNumber = id_number.replace(/[^A-Z0-9]/g, "");

      const result = await pool.query(
        `INSERT INTO beneficiaries
         (id_number, full_name, birthdate, beneficiary_type,
          issuing_office, validity_start, validity_end,
          registered_mobile, disability_type,
          address, contact_number, email,
          created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13)
       RETURNING *`,
        [
          storedIdNumber,
          full_name,
          birthdate,
          type,
          issuing_office,
          validity_start,
          validity_end,
          registered_mobile || null,
          type === "pwd" ? disability_type || null : null,
          address || null,
          contact_number || null,
          email || null,
          req.user.id,
        ],
      );

      await pool.query(
        `INSERT INTO audit_logs (user_id, action, target_table, target_id, metadata)
       VALUES ($1, 'beneficiary_created', 'beneficiaries', $2, $3)`,
        [req.user.id, result.rows[0].id, JSON.stringify({ id_number })],
      );

      res.status(201).json(maskBeneficiary(result.rows[0]));
    } catch (err) {
      next(err);
    }
  },
);

// Tells the ID owner their record was edited (push + SMS). Names the kinds of
// details changed and the reason, never the values. The SMS goes to the number
// on file before the edit so a changed number cannot hide the notice.
async function notifyBeneficiaryRecordEdit(beneficiaryId, notice, mobile) {
  const accounts = await pool.query(
    `SELECT id, device_token FROM beneficiary_accounts WHERE beneficiary_id = $1`,
    [beneficiaryId],
  );

  for (const acct of accounts.rows) {
    await pool.query(
      `INSERT INTO notifications
         (beneficiary_account_id, notification_type, title, body, channel)
       VALUES ($1, 'general', $2, $3, 'push')`,
      [acct.id, notice.title, notice.body],
    );
    if (acct.device_token) {
      sendPushNotification(acct.device_token, notice.title, notice.body, {
        type: "beneficiary_record_updated",
      }).catch(() => {});
    }
    if (mobile) {
      await pool.query(
        `INSERT INTO notifications
           (beneficiary_account_id, notification_type, title, body, channel)
         VALUES ($1, 'general', $2, $3, 'sms')`,
        [acct.id, notice.title, notice.body],
      );
    }
  }

  if (mobile) sendSms(mobile, notice.smsBody).catch(() => {});

  return { accounts: accounts.rows.length, sms: Boolean(mobile) };
}

// ── PUT /api/beneficiaries/:id ────────────────────────────────
// REQ-2.7.4: Update record fields (corrections from dispute resolutions)
// A-07: a reason is required, saved in the audit log, and the ID owner is notified.
router.put(
  "/:id([0-9a-fA-F-]{36})",
  [
    body("reason")
      .exists({ values: "falsy" })
      .withMessage("A reason for the edit is required.")
      .bail()
      .isString()
      .trim()
      .notEmpty()
      .withMessage("A reason for the edit is required.")
      .isLength({ max: REASON_MAX_LENGTH })
      .withMessage(`The reason must be at most ${REASON_MAX_LENGTH} characters.`),
    body("full_name").optional().trim().notEmpty(),
    body("birthdate").optional().isDate(),
    body("issuing_office").optional().trim().notEmpty(),
    body("registered_mobile").optional({ nullable: true }).isMobilePhone(),
    body("disability_type").optional({ nullable: true }).isString().trim(),
    body("address").optional({ nullable: true }).isString().trim(),
    body("contact_number").optional({ nullable: true }).isString().trim(),
    body("email").optional({ values: "falsy" }).isEmail().normalizeEmail(),
    body("notes").optional({ nullable: true }).isString().trim(),
  ],
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const type = getTypeForRole(req.user.role);
      const existing = await pool.query(
        "SELECT * FROM beneficiaries WHERE id = $1 AND beneficiary_type = $2",
        [req.params.id, type],
      );
      if (!existing.rows.length)
        throw createError(404, "Beneficiary not found");

      const old = existing.rows[0];
      const {
        full_name,
        birthdate,
        issuing_office,
        registered_mobile,
        disability_type,
        address,
        contact_number,
        email,
        notes,
        reason,
      } = req.body;

      // Optional fields use an explicit "provided" flag so an empty value clears the field
      // while an omitted value leaves it unchanged.
      const provided = (value) => value !== undefined;
      const isPwd = type === "pwd";

      const updated = await pool.query(
        `UPDATE beneficiaries
         SET full_name         = COALESCE($1, full_name),
             birthdate         = COALESCE($2, birthdate),
             issuing_office    = COALESCE($3, issuing_office),
             registered_mobile = COALESCE($4, registered_mobile),
             disability_type   = CASE WHEN $5::boolean THEN $6 ELSE disability_type END,
             address           = CASE WHEN $7::boolean THEN $8 ELSE address END,
             contact_number    = CASE WHEN $9::boolean THEN $10 ELSE contact_number END,
             email             = CASE WHEN $11::boolean THEN $12 ELSE email END,
             notes             = CASE WHEN $13::boolean THEN $14 ELSE notes END,
             updated_by        = $15
         WHERE id = $16
         RETURNING *`,
        [
          full_name || null,
          normalizeDate(birthdate) || null,
          issuing_office || null,
          registered_mobile !== undefined
            ? normalizeMobile(registered_mobile)
            : null,
          isPwd && provided(disability_type),
          disability_type || null,
          provided(address),
          address || null,
          provided(contact_number),
          contact_number || null,
          provided(email),
          email || null,
          provided(notes),
          notes || null,
          req.user.id,
          req.params.id,
        ],
      );

      const after = updated.rows[0];
      const changed = changedFields(old, after);
      if (!changed.length) {
        return res.json({ ...maskBeneficiary(after), unchanged: true });
      }

      // The edit is already saved, so a notice failure must not fail the request.
      // The outcome is written to the audit log instead.
      const labels = ownerVisibleLabels(changed);
      let ownerNotice = { notified: false, accounts: 0, sms: false };
      if (labels.length) {
        try {
          const notice = buildEditNotice({
            beneficiaryType: type,
            labels,
            reason,
          });
          const sent = await notifyBeneficiaryRecordEdit(
            req.params.id,
            notice,
            old.registered_mobile || after.registered_mobile,
          );
          ownerNotice = {
            notified: sent.accounts > 0 || sent.sms,
            accounts: sent.accounts,
            sms: sent.sms,
          };
        } catch (err) {
          console.error("Record edit notice failed:", err.message);
          ownerNotice.error = true;
        }
      }

      await pool.query(
        `INSERT INTO audit_logs (user_id, action, target_table, target_id, metadata)
         VALUES ($1, 'beneficiary_updated', 'beneficiaries', $2, $3)`,
        [
          req.user.id,
          req.params.id,
          JSON.stringify({
            reason,
            changed_fields: changed,
            owner_notice: ownerNotice,
            old: {
              full_name: old.full_name,
              birthdate: old.birthdate,
              issuing_office: old.issuing_office,
              disability_type: old.disability_type,
              address: old.address,
              contact_number: old.contact_number,
              email: old.email,
              notes: old.notes,
            },
            new: {
              full_name,
              birthdate,
              issuing_office,
              disability_type,
              address,
              contact_number,
              email,
              notes,
            },
          }),
        ],
      );

      res.json({ ...maskBeneficiary(after), owner_notified: ownerNotice.notified });
    } catch (err) {
      next(err);
    }
  },
);

// ── POST /api/beneficiaries/:id/renew ─────────────────────────
// REQ-2.7.4: Process ID renewal — extend validity period
router.post(
  "/:id([0-9a-fA-F-]{36})/renew",
  [
    body("validity_end")
      .isDate()
      .withMessage("validity_end must be a valid date (YYYY-MM-DD)"),
    body("validity_start").optional().isDate(),
  ],
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const type = getTypeForRole(req.user.role);
      const existing = await pool.query(
        "SELECT * FROM beneficiaries WHERE id = $1 AND beneficiary_type = $2",
        [req.params.id, type],
      );
      if (!existing.rows.length)
        throw createError(404, "Beneficiary not found");

      const old = existing.rows[0];
      const validity_end = normalizeDate(req.body.validity_end);
      const validity_start =
        normalizeDate(req.body.validity_start) ||
        new Date().toISOString().slice(0, 10);

      if (new Date(validity_end) <= new Date(validity_start)) {
        return res
          .status(400)
          .json({ message: "validity_end must be after validity_start" });
      }

      // Activate the record if it was expired
      const newStatus = old.status === "expired" ? "active" : old.status;

      await pool.query(
        `UPDATE beneficiaries
         SET validity_start = $1, validity_end = $2, status = $3,
             status_reason = NULL, updated_by = $4
         WHERE id = $5`,
        [validity_start, validity_end, newStatus, req.user.id, req.params.id],
      );

      await pool.query(
        `INSERT INTO audit_logs (user_id, action, target_table, target_id, metadata)
         VALUES ($1, 'beneficiary_renewed', 'beneficiaries', $2, $3)`,
        [
          req.user.id,
          req.params.id,
          JSON.stringify({
            old_validity_end: old.validity_end,
            new_validity_end: validity_end,
            old_status: old.status,
            new_status: newStatus,
          }),
        ],
      );

      res.json({
        message: `ID renewed successfully. New validity: ${validity_start} to ${validity_end}.`,
        validity_start,
        validity_end,
        status: newStatus,
      });
    } catch (err) {
      next(err);
    }
  },
);

// Tells the beneficiary when their ID is suspended or reinstated (push + SMS).
// Messages carry no ID number.
async function notifyBeneficiaryStatusChange(beneficiaryId, newStatus) {
  const suspended = newStatus === "suspended";
  const title = suspended ? "Your ID Has Been Suspended" : "Your ID Has Been Reinstated";
  const body = suspended
    ? "Your iDetect ID has been suspended. Please contact your LGU office for details."
    : "Your iDetect ID has been reinstated and can be used again.";

  const accounts = await pool.query(
    `SELECT ba.id, ba.device_token, b.registered_mobile
       FROM beneficiary_accounts ba
       JOIN beneficiaries b ON b.id = ba.beneficiary_id
      WHERE b.id = $1`,
    [beneficiaryId],
  );

  for (const acct of accounts.rows) {
    await pool.query(
      `INSERT INTO notifications
         (beneficiary_account_id, notification_type, title, body, channel)
       VALUES ($1, 'general', $2, $3, 'push')`,
      [acct.id, title, body],
    );
    if (acct.device_token) {
      sendPushNotification(acct.device_token, title, body, {
        type: "beneficiary_status_changed",
      }).catch(() => {});
    }
    if (acct.registered_mobile) {
      await pool.query(
        `INSERT INTO notifications
           (beneficiary_account_id, notification_type, title, body, channel)
         VALUES ($1, 'general', $2, $3, 'sms')`,
        [acct.id, title, body],
      );
      sendSms(acct.registered_mobile, `${title}: ${body}`).catch(() => {});
    }
  }
}

// ── PATCH /api/beneficiaries/:id/status ───────────────────────
router.patch(
  "/:id/status",
  [
    body("status").isIn(["active", "suspended", "revoked", "expired"]),
    body("status_reason").optional().isString().trim().isLength({ max: 2500 }),
    body("suspension_start_date").optional().isISO8601(),
    body("suspension_end_date").optional().isISO8601(),
  ],
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const type = getTypeForRole(req.user.role);
      const {
        status,
        status_reason,
        suspension_start_date,
        suspension_end_date,
      } = req.body;
      const startDate =
        suspension_start_date || new Date().toISOString().slice(0, 10);
      const endDate = suspension_end_date || null;

      if (status === "suspended" && !endDate) {
        throw createError(400, "A suspension end date is required.");
      }
      if (status === "suspended" && !status_reason?.trim()) {
        throw createError(400, "A suspension reason is required.");
      }
      if (
        status === "suspended" &&
        new Date(endDate) < new Date(startDate)
      ) {
        throw createError(
          400,
          "Suspension end date cannot be earlier than the start date.",
        );
      }

      const existing = await pool.query(
        "SELECT * FROM beneficiaries WHERE id = $1 AND beneficiary_type = $2",
        [req.params.id, type],
      );
      if (!existing.rows.length)
        throw createError(404, "Beneficiary not found");

      const old_status = existing.rows[0].status;

      await pool.query(
        `UPDATE beneficiaries
       SET status = $1,
           status_reason = $2,
           suspension_start_date = $3,
           suspension_end_date = $4,
           updated_by = $5
       WHERE id = $6`,
        [
          status,
          status_reason || null,
          status === "suspended" ? startDate : null,
          status === "suspended" ? endDate : null,
          req.user.id,
          req.params.id,
        ],
      );

      await pool.query(
        `INSERT INTO audit_logs (user_id, action, target_table, target_id, metadata)
       VALUES ($1, 'beneficiary_status_changed', 'beneficiaries', $2, $3)`,
        [
          req.user.id,
          req.params.id,
          JSON.stringify({
            old_status,
            new_status: status,
            status_reason: status_reason || null,
            suspension_reason: status === "suspended" ? status_reason : null,
            suspension_start_date: status === "suspended" ? startDate : null,
            suspension_end_date: status === "suspended" ? endDate : null,
            suspension_expiry: status === "suspended" ? endDate : null,
            previous_suspension_start_date:
              existing.rows[0].suspension_start_date || null,
            previous_suspension_end_date:
              existing.rows[0].suspension_end_date || null,
          }),
        ],
      );

      const suspensionChanged =
        (status === "suspended" && old_status !== "suspended") ||
        (old_status === "suspended" && status !== "suspended");
      if (suspensionChanged) {
        notifyBeneficiaryStatusChange(req.params.id, status).catch((err) =>
          console.error("Beneficiary status notice failed:", err.message),
        );
      }

      res.json({ message: `Status updated to ${status}` });
    } catch (err) {
      next(err);
    }
  },
);

module.exports = router;
