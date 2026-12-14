import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import type {Express, Request, Response} from 'express';

export type VerificationCategory = 'Public Figure' | 'Creator' | 'Business';

const ALLOWED_CATEGORIES = new Set<string>(['Public Figure', 'Creator', 'Business']);
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB per ID / Selfie image

const DEFAULT_OWNER_EMAILS = ['naimmaya109@gmail.com'];

function getConfiguredOwnerEmails(): Set<string> {
  const set = new Set<string>(DEFAULT_OWNER_EMAILS.map((e) => e.trim().toLowerCase()));
  const envVal = String(process.env.VERIFICATION_ADMIN_EMAILS || '').trim();
  if (envVal) {
    for (const part of envVal.split(',')) {
      const cleaned = part.trim().toLowerCase();
      if (cleaned) set.add(cleaned);
    }
  }
  return set;
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return '';
  return header.slice(7).trim();
}

function parseDataUrlImage(
  dataUrl: string,
  fieldLabel: string,
): {ext: string; buffer: Buffer} {
  const trimmed = String(dataUrl || '').trim();
  const match = trimmed.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    throw new Error(`${fieldLabel} must be a valid JPG, PNG, or WebP photo.`);
  }
  const mime = match[1].toLowerCase();
  const base64Body = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length < 100) {
    throw new Error(`${fieldLabel} appears to be empty or corrupted.`);
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error(`${fieldLabel} exceeds the 8 MB limit. Please upload a smaller image.`);
  }

  // Verify binary magic bytes match declared image type
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isWebp =
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (!isJpeg && !isPng && !isWebp) {
    throw new Error(`${fieldLabel} is not a valid image file.`);
  }

  let ext = 'jpg';
  if (isPng || mime === 'image/png') ext = 'png';
  else if (isWebp || mime === 'image/webp') ext = 'webp';
  return {ext, buffer};
}

export interface VerificationSystemDeps {
  db: Database.Database;
  app: Express;
  dataDir: string;
  verifyFirebaseIdToken: (
    idToken: string,
  ) => Promise<{uid: string; email: string | null; phone: string | null} | null>;
}

export interface VerificationSystemHandle {
  deleteUserVerificationData: (uid: string) => void;
}

export function initVerificationSystem(deps: VerificationSystemDeps): VerificationSystemHandle {
  const {db, app, dataDir, verifyFirebaseIdToken} = deps;

  // Private directory strictly outside public /uploads for sensitive NID/Passport & Selfie PII
  const docsDir = path.resolve(dataDir, 'verification_docs');
  fs.mkdirSync(docsDir, {recursive: true});

  db.exec(`
    CREATE TABLE IF NOT EXISTS verified_accounts (
      firebase_uid TEXT PRIMARY KEY,
      numeric_id INTEGER NOT NULL DEFAULT 0,
      full_name TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Public Figure',
      verified_by_uid TEXT NOT NULL DEFAULT '',
      verified_by_email TEXT NOT NULL DEFAULT '',
      is_owner_verified INTEGER NOT NULL DEFAULT 0,
      verified_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS verification_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firebase_uid TEXT NOT NULL,
      numeric_id INTEGER NOT NULL DEFAULT 0,
      applicant_email TEXT NOT NULL DEFAULT '',
      applicant_avatar TEXT NOT NULL DEFAULT '',
      full_name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('Public Figure', 'Creator', 'Business')),
      id_doc_file TEXT NOT NULL,
      selfie_doc_file TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
      rejection_reason TEXT NOT NULL DEFAULT '',
      reviewed_by_uid TEXT NOT NULL DEFAULT '',
      reviewed_by_email TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT,
      reapply_after TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_verif_req_uid ON verification_requests(firebase_uid, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_verif_req_status ON verification_requests(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS verification_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firebase_uid TEXT NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_verif_notif_uid ON verification_notifications(firebase_uid, created_at DESC);

    CREATE TABLE IF NOT EXISTS verification_admins (
      firebase_uid TEXT PRIMARY KEY,
      email TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'owner',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  function isUserAdmin(uid: string, email: string | null): boolean {
    const ownerEmails = getConfiguredOwnerEmails();
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (cleanEmail && ownerEmails.has(cleanEmail)) {
      // Ensure owner is persisted in verification_admins
      db.prepare(
        `INSERT OR IGNORE INTO verification_admins (firebase_uid, email, role, created_at)
         VALUES (?, ?, 'owner', ?)`,
      ).run(uid, cleanEmail, new Date().toISOString());
      return true;
    }
    const row = db
      .prepare('SELECT firebase_uid FROM verification_admins WHERE firebase_uid = ?')
      .get(uid) as {firebase_uid: string} | undefined;
    return Boolean(row);
  }

  function hasAnyAdminClaimed(): boolean {
    const row = db.prepare('SELECT COUNT(*) as c FROM verification_admins').get() as {c: number};
    return Number(row?.c || 0) > 0;
  }

  function savePrivateDocImage(prefix: string, dataUrl: string, label: string): string {
    const {ext, buffer} = parseDataUrlImage(dataUrl, label);
    const filename = `${prefix}_${Date.now()}_${crypto.randomBytes(10).toString('hex')}.${ext}`;
    const targetPath = path.resolve(docsDir, filename);
    if (!targetPath.startsWith(docsDir + path.sep)) {
      throw new Error('Invalid document path.');
    }
    fs.writeFileSync(targetPath, buffer);
    return filename;
  }

  function removePrivateDocFile(filename: string | null | undefined) {
    if (!filename || !/^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(filename)) return;
    const targetPath = path.resolve(docsDir, filename);
    if (!targetPath.startsWith(docsDir + path.sep)) return;
    try {
      if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
    } catch {
      // Ignore cleanup errors
    }
  }

  function addNotification(
    uid: string,
    type: 'verification_approved' | 'verification_rejected' | 'verification_revoked',
    title: string,
    message: string,
    reason = '',
  ) {
    db.prepare(
      `INSERT INTO verification_notifications (firebase_uid, type, title, message, reason, read, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`,
    ).run(uid, type, title, message, reason, new Date().toISOString());
  }

  function formatRequestRow(r: Record<string, unknown>) {
    return {
      id: Number(r.id),
      uid: String(r.firebase_uid),
      numericId: Number(r.numeric_id || 0),
      applicantEmail: String(r.applicant_email || ''),
      applicantAvatar: String(r.applicant_avatar || ''),
      fullName: String(r.full_name || ''),
      category: String(r.category || 'Public Figure') as VerificationCategory,
      idDocFile: String(r.id_doc_file || ''),
      selfieDocFile: String(r.selfie_doc_file || ''),
      reason: String(r.reason || ''),
      status: String(r.status || 'pending') as 'pending' | 'approved' | 'rejected',
      rejectionReason: String(r.rejection_reason || ''),
      reviewedByEmail: String(r.reviewed_by_email || ''),
      reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
      reapplyAfter: r.reapply_after ? String(r.reapply_after) : null,
      createdAt: String(r.created_at || ''),
      updatedAt: String(r.updated_at || ''),
    };
  }

  async function requireFirebaseAuth(
    req: Request,
    res: Response,
  ): Promise<{uid: string; email: string | null; phone: string | null} | null> {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({error: 'Authentication required. Please sign in again.'});
      return null;
    }
    const verified = await verifyFirebaseIdToken(token);
    if (!verified?.uid) {
      res.status(401).json({error: 'Session expired. Please sign in again.'});
      return null;
    }
    return verified;
  }

  function buildMyStatusPayload(uid: string, email: string | null) {
    const isAdmin = isUserAdmin(uid, email);
    const canClaimOwner = !isAdmin && !hasAnyAdminClaimed();

    const badgeRow = db
      .prepare('SELECT * FROM verified_accounts WHERE firebase_uid = ?')
      .get(uid) as Record<string, unknown> | undefined;

    const latestReqRow = db
      .prepare(
        `SELECT * FROM verification_requests
         WHERE firebase_uid = ?
         ORDER BY id DESC
         LIMIT 1`,
      )
      .get(uid) as Record<string, unknown> | undefined;

    const latestRequest = latestReqRow ? formatRequestRow(latestReqRow) : null;

    let cooldownActive = false;
    let cooldownDaysLeft = 0;
    let reapplyAfter: string | null = null;

    if (!badgeRow && latestRequest?.status === 'rejected' && latestRequest.reapplyAfter) {
      const targetMs = new Date(latestRequest.reapplyAfter).getTime();
      const diffMs = targetMs - Date.now();
      if (Number.isFinite(diffMs) && diffMs > 0) {
        cooldownActive = true;
        cooldownDaysLeft = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
        reapplyAfter = latestRequest.reapplyAfter;
      }
    }

    const notifRows = db
      .prepare(
        `SELECT * FROM verification_notifications
         WHERE firebase_uid = ?
         ORDER BY id DESC
         LIMIT 30`,
      )
      .all(uid) as Array<Record<string, unknown>>;

    const notifications = notifRows.map((n) => ({
      id: Number(n.id),
      type: String(n.type),
      title: String(n.title),
      message: String(n.message),
      reason: String(n.reason || ''),
      read: Boolean(n.read),
      createdAt: String(n.created_at),
    }));

    const pendingAdminCount = isAdmin
      ? Number(
          (
            db
              .prepare(`SELECT COUNT(*) as c FROM verification_requests WHERE status = 'pending'`)
              .get() as {c: number}
          )?.c || 0,
        )
      : 0;

    return {
      isVerified: Boolean(badgeRow),
      badge: badgeRow
        ? {
            uid: String(badgeRow.firebase_uid),
            numericId: Number(badgeRow.numeric_id || 0),
            fullName: String(badgeRow.full_name || ''),
            category: String(badgeRow.category || 'Public Figure'),
            isOwnerVerified: Boolean(badgeRow.is_owner_verified),
            verifiedAt: String(badgeRow.verified_at || ''),
          }
        : null,
      isAdmin,
      canClaimOwner,
      pendingAdminCount,
      latestRequest,
      cooldownActive,
      cooldownDaysLeft,
      reapplyAfter,
      notifications,
      unreadNotificationsCount: notifications.filter((n) => !n.read).length,
    };
  }

  // 1. PUBLIC NON-PII DIRECTORY OF ALL VERIFIED BADGES (shows Blue Tick everywhere!)
  app.get('/api/verification/badges', (_req: Request, res: Response) => {
    try {
      const rows = db
        .prepare(
          `SELECT firebase_uid, numeric_id, category, is_owner_verified, verified_at
           FROM verified_accounts
           ORDER BY verified_at DESC`,
        )
        .all() as Array<Record<string, unknown>>;

      res.json({
        badges: rows.map((r) => ({
          uid: String(r.firebase_uid),
          numericId: Number(r.numeric_id || 0),
          category: String(r.category || 'Public Figure'),
          isOwnerVerified: Boolean(r.is_owner_verified),
          verifiedAt: String(r.verified_at || ''),
        })),
      });
    } catch {
      res.status(500).json({error: 'Failed to load verified badges.'});
    }
  });

  // 2. CURRENT USER VERIFICATION STATUS, ADMIN ROLE & NOTIFICATIONS
  app.get('/api/verification/me', async (req: Request, res: Response) => {
    const authUser = await requireFirebaseAuth(req, res);
    if (!authUser) return;
    try {
      res.json(buildMyStatusPayload(authUser.uid, authUser.email));
    } catch {
      res.status(500).json({error: 'Could not load verification status.'});
    }
  });

  // 3. SUBMIT VERIFICATION APPLICATION (Full Name, Category, NID/Passport Photo, Live Selfie with NID, Reason)
  app.post('/api/verification/apply', async (req: Request, res: Response) => {
    const authUser = await requireFirebaseAuth(req, res);
    if (!authUser) return;

    const {
      fullName,
      category,
      idDocDataUrl,
      selfieDataUrl,
      reason,
      numericId,
      applicantAvatar,
    } = req.body as {
      fullName?: string;
      category?: string;
      idDocDataUrl?: string;
      selfieDataUrl?: string;
      reason?: string;
      numericId?: number;
      applicantAvatar?: string;
    };

    const cleanName = String(fullName || '').trim().slice(0, 120);
    const cleanCategory = String(category || '').trim();
    const cleanReason = String(reason || '').trim().slice(0, 1200);
    const safeNumericId = Number.isFinite(Number(numericId)) ? Math.floor(Number(numericId)) : 0;
    const safeAvatar = String(applicantAvatar || '').trim().slice(0, 500);

    if (cleanName.length < 2) {
      res.status(400).json({error: 'Please enter your full legal name as shown on your NID or Passport.'});
      return;
    }
    if (!ALLOWED_CATEGORIES.has(cleanCategory)) {
      res.status(400).json({error: 'Choose a valid category: Public Figure, Creator, or Business.'});
      return;
    }
    if (cleanReason.length < 15) {
      res.status(400).json({error: 'Please provide a clear reason for verification (at least 15 characters).'});
      return;
    }
    if (!idDocDataUrl || !selfieDataUrl) {
      res.status(400).json({error: 'Both your NID/Passport photo and Live Selfie with NID are required.'});
      return;
    }

    // Prevent duplicate verification if already verified
    const alreadyVerified = db
      .prepare('SELECT firebase_uid FROM verified_accounts WHERE firebase_uid = ?')
      .get(authUser.uid);
    if (alreadyVerified) {
      res.status(400).json({error: 'Your account is already verified.'});
      return;
    }

    // Prevent duplicate pending application
    const pendingReq = db
      .prepare(
        `SELECT id FROM verification_requests
         WHERE firebase_uid = ? AND status = 'pending'
         LIMIT 1`,
      )
      .get(authUser.uid);
    if (pendingReq) {
      res.status(409).json({
        error: 'You already have a verification request under review. Please wait for an admin decision.',
      });
      return;
    }

    // Enforce 30-day reapply cooldown after rejection
    const latestRejected = db
      .prepare(
        `SELECT reapply_after, rejection_reason FROM verification_requests
         WHERE firebase_uid = ? AND status = 'rejected'
         ORDER BY id DESC
         LIMIT 1`,
      )
      .get(authUser.uid) as {reapply_after?: string | null; rejection_reason?: string} | undefined;

    if (latestRejected?.reapply_after) {
      const targetMs = new Date(latestRejected.reapply_after).getTime();
      const diffMs = targetMs - Date.now();
      if (Number.isFinite(diffMs) && diffMs > 0) {
        const daysLeft = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
        res.status(429).json({
          error: `You can apply again in ${daysLeft} day${daysLeft === 1 ? '' : 's'} (after ${new Date(targetMs).toLocaleDateString()}).`,
          reapplyAfter: latestRejected.reapply_after,
          cooldownDaysLeft: daysLeft,
        });
        return;
      }
    }

    let idDocFile = '';
    let selfieDocFile = '';
    try {
      idDocFile = savePrivateDocImage('nid', idDocDataUrl, 'NID / Passport photo');
      selfieDocFile = savePrivateDocImage('selfie', selfieDataUrl, 'Live Selfie with NID');
    } catch (err) {
      removePrivateDocFile(idDocFile);
      removePrivateDocFile(selfieDocFile);
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid document image upload.',
      });
      return;
    }

    try {
      const nowIso = new Date().toISOString();
      db.prepare(
        `INSERT INTO verification_requests (
           firebase_uid, numeric_id, applicant_email, applicant_avatar,
           full_name, category, id_doc_file, selfie_doc_file,
           reason, status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      ).run(
        authUser.uid,
        safeNumericId,
        authUser.email || authUser.phone || '',
        safeAvatar,
        cleanName,
        cleanCategory,
        idDocFile,
        selfieDocFile,
        cleanReason,
        nowIso,
        nowIso,
      );

      res.status(201).json({
        ok: true,
        message: 'Verification request submitted! An admin will review your documents shortly.',
        status: buildMyStatusPayload(authUser.uid, authUser.email),
      });
    } catch {
      removePrivateDocFile(idDocFile);
      removePrivateDocFile(selfieDocFile);
      res.status(500).json({error: 'Failed to save verification request.'});
    }
  });

  // 4. OWNER / ADMIN SELF-VERIFICATION ("Verify My ID" button in Settings)
  app.post('/api/verification/owner-verify-self', async (req: Request, res: Response) => {
    const authUser = await requireFirebaseAuth(req, res);
    if (!authUser) return;

    const {fullName, category, numericId} = req.body as {
      fullName?: string;
      category?: string;
      numericId?: number;
    };

    let allowed = isUserAdmin(authUser.uid, authUser.email);
    if (!allowed && !hasAnyAdminClaimed()) {
      // One-time atomic bootstrap: claim Owner/Admin slot on first run if no owner has been registered yet
      db.prepare(
        `INSERT OR IGNORE INTO verification_admins (firebase_uid, email, role, created_at)
         VALUES (?, ?, 'owner', ?)`,
      ).run(authUser.uid, authUser.email || authUser.phone || '', new Date().toISOString());
      allowed = isUserAdmin(authUser.uid, authUser.email);
    }

    if (!allowed) {
      res.status(403).json({
        error: 'Only the App Owner / Admin can use direct self-verification. Please submit a verification request instead.',
      });
      return;
    }

    const cleanName = String(fullName || '').trim().slice(0, 120) || 'Verified Owner';
    const cleanCategory =
      ALLOWED_CATEGORIES.has(String(category || '').trim())
        ? String(category).trim()
        : 'Owner / Admin';
    const safeNumericId = Number.isFinite(Number(numericId)) ? Math.floor(Number(numericId)) : 0;
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO verified_accounts (
         firebase_uid, numeric_id, full_name, category,
         verified_by_uid, verified_by_email, is_owner_verified, verified_at
       ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT(firebase_uid) DO UPDATE SET
         numeric_id = CASE WHEN excluded.numeric_id > 0 THEN excluded.numeric_id ELSE verified_accounts.numeric_id END,
         full_name = excluded.full_name,
         category = excluded.category,
         verified_by_uid = excluded.verified_by_uid,
         verified_by_email = excluded.verified_by_email,
         is_owner_verified = 1,
         verified_at = excluded.verified_at`,
    ).run(
      authUser.uid,
      safeNumericId,
      cleanName,
      cleanCategory,
      authUser.uid,
      authUser.email || authUser.phone || 'owner',
      nowIso,
    );

    // Mark any pending request for self as approved
    db.prepare(
      `UPDATE verification_requests
       SET status = 'approved', reviewed_by_uid = ?, reviewed_by_email = ?, reviewed_at = ?, updated_at = ?
       WHERE firebase_uid = ? AND status = 'pending'`,
    ).run(authUser.uid, authUser.email || 'owner', nowIso, nowIso, authUser.uid);

    addNotification(
      authUser.uid,
      'verification_approved',
      'Blue Verified Badge Activated',
      'Your Owner/Admin ID is now verified. The Facebook-style blue tick is live across your profile, posts, comments, search, and chats.',
    );

    res.json({
      ok: true,
      message: 'Your ID is now verified as Owner/Admin! Your blue badge is live everywhere.',
      status: buildMyStatusPayload(authUser.uid, authUser.email),
    });
  });

  // 5. MARK VERIFICATION NOTIFICATIONS READ
  app.post('/api/verification/notifications/read-all', async (req: Request, res: Response) => {
    const authUser = await requireFirebaseAuth(req, res);
    if (!authUser) return;
    db.prepare('UPDATE verification_notifications SET read = 1 WHERE firebase_uid = ?').run(
      authUser.uid,
    );
    res.json({ok: true, status: buildMyStatusPayload(authUser.uid, authUser.email)});
  });

  // 6. PRIVATE AUTHENTICATED DOCUMENT VIEWER (NID/Passport & Selfie strictly restricted to Applicant or Owner/Admin)
  app.get('/api/verification/documents/:filename', async (req: Request, res: Response) => {
    const authUser = await requireFirebaseAuth(req, res);
    if (!authUser) return;

    const rawFilename = String(req.params.filename || '').trim();
    if (!/^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(rawFilename)) {
      res.status(400).json({error: 'Invalid document filename.'});
      return;
    }

    const reqRow = db
      .prepare(
        `SELECT firebase_uid FROM verification_requests
         WHERE id_doc_file = ? OR selfie_doc_file = ?
         LIMIT 1`,
      )
      .get(rawFilename, rawFilename) as {firebase_uid: string} | undefined;

    if (!reqRow) {
      res.status(404).json({error: 'Document not found.'});
      return;
    }

    const isAdmin = isUserAdmin(authUser.uid, authUser.email);
    if (!isAdmin && reqRow.firebase_uid !== authUser.uid) {
      res.status(403).json({error: 'You do not have permission to view this verification document.'});
      return;
    }

    const resolvedPath = path.resolve(docsDir, rawFilename);
    if (!resolvedPath.startsWith(docsDir + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({error: 'Document file missing.'});
      return;
    }

    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(resolvedPath);
  });

  // 7. ADMIN PANEL: LIST ALL VERIFICATION REQUESTS + STATS + VERIFIED USERS
  app.get('/api/verification/admin/requests', async (req: Request, res: Response) => {
    const authUser = await requireFirebaseAuth(req, res);
    if (!authUser) return;
    if (!isUserAdmin(authUser.uid, authUser.email)) {
      res.status(403).json({error: 'Admin access required.'});
      return;
    }

    const statusFilter = String(req.query.status || 'all').toLowerCase();
    let rows: Array<Record<string, unknown>> = [];
    if (statusFilter === 'pending' || statusFilter === 'approved' || statusFilter === 'rejected') {
      rows = db
        .prepare(
          `SELECT * FROM verification_requests
           WHERE status = ?
           ORDER BY id DESC
           LIMIT 200`,
        )
        .all(statusFilter) as Array<Record<string, unknown>>;
    } else {
      rows = db
        .prepare(
          `SELECT * FROM verification_requests
           ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, id DESC
           LIMIT 200`,
        )
        .all() as Array<Record<string, unknown>>;
    }

    const countsRows = db
      .prepare('SELECT status, COUNT(*) as c FROM verification_requests GROUP BY status')
      .all() as Array<{status: string; c: number}>;

    const counts = {pending: 0, approved: 0, rejected: 0};
    for (const row of countsRows) {
      if (row.status === 'pending') counts.pending = Number(row.c);
      else if (row.status === 'approved') counts.approved = Number(row.c);
      else if (row.status === 'rejected') counts.rejected = Number(row.c);
    }

    const verifiedRows = db
      .prepare('SELECT * FROM verified_accounts ORDER BY verified_at DESC LIMIT 200')
      .all() as Array<Record<string, unknown>>;

    res.json({
      requests: rows.map(formatRequestRow),
      counts: {
        ...counts,
        totalVerified: verifiedRows.length,
      },
      verifiedAccounts: verifiedRows.map((v) => ({
        uid: String(v.firebase_uid),
        numericId: Number(v.numeric_id || 0),
        fullName: String(v.full_name || ''),
        category: String(v.category || 'Public Figure'),
        isOwnerVerified: Boolean(v.is_owner_verified),
        verifiedByEmail: String(v.verified_by_email || ''),
        verifiedAt: String(v.verified_at || ''),
      })),
    });
  });

  // 8. ADMIN PANEL: APPROVE OR REJECT A VERIFICATION REQUEST
  app.post('/api/verification/admin/requests/:id/review', async (req: Request, res: Response) => {
    const authUser = await requireFirebaseAuth(req, res);
    if (!authUser) return;
    if (!isUserAdmin(authUser.uid, authUser.email)) {
      res.status(403).json({error: 'Admin access required.'});
      return;
    }

    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      res.status(400).json({error: 'Invalid verification request ID.'});
      return;
    }

    const {action, rejectionReason} = req.body as {
      action?: 'approve' | 'reject';
      rejectionReason?: string;
    };

    if (action !== 'approve' && action !== 'reject') {
      res.status(400).json({error: 'Action must be "approve" or "reject".'});
      return;
    }

    const row = db
      .prepare('SELECT * FROM verification_requests WHERE id = ?')
      .get(requestId) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({error: 'Verification request not found.'});
      return;
    }

    const targetUid = String(row.firebase_uid);
    const targetNumericId = Number(row.numeric_id || 0);
    const targetFullName = String(row.full_name || '');
    const targetCategory = String(row.category || 'Public Figure');
    const nowIso = new Date().toISOString();
    const reviewerEmail = authUser.email || authUser.phone || 'admin';

    if (action === 'approve') {
      db.prepare(
        `UPDATE verification_requests
         SET status = 'approved',
             rejection_reason = '',
             reviewed_by_uid = ?,
             reviewed_by_email = ?,
             reviewed_at = ?,
             reapply_after = NULL,
             updated_at = ?
         WHERE id = ?`,
      ).run(authUser.uid, reviewerEmail, nowIso, nowIso, requestId);

      db.prepare(
        `INSERT INTO verified_accounts (
           firebase_uid, numeric_id, full_name, category,
           verified_by_uid, verified_by_email, is_owner_verified, verified_at
         ) VALUES (?, ?, ?, ?, ?, ?, 0, ?)
         ON CONFLICT(firebase_uid) DO UPDATE SET
           numeric_id = CASE WHEN excluded.numeric_id > 0 THEN excluded.numeric_id ELSE verified_accounts.numeric_id END,
           full_name = excluded.full_name,
           category = excluded.category,
           verified_by_uid = excluded.verified_by_uid,
           verified_by_email = excluded.verified_by_email,
           verified_at = excluded.verified_at`,
      ).run(
        targetUid,
        targetNumericId,
        targetFullName,
        targetCategory,
        authUser.uid,
        reviewerEmail,
        nowIso,
      );

      addNotification(
        targetUid,
        'verification_approved',
        'Congratulations! Your Account is Verified',
        `Your verification request for "${targetFullName}" (${targetCategory}) has been approved. Your blue verified badge is now displayed across your profile, posts, comments, search, and chats.`,
      );

      res.json({
        ok: true,
        message: `Approved ${targetFullName}. Blue verified badge is now live everywhere.`,
      });
      return;
    }

    // Reject with mandatory reason + 30-day reapply cooldown
    const cleanReason = String(rejectionReason || '').trim().slice(0, 600);
    if (cleanReason.length < 5) {
      res.status(400).json({error: 'Please enter a rejection reason (at least 5 characters) to notify the applicant.'});
      return;
    }

    const reapplyAfterIso = new Date(Date.now() + THIRTY_DAYS_MS).toISOString();

    db.prepare(
      `UPDATE verification_requests
       SET status = 'rejected',
           rejection_reason = ?,
           reviewed_by_uid = ?,
           reviewed_by_email = ?,
           reviewed_at = ?,
           reapply_after = ?,
           updated_at = ?
       WHERE id = ?`,
    ).run(cleanReason, authUser.uid, reviewerEmail, nowIso, reapplyAfterIso, nowIso, requestId);

    addNotification(
      targetUid,
      'verification_rejected',
      'Verification Request Not Approved',
      `Your verification request was declined. Reason: ${cleanReason}. You can apply again after 30 days (${new Date(reapplyAfterIso).toLocaleDateString()}).`,
      cleanReason,
    );

    res.json({
      ok: true,
      message: `Rejected request for ${targetFullName}. Applicant notified with reason and 30-day cooldown set.`,
    });
  });

  // 9. ADMIN PANEL: REVOKE VERIFIED BADGE
  app.delete('/api/verification/admin/badges/:uid', async (req: Request, res: Response) => {
    const authUser = await requireFirebaseAuth(req, res);
    if (!authUser) return;
    if (!isUserAdmin(authUser.uid, authUser.email)) {
      res.status(403).json({error: 'Admin access required.'});
      return;
    }

    const targetUid = String(req.params.uid || '').trim();
    if (!targetUid) {
      res.status(400).json({error: 'Target user ID required.'});
      return;
    }

    const existing = db
      .prepare('SELECT full_name FROM verified_accounts WHERE firebase_uid = ?')
      .get(targetUid) as {full_name?: string} | undefined;

    if (!existing) {
      res.status(404).json({error: 'Verified badge not found.'});
      return;
    }

    db.prepare('DELETE FROM verified_accounts WHERE firebase_uid = ?').run(targetUid);
    addNotification(
      targetUid,
      'verification_revoked',
      'Verified Badge Removed',
      'An administrator removed the verified badge from your account.',
    );

    res.json({ok: true, message: `Removed verified badge from ${existing.full_name || targetUid}.`});
  });

  return {
    deleteUserVerificationData(uid: string) {
      if (!uid) return;
      const docs = db
        .prepare('SELECT id_doc_file, selfie_doc_file FROM verification_requests WHERE firebase_uid = ?')
        .all(uid) as Array<{id_doc_file?: string; selfie_doc_file?: string}>;
      for (const d of docs) {
        removePrivateDocFile(d.id_doc_file);
        removePrivateDocFile(d.selfie_doc_file);
      }
      db.prepare('DELETE FROM verified_accounts WHERE firebase_uid = ?').run(uid);
      db.prepare('DELETE FROM verification_requests WHERE firebase_uid = ?').run(uid);
      db.prepare('DELETE FROM verification_notifications WHERE firebase_uid = ?').run(uid);
      db.prepare('DELETE FROM verification_admins WHERE firebase_uid = ?').run(uid);
    },
  };
}
