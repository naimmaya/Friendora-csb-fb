import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type {Express, Request, Response} from 'express';

export interface VerifiedFirebaseIdentity {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  phoneNumber: string | null;
  displayName: string;
  photoUrl: string;
}

export interface SecurityCenterDeps {
  db: Database.Database;
  app: Express;
  verifyFirebaseIdToken: (idToken: string) => Promise<VerifiedFirebaseIdentity | null>;
  hashPassword: (password: string) => string;
  verifyPassword: (password: string, storedHash: string) => boolean;
  createSession: (userId: number, req?: Request) => string;
}

export interface SecurityProfileRow {
  user_uid: string;
  email: string;
  phone: string;
  two_fa_enabled: number;
  two_fa_primary: string;
  totp_enabled: number;
  totp_secret: string;
  totp_pending_secret: string;
  sms_2fa_enabled: number;
  sms_2fa_phone: string;
  email_2fa_enabled: number;
  email_2fa_address: string;
  alert_new_device: number;
  alert_new_location: number;
  alert_new_ip: number;
  alert_inapp: number;
  alert_email: number;
  alert_push: number;
  force_strong_password: number;
  password_changed_at: string;
  auto_lock_failed_attempts: number;
  failed_password_attempts: number;
  account_locked_until: string;
  block_unknown_location: number;
  app_lock_enabled: number;
  app_lock_on_open: number;
  app_lock_pin_hash: string;
  app_lock_biometric_enabled: number;
  app_lock_timeout_min: number;
  block_profile_screenshot: number;
  block_photo_download: number;
  created_at: string;
  updated_at: string;
}

export interface ClientMeta {
  ip: string;
  ipPrefix: string;
  deviceName: string;
  deviceModel: string;
  browser: string;
  os: string;
  location: string;
  deviceKey: string;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function generateBase32Secret(byteLen = 20): string {
  const bytes = crypto.randomBytes(byteLen);
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function generateTotpAtCounter(secret: string, counter: number): string {
  const key = decodeBase32(secret);
  const buf = Buffer.alloc(8);
  let tmp = Math.floor(counter);
  for (let i = 7; i >= 0; i--) {
    buf[i] = tmp & 0xff;
    tmp = Math.floor(tmp / 256);
  }
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) %
    1000000;
  return String(code).padStart(6, '0');
}

export function verifyTotpCode(secret: string, inputCode: string): boolean {
  const clean = String(inputCode || '').replace(/\s+/g, '');
  if (!secret || !/^\d{6}$/.test(clean)) return false;
  const step = Math.floor(Date.now() / 1000 / 30);
  const inputBuf = Buffer.from(clean, 'utf8');
  for (const delta of [-1, 0, 1]) {
    const expected = generateTotpAtCounter(secret, step + delta);
    const expBuf = Buffer.from(expected, 'utf8');
    if (expBuf.length === inputBuf.length && crypto.timingSafeEqual(expBuf, inputBuf)) {
      return true;
    }
  }
  return false;
}

function hashSaltedValue(raw: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(raw, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifySaltedValue(raw: string, stored: string): boolean {
  const parts = String(stored || '').split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(raw, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

function generateRecoveryCodeList(count = 10): string[] {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    let partA = '';
    let partB = '';
    for (let j = 0; j < 4; j++) {
      partA += alphabet[crypto.randomInt(0, alphabet.length)];
      partB += alphabet[crypto.randomInt(0, alphabet.length)];
    }
    codes.push(`${partA}-${partB}`);
  }
  return codes;
}

function maskEmail(email: string): string {
  const clean = email.trim();
  const at = clean.indexOf('@');
  if (at <= 1) return clean;
  return `${clean.slice(0, 2)}***${clean.slice(at)}`;
}

function maskPhone(phone: string): string {
  const clean = phone.trim();
  if (clean.length <= 5) return clean;
  return `${clean.slice(0, 4)}****${clean.slice(-3)}`;
}

export function evaluatePasswordStrength(password: string): {
  score: number;
  label: 'Very Weak' | 'Weak' | 'Fair' | 'Strong' | 'Bank-Grade';
  isStrong: boolean;
  missing: string[];
} {
  const missing: string[] = [];
  let score = 0;
  if (password.length >= 10) score += 25;
  else missing.push('At least 10 characters');

  if (/[A-Z]/.test(password)) score += 20;
  else missing.push('At least 1 uppercase letter (A-Z)');

  if (/[a-z]/.test(password)) score += 15;
  else missing.push('At least 1 lowercase letter (a-z)');

  if (/\d/.test(password)) score += 20;
  else missing.push('At least 1 number (0-9)');

  if (/[^A-Za-z0-9]/.test(password)) score += 20;
  else missing.push('At least 1 special character (!@#$%^&*)');

  if (password.length >= 14 && missing.length === 0) score = 100;
  if (/^(123456|password|qwerty|111111|000000|abcdef)/i.test(password)) {
    score = Math.min(score, 25);
    missing.push('Avoid common dictionary passwords');
  }

  const label =
    score >= 90
      ? 'Bank-Grade'
      : score >= 75
        ? 'Strong'
        : score >= 50
          ? 'Fair'
          : score >= 30
            ? 'Weak'
            : 'Very Weak';

  return {
    score,
    label,
    isStrong: missing.length === 0 && score >= 80,
    missing,
  };
}

export function extractClientMeta(
  req: Request,
  clientHints?: {
    timezone?: string;
    locationLabel?: string;
    deviceModel?: string;
    deviceKey?: string;
  },
): ClientMeta {
  const rawFwd = String(
    req.headers['cf-connecting-ip'] ||
      req.headers['x-forwarded-for'] ||
      req.socket?.remoteAddress ||
      '127.0.0.1',
  );
  const ip = rawFwd.split(',')[0].trim().replace(/^::ffff:/, '') || '127.0.0.1';
  const ipPrefix = ip.includes('.')
    ? ip.split('.').slice(0, 3).join('.')
    : ip.split(':').slice(0, 4).join(':');

  const ua = String(req.headers['user-agent'] || '');
  let os = 'Desktop OS';
  let deviceModel = 'Desktop Workstation';

  if (/iPhone/i.test(ua)) {
    os = 'iOS';
    deviceModel = 'Apple iPhone';
  } else if (/iPad/i.test(ua)) {
    os = 'iPadOS';
    deviceModel = 'Apple iPad';
  } else if (/Android/i.test(ua)) {
    os = 'Android';
    const androidModelMatch = ua.match(/Android[^;]*;\s*([^)]+)\)/i);
    const extracted = androidModelMatch?.[1]
      ?.replace(/\s*Build\/.*$/i, '')
      .replace(/^wv;?\s*/i, '')
      .trim();
    deviceModel = extracted && extracted.length >= 2 ? extracted.slice(0, 48) : 'Android Phone';
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    os = 'macOS';
    deviceModel = 'Apple Mac';
  } else if (/Windows NT 10|Windows NT 11/i.test(ua)) {
    os = 'Windows 10/11';
    deviceModel = 'Windows PC';
  } else if (/Windows/i.test(ua)) {
    os = 'Windows';
    deviceModel = 'Windows PC';
  } else if (/CrOS/i.test(ua)) {
    os = 'ChromeOS';
    deviceModel = 'Chromebook';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
    deviceModel = 'Linux Desktop';
  }

  if (clientHints?.deviceModel && clientHints.deviceModel.trim().length >= 2) {
    deviceModel = clientHints.deviceModel.trim().slice(0, 60);
  }

  let browser = 'Web Browser';
  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/OPR\//i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Google Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Mozilla Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  const deviceName = `${browser} on ${os}`.slice(0, 80);

  // Resolve location from edge headers or client timezone/location hint
  const geoCity = String(
    req.headers['x-appengine-city'] ||
      req.headers['x-vercel-ip-city'] ||
      req.headers['cf-ipcity'] ||
      '',
  ).trim();
  const geoCountry = String(
    req.headers['x-appengine-country'] ||
      req.headers['x-vercel-ip-country'] ||
      req.headers['cf-ipcountry'] ||
      '',
  ).trim();

  let location = '';
  if (clientHints?.locationLabel && clientHints.locationLabel.trim().length >= 2) {
    location = clientHints.locationLabel.trim().slice(0, 90);
  } else if (geoCity && geoCountry) {
    location = `${decodeURIComponent(geoCity)}, ${geoCountry}`.slice(0, 90);
  } else if (geoCountry && geoCountry !== 'ZZ') {
    location = geoCountry.slice(0, 90);
  } else if (clientHints?.timezone) {
    const tz = clientHints.timezone.trim();
    const parts = tz.split('/');
    if (parts.length >= 2) {
      location = `${parts[parts.length - 1].replace(/_/g, ' ')}, ${parts[0]}`.slice(0, 90);
    } else if (tz) {
      location = tz.slice(0, 90);
    }
  }
  if (!location) {
    location = ip === '127.0.0.1' || ip === '::1' ? 'Local Network' : `IP Region (${ipPrefix}.*)`;
  }

  const deviceKey =
    clientHints?.deviceKey && /^[a-zA-Z0-9_-]{8,80}$/.test(clientHints.deviceKey)
      ? clientHints.deviceKey
      : crypto.createHash('sha256').update(`${deviceName}|${deviceModel}`).digest('hex').slice(0, 24);

  return {
    ip,
    ipPrefix,
    deviceName,
    deviceModel,
    browser,
    os,
    location,
    deviceKey,
  };
}

export function initSecurityCenter(deps: SecurityCenterDeps) {
  const {db, app, verifyFirebaseIdToken, hashPassword, verifyPassword, createSession} = deps;

  // Create bank-level security tables in SQLite
  db.exec(`
    CREATE TABLE IF NOT EXISTS sec_profiles (
      user_uid TEXT PRIMARY KEY,
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      two_fa_enabled INTEGER NOT NULL DEFAULT 0,
      two_fa_primary TEXT NOT NULL DEFAULT 'authenticator',
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      totp_secret TEXT NOT NULL DEFAULT '',
      totp_pending_secret TEXT NOT NULL DEFAULT '',
      sms_2fa_enabled INTEGER NOT NULL DEFAULT 0,
      sms_2fa_phone TEXT NOT NULL DEFAULT '',
      email_2fa_enabled INTEGER NOT NULL DEFAULT 0,
      email_2fa_address TEXT NOT NULL DEFAULT '',
      alert_new_device INTEGER NOT NULL DEFAULT 1,
      alert_new_location INTEGER NOT NULL DEFAULT 1,
      alert_new_ip INTEGER NOT NULL DEFAULT 1,
      alert_inapp INTEGER NOT NULL DEFAULT 1,
      alert_email INTEGER NOT NULL DEFAULT 1,
      alert_push INTEGER NOT NULL DEFAULT 1,
      force_strong_password INTEGER NOT NULL DEFAULT 1,
      password_changed_at TEXT NOT NULL DEFAULT '',
      auto_lock_failed_attempts INTEGER NOT NULL DEFAULT 1,
      failed_password_attempts INTEGER NOT NULL DEFAULT 0,
      account_locked_until TEXT NOT NULL DEFAULT '',
      block_unknown_location INTEGER NOT NULL DEFAULT 0,
      app_lock_enabled INTEGER NOT NULL DEFAULT 0,
      app_lock_on_open INTEGER NOT NULL DEFAULT 1,
      app_lock_pin_hash TEXT NOT NULL DEFAULT '',
      app_lock_biometric_enabled INTEGER NOT NULL DEFAULT 0,
      app_lock_timeout_min INTEGER NOT NULL DEFAULT 5,
      block_profile_screenshot INTEGER NOT NULL DEFAULT 0,
      block_photo_download INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sec_recovery_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_uid TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      code_hint TEXT NOT NULL DEFAULT '',
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sec_recovery_uid ON sec_recovery_codes(user_uid);

    CREATE TABLE IF NOT EXISTS sec_sessions (
      session_id TEXT PRIMARY KEY,
      user_uid TEXT NOT NULL,
      device_key TEXT NOT NULL DEFAULT '',
      device_name TEXT NOT NULL,
      device_model TEXT NOT NULL,
      browser TEXT NOT NULL,
      os TEXT NOT NULL,
      ip_address TEXT NOT NULL,
      location TEXT NOT NULL,
      last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sec_sessions_uid ON sec_sessions(user_uid);

    CREATE TABLE IF NOT EXISTS sec_trusted_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_uid TEXT NOT NULL,
      device_key TEXT NOT NULL,
      device_name TEXT NOT NULL,
      device_model TEXT NOT NULL,
      os TEXT NOT NULL DEFAULT '',
      browser TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      trusted_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (user_uid, device_key)
    );
    CREATE INDEX IF NOT EXISTS idx_sec_tdev_uid ON sec_trusted_devices(user_uid);

    CREATE TABLE IF NOT EXISTS sec_trusted_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_uid TEXT NOT NULL,
      label TEXT NOT NULL,
      location_name TEXT NOT NULL,
      ip_prefix TEXT NOT NULL DEFAULT '',
      latitude REAL,
      longitude REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sec_tloc_uid ON sec_trusted_locations(user_uid);

    CREATE TABLE IF NOT EXISTS sec_biometrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_uid TEXT NOT NULL,
      credential_id TEXT NOT NULL,
      label TEXT NOT NULL,
      device_type TEXT NOT NULL DEFAULT 'fingerprint',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_used_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (user_uid, credential_id)
    );
    CREATE INDEX IF NOT EXISTS idx_sec_bio_uid ON sec_biometrics(user_uid);

    CREATE TABLE IF NOT EXISTS sec_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_uid TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'warning',
      category TEXT NOT NULL DEFAULT 'login',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      device_name TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      read INTEGER NOT NULL DEFAULT 0,
      resolved INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sec_alerts_uid ON sec_alerts(user_uid);

    CREATE TABLE IF NOT EXISTS sec_history_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_uid TEXT NOT NULL,
      event_type TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'login',
      severity TEXT NOT NULL DEFAULT 'safe',
      title TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      device_name TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sec_hist_uid ON sec_history_logs(user_uid);

    CREATE TABLE IF NOT EXISTS sec_2fa_challenges (
      id TEXT PRIMARY KEY,
      user_uid TEXT NOT NULL,
      purpose TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'authenticator',
      code_hash TEXT NOT NULL DEFAULT '',
      destination TEXT NOT NULL DEFAULT '',
      firebase_email TEXT NOT NULL DEFAULT '',
      firebase_secret TEXT NOT NULL DEFAULT '',
      sql_user_id INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  function getOrCreateSecProfile(
    userUid: string,
    email?: string | null,
    phone?: string | null,
  ): SecurityProfileRow {
    const cleanEmail = email && !email.endsWith('@verve-auth.app') ? email.trim().toLowerCase() : '';
    const cleanPhone = phone ? phone.trim() : '';
    let row = db
      .prepare('SELECT * FROM sec_profiles WHERE user_uid = ?')
      .get(userUid) as SecurityProfileRow | undefined;

    if (!row) {
      const nowIso = new Date().toISOString();
      db.prepare(
        `INSERT INTO sec_profiles (
          user_uid, email, phone, password_changed_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(userUid, cleanEmail, cleanPhone, nowIso, nowIso, nowIso);
      row = db
        .prepare('SELECT * FROM sec_profiles WHERE user_uid = ?')
        .get(userUid) as SecurityProfileRow;
    } else if (
      (cleanEmail && row.email !== cleanEmail) ||
      (cleanPhone && row.phone !== cleanPhone)
    ) {
      db.prepare(
        `UPDATE sec_profiles
         SET email = COALESCE(NULLIF(?, ''), email),
             phone = COALESCE(NULLIF(?, ''), phone),
             updated_at = ?
         WHERE user_uid = ?`,
      ).run(cleanEmail, cleanPhone, new Date().toISOString(), userUid);
      row = db
        .prepare('SELECT * FROM sec_profiles WHERE user_uid = ?')
        .get(userUid) as SecurityProfileRow;
    }
    return row;
  }

  function addHistoryLog(params: {
    userUid: string;
    eventType: string;
    category: 'login' | 'alert' | '2fa' | 'password' | 'device' | 'privacy';
    severity: 'safe' | 'warning' | 'critical';
    title: string;
    details: string;
    meta?: Partial<ClientMeta>;
  }) {
    db.prepare(
      `INSERT INTO sec_history_logs (
        user_uid, event_type, category, severity, title, details, device_name, ip_address, location, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      params.userUid,
      params.eventType,
      params.category,
      params.severity,
      params.title.slice(0, 140),
      params.details.slice(0, 400),
      (params.meta?.deviceName || '').slice(0, 100),
      (params.meta?.ip || '').slice(0, 64),
      (params.meta?.location || '').slice(0, 100),
      new Date().toISOString(),
    );
  }

  function addSecurityAlert(params: {
    userUid: string;
    severity: 'info' | 'warning' | 'critical';
    category: string;
    title: string;
    message: string;
    meta?: Partial<ClientMeta>;
  }): number {
    const res = db
      .prepare(
        `INSERT INTO sec_alerts (
          user_uid, severity, category, title, message, device_name, ip_address, location, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        params.userUid,
        params.severity,
        params.category,
        params.title.slice(0, 140),
        params.message.slice(0, 420),
        (params.meta?.deviceName || '').slice(0, 100),
        (params.meta?.ip || '').slice(0, 64),
        (params.meta?.location || '').slice(0, 100),
        new Date().toISOString(),
      );
    return Number(res.lastInsertRowid);
  }

  function computeSecurityOverview(userUid: string, currentSessionId?: string, meta?: ClientMeta) {
    const profile = getOrCreateSecProfile(userUid);

    const recoveryStats = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN used_at IS NULL THEN 1 ELSE 0 END) AS remaining
         FROM sec_recovery_codes
         WHERE user_uid = ?`,
      )
      .get(userUid) as {total: number; remaining: number | null};
    const totalRecovery = Number(recoveryStats?.total || 0);
    const remainingRecovery = Number(recoveryStats?.remaining || 0);

    const sessions = db
      .prepare(
        `SELECT session_id, device_key, device_name, device_model, browser, os, ip_address, location, last_active_at, created_at
         FROM sec_sessions
         WHERE user_uid = ? AND revoked_at IS NULL
         ORDER BY last_active_at DESC
         LIMIT 30`,
      )
      .all(userUid) as Array<{
      session_id: string;
      device_key: string;
      device_name: string;
      device_model: string;
      browser: string;
      os: string;
      ip_address: string;
      location: string;
      last_active_at: string;
      created_at: string;
    }>;

    const trustedDevices = db
      .prepare(
        `SELECT id, device_key, device_name, device_model, os, browser, ip_address, location, trusted_at
         FROM sec_trusted_devices
         WHERE user_uid = ?
         ORDER BY trusted_at DESC`,
      )
      .all(userUid) as Array<{
      id: number;
      device_key: string;
      device_name: string;
      device_model: string;
      os: string;
      browser: string;
      ip_address: string;
      location: string;
      trusted_at: string;
    }>;

    const trustedLocations = db
      .prepare(
        `SELECT id, label, location_name, ip_prefix, latitude, longitude, created_at
         FROM sec_trusted_locations
         WHERE user_uid = ?
         ORDER BY created_at DESC`,
      )
      .all(userUid) as Array<{
      id: number;
      label: string;
      location_name: string;
      ip_prefix: string;
      latitude: number | null;
      longitude: number | null;
      created_at: string;
    }>;

    const biometrics = db
      .prepare(
        `SELECT id, credential_id, label, device_type, created_at, last_used_at
         FROM sec_biometrics
         WHERE user_uid = ?
         ORDER BY created_at DESC`,
      )
      .all(userUid) as Array<{
      id: number;
      credential_id: string;
      label: string;
      device_type: string;
      created_at: string;
      last_used_at: string;
    }>;

    const alerts = db
      .prepare(
        `SELECT id, severity, category, title, message, device_name, ip_address, location, read, resolved, created_at
         FROM sec_alerts
         WHERE user_uid = ?
         ORDER BY id DESC
         LIMIT 40`,
      )
      .all(userUid) as Array<{
      id: number;
      severity: 'info' | 'warning' | 'critical';
      category: string;
      title: string;
      message: string;
      device_name: string;
      ip_address: string;
      location: string;
      read: number;
      resolved: number;
      created_at: string;
    }>;

    const history = db
      .prepare(
        `SELECT id, event_type, category, severity, title, details, device_name, ip_address, location, created_at
         FROM sec_history_logs
         WHERE user_uid = ?
         ORDER BY id DESC
         LIMIT 80`,
      )
      .all(userUid) as Array<{
      id: number;
      event_type: string;
      category: string;
      severity: 'safe' | 'warning' | 'critical';
      title: string;
      details: string;
      device_name: string;
      ip_address: string;
      location: string;
      created_at: string;
    }>;

    const trustedKeySet = new Set(trustedDevices.map((d) => d.device_key));

    // Calculate real 0-100% Bank-Level Security Score
    const twoFaActive =
      Boolean(profile.two_fa_enabled) &&
      (Boolean(profile.totp_enabled) ||
        Boolean(profile.sms_2fa_enabled) ||
        Boolean(profile.email_2fa_enabled));
    const hasRecovery = remainingRecovery > 0;
    const alertsActive = Boolean(
      profile.alert_new_device && profile.alert_new_location && profile.alert_new_ip,
    );
    const strongPasswordActive = Boolean(profile.force_strong_password);
    const suspiciousGuardActive = Boolean(
      profile.auto_lock_failed_attempts && profile.block_unknown_location,
    );
    const partialSuspiciousActive = Boolean(
      profile.auto_lock_failed_attempts || profile.block_unknown_location,
    );
    const appLockActive =
      Boolean(profile.app_lock_enabled) &&
      (Boolean(profile.app_lock_pin_hash) ||
        (Boolean(profile.app_lock_biometric_enabled) && biometrics.length > 0));
    const trustedActive = trustedDevices.length > 0 || trustedLocations.length > 0;
    const privacyLockActive = Boolean(
      profile.block_profile_screenshot || profile.block_photo_download,
    );

    const checklist = [
      {
        id: '2fa',
        title: 'Two-Factor Authentication (2FA)',
        description: twoFaActive
          ? 'Protected by multi-factor verification on sign-in'
          : 'Enable Authenticator App, SMS OTP, or Email OTP to stop unauthorized logins',
        points: 25,
        earned: twoFaActive ? 25 : 0,
        completed: twoFaActive,
        tab: 'two-factor',
        actionLabel: 'Set up 2FA',
      },
      {
        id: 'password',
        title: 'Strong Password Policy',
        description: strongPasswordActive
          ? 'Strong password enforcement is active'
          : 'Turn on Force Strong Password to require bank-grade complexity',
        points: 15,
        earned: strongPasswordActive ? 15 : 0,
        completed: strongPasswordActive,
        tab: 'password',
        actionLabel: 'Enforce Strong Password',
      },
      {
        id: 'recovery',
        title: '10 Backup Recovery Codes',
        description: hasRecovery
          ? `${remainingRecovery} of ${totalRecovery} one-time backup codes ready`
          : 'Generate 10 emergency recovery codes in case you lose 2FA access',
        points: 10,
        earned: hasRecovery ? 10 : 0,
        completed: hasRecovery,
        tab: 'recovery',
        actionLabel: 'Generate Codes',
      },
      {
        id: 'alerts',
        title: 'Instant Login Alerts',
        description: alertsActive
          ? 'Real-time alerts active for new devices, locations, and IPs'
          : 'Enable alerts for new device, location, and IP logins',
        points: 10,
        earned: alertsActive ? 10 : 0,
        completed: alertsActive,
        tab: 'alerts',
        actionLabel: 'Enable Alerts',
      },
      {
        id: 'suspicious',
        title: 'Suspicious Activity & Location Blocker',
        description: suspiciousGuardActive
          ? '3-strike auto-lock and unknown location blocking enabled'
          : 'Enable 3-attempt lockout and auto-block unknown locations',
        points: 10,
        earned: suspiciousGuardActive ? 10 : partialSuspiciousActive ? 5 : 0,
        completed: suspiciousGuardActive,
        tab: 'suspicious',
        actionLabel: 'Harden Defense',
      },
      {
        id: 'applock',
        title: 'Biometric & PIN App Lock',
        description: appLockActive
          ? 'App locks automatically with Fingerprint, Face ID, or PIN'
          : 'Add Fingerprint, Face ID, or PIN Lock whenever the app opens',
        points: 10,
        earned: appLockActive ? 10 : 0,
        completed: appLockActive,
        tab: 'app-lock',
        actionLabel: 'Enable App Lock',
      },
      {
        id: 'trusted',
        title: 'Trusted Devices & Home Location',
        description: trustedActive
          ? `${trustedDevices.length} trusted device(s) · ${trustedLocations.length} trusted location(s)`
          : 'Mark your personal phone and home location as Trusted',
        points: 10,
        earned: trustedActive ? 10 : 0,
        completed: trustedActive,
        tab: 'trusted',
        actionLabel: 'Trust This Device',
      },
      {
        id: 'privacy-lock',
        title: 'Profile Privacy Lock',
        description: privacyLockActive
          ? 'Screenshot & profile photo download protection active'
          : 'Block profile screenshots and prevent profile photo downloads',
        points: 10,
        earned: privacyLockActive ? 10 : 0,
        completed: privacyLockActive,
        tab: 'privacy-lock',
        actionLabel: 'Enable Privacy Lock',
      },
    ];

    const score = Math.min(
      100,
      checklist.reduce((sum, item) => sum + item.earned, 0),
    );
    const riskLevel: 'safe' | 'moderate' | 'risk' =
      score >= 80 ? 'safe' : score >= 50 ? 'moderate' : 'risk';

    const lockedUntilMs = profile.account_locked_until
      ? new Date(profile.account_locked_until).getTime()
      : 0;
    const isAccountLocked = Number.isFinite(lockedUntilMs) && lockedUntilMs > Date.now();

    return {
      score,
      riskLevel,
      gradeLabel:
        score >= 90
          ? 'Bank-Grade Vault'
          : score >= 80
            ? 'Strongly Protected'
            : score >= 50
              ? 'Moderate Protection'
              : 'High Risk — Action Needed',
      checklist,
      remainingCount: checklist.filter((c) => !c.completed).length,
      config: {
        twoFaEnabled: twoFaActive,
        twoFaPrimary: (profile.two_fa_primary || 'authenticator') as
          | 'authenticator'
          | 'sms'
          | 'email',
        totpEnabled: Boolean(profile.totp_enabled),
        sms2faEnabled: Boolean(profile.sms_2fa_enabled),
        sms2faPhone: profile.sms_2fa_phone || profile.phone || '',
        email2faEnabled: Boolean(profile.email_2fa_enabled),
        email2faAddress: profile.email_2fa_address || profile.email || '',
        alertNewDevice: Boolean(profile.alert_new_device),
        alertNewLocation: Boolean(profile.alert_new_location),
        alertNewIp: Boolean(profile.alert_new_ip),
        alertInApp: Boolean(profile.alert_inapp),
        alertEmail: Boolean(profile.alert_email),
        alertPush: Boolean(profile.alert_push),
        forceStrongPassword: Boolean(profile.force_strong_password),
        passwordChangedAt: profile.password_changed_at || profile.created_at,
        autoLockFailedAttempts: Boolean(profile.auto_lock_failed_attempts),
        failedPasswordAttempts: Number(profile.failed_password_attempts || 0),
        isAccountLocked,
        accountLockedUntil: isAccountLocked ? profile.account_locked_until : null,
        blockUnknownLocation: Boolean(profile.block_unknown_location),
        appLockEnabled: Boolean(profile.app_lock_enabled),
        appLockOnOpen: Boolean(profile.app_lock_on_open),
        hasPinConfigured: Boolean(profile.app_lock_pin_hash),
        appLockBiometricEnabled: Boolean(profile.app_lock_biometric_enabled),
        appLockTimeoutMin: Number(profile.app_lock_timeout_min || 5),
        blockProfileScreenshot: Boolean(profile.block_profile_screenshot),
        blockPhotoDownload: Boolean(profile.block_photo_download),
      },
      recoveryCodes: {
        total: totalRecovery,
        remaining: remainingRecovery,
      },
      sessions: sessions.map((s) => ({
        sessionId: s.session_id,
        deviceKey: s.device_key,
        deviceName: s.device_name,
        deviceModel: s.device_model,
        browser: s.browser,
        os: s.os,
        ipAddress: s.ip_address,
        location: s.location,
        lastActiveAt: s.last_active_at,
        createdAt: s.created_at,
        isCurrent: Boolean(currentSessionId && s.session_id === currentSessionId),
        isTrusted: trustedKeySet.has(s.device_key),
      })),
      trustedDevices: trustedDevices.map((d) => ({
        id: d.id,
        deviceKey: d.device_key,
        deviceName: d.device_name,
        deviceModel: d.device_model,
        os: d.os,
        browser: d.browser,
        ipAddress: d.ip_address,
        location: d.location,
        trustedAt: d.trusted_at,
        isCurrent: Boolean(meta && d.device_key === meta.deviceKey),
      })),
      trustedLocations: trustedLocations.map((loc) => ({
        id: loc.id,
        label: loc.label,
        locationName: loc.location_name,
        ipPrefix: loc.ip_prefix,
        latitude: loc.latitude,
        longitude: loc.longitude,
        createdAt: loc.created_at,
      })),
      biometrics: biometrics.map((b) => ({
        id: b.id,
        credentialId: b.credential_id,
        label: b.label,
        deviceType: b.device_type as 'fingerprint' | 'face_id' | 'passkey',
        createdAt: b.created_at,
        lastUsedAt: b.last_used_at,
      })),
      alerts: alerts.map((a) => ({
        id: a.id,
        severity: a.severity,
        category: a.category,
        title: a.title,
        message: a.message,
        deviceName: a.device_name,
        ipAddress: a.ip_address,
        location: a.location,
        read: Boolean(a.read),
        resolved: Boolean(a.resolved),
        createdAt: a.created_at,
      })),
      unreadAlertsCount: alerts.filter((a) => !a.read).length,
      history: history.map((h) => ({
        id: h.id,
        eventType: h.event_type,
        category: h.category,
        severity: h.severity,
        title: h.title,
        details: h.details,
        deviceName: h.device_name,
        ipAddress: h.ip_address,
        location: h.location,
        createdAt: h.created_at,
      })),
      currentClient: meta
        ? {
            deviceKey: meta.deviceKey,
            deviceName: meta.deviceName,
            deviceModel: meta.deviceModel,
            browser: meta.browser,
            os: meta.os,
            ipAddress: meta.ip,
            ipPrefix: meta.ipPrefix,
            location: meta.location,
          }
        : null,
    };
  }

  async function requireFirebaseUser(
    req: Request,
    res: Response,
  ): Promise<VerifiedFirebaseIdentity | null> {
    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const bodyToken =
      req.body && typeof req.body === 'object' && 'firebaseIdToken' in req.body
        ? String((req.body as {firebaseIdToken?: string}).firebaseIdToken || '').trim()
        : '';
    const token = bearer || bodyToken;
    if (!token) {
      res.status(401).json({error: 'Authentication required. Please sign in again.'});
      return null;
    }
    const fb = await verifyFirebaseIdToken(token);
    if (!fb) {
      res.status(401).json({error: 'Session expired. Please sign in again.'});
      return null;
    }
    return fb;
  }

  // =========================================================================
  // LOGIN SECURITY HOOKS (called by /api/auth/otp/password-login in server.ts)
  // =========================================================================

  function checkPrePasswordLogin(userUid: string | null, req: Request) {
    if (!userUid) return {blocked: false as const};
    const profile = getOrCreateSecProfile(userUid);
    const lockedUntilMs = profile.account_locked_until
      ? new Date(profile.account_locked_until).getTime()
      : 0;
    if (Number.isFinite(lockedUntilMs) && lockedUntilMs > Date.now()) {
      const retryAfterSeconds = Math.max(1, Math.ceil((lockedUntilMs - Date.now()) / 1000));
      const meta = extractClientMeta(req);
      addHistoryLog({
        userUid,
        eventType: 'login_blocked_locked',
        category: 'alert',
        severity: 'critical',
        title: 'Sign-in attempt blocked (Account Locked)',
        details: `Login attempt from ${meta.deviceName} (${meta.location}) rejected while account lock is active.`,
        meta,
      });
      return {
        blocked: true as const,
        status: 423,
        code: 'ACCOUNT_LOCKED',
        retryAfterSeconds,
        error: `Account is temporarily locked after 3 failed password attempts. Try again in ${Math.ceil(retryAfterSeconds / 60)} min or reset your password.`,
      };
    }
    return {blocked: false as const};
  }

  function recordFailedPasswordLogin(userUid: string | null, req: Request) {
    if (!userUid) return {locked: false as const, remainingAttempts: 3, alertEmail: null as string | null};
    const profile = getOrCreateSecProfile(userUid);
    const meta = extractClientMeta(req);
    const nextAttempts = Number(profile.failed_password_attempts || 0) + 1;
    const shouldLock = Boolean(profile.auto_lock_failed_attempts) && nextAttempts >= 3;
    const lockedUntil = shouldLock ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : '';

    db.prepare(
      `UPDATE sec_profiles
       SET failed_password_attempts = ?,
           account_locked_until = ?,
           updated_at = ?
       WHERE user_uid = ?`,
    ).run(nextAttempts, lockedUntil, new Date().toISOString(), userUid);

    addHistoryLog({
      userUid,
      eventType: shouldLock ? 'account_auto_locked' : 'wrong_password',
      category: 'alert',
      severity: shouldLock ? 'critical' : 'warning',
      title: shouldLock
        ? 'Account auto-locked after 3 wrong passwords'
        : `Failed password attempt (${nextAttempts}/3)`,
      details: `${meta.deviceName} (${meta.deviceModel}) at ${meta.location} (${meta.ip}) entered an incorrect password.`,
      meta,
    });

    if (shouldLock) {
      addSecurityAlert({
        userUid,
        severity: 'critical',
        category: 'suspicious_login',
        title: 'Account Locked — 3 Wrong Password Attempts',
        message: `Someone failed to enter your password 3 times from ${meta.deviceName} (${meta.location}, IP ${meta.ip}). Your account was automatically locked for 15 minutes.`,
        meta,
      });
      return {
        locked: true as const,
        retryAfterSeconds: 900,
        remainingAttempts: 0,
        alertEmail: profile.alert_email && profile.email ? profile.email : null,
        error:
          '3 wrong password attempts detected. Account locked for 15 minutes and owner has been alerted.',
      };
    }

    return {
      locked: false as const,
      remainingAttempts: Math.max(1, 3 - nextAttempts),
      alertEmail: null as string | null,
    };
  }

  function evaluatePostPasswordLogin(params: {
    userUid: string | null;
    sqlUserId: number;
    email: string | null;
    phone: string | null;
    firebaseEmail: string;
    firebaseSecret: string;
    req: Request;
    clientHints?: {timezone?: string; locationLabel?: string; deviceModel?: string; deviceKey?: string};
  }) {
    const {userUid, sqlUserId, email, phone, firebaseEmail, firebaseSecret, req, clientHints} = params;
    if (!userUid) {
      return {action: 'allow' as const};
    }

    const profile = getOrCreateSecProfile(userUid, email, phone);
    const meta = extractClientMeta(req, clientHints);

    // Clear failed password counter on valid password
    if (profile.failed_password_attempts > 0 || profile.account_locked_until) {
      db.prepare(
        'UPDATE sec_profiles SET failed_password_attempts = 0, account_locked_until = ?, updated_at = ? WHERE user_uid = ?',
      ).run('', new Date().toISOString(), userUid);
    }

    // 1. Unknown Location Auto-Block check
    if (profile.block_unknown_location) {
      const trustedLocations = db
        .prepare('SELECT location_name, ip_prefix FROM sec_trusted_locations WHERE user_uid = ?')
        .all(userUid) as Array<{location_name: string; ip_prefix: string}>;
      const trustedDevice = db
        .prepare('SELECT id FROM sec_trusted_devices WHERE user_uid = ? AND device_key = ? LIMIT 1')
        .get(userUid, meta.deviceKey);

      if (trustedLocations.length > 0 && !trustedDevice) {
        const lowerLoc = meta.location.toLowerCase();
        const isTrustedLoc = trustedLocations.some((t) => {
          const tl = t.location_name.toLowerCase();
          return (
            (tl && (lowerLoc.includes(tl) || tl.includes(lowerLoc))) ||
            (t.ip_prefix && meta.ipPrefix && t.ip_prefix === meta.ipPrefix)
          );
        });

        if (!isTrustedLoc) {
          addSecurityAlert({
            userUid,
            severity: 'critical',
            category: 'unknown_location_blocked',
            title: 'Login Auto-Blocked from Unknown Location',
            message: `Blocked sign-in attempt from ${meta.location} (IP ${meta.ip}, ${meta.deviceName}). Only trusted devices and locations are allowed.`,
            meta,
          });
          addHistoryLog({
            userUid,
            eventType: 'unknown_location_blocked',
            category: 'alert',
            severity: 'critical',
            title: 'Unknown location login auto-blocked',
            details: `Blocked ${meta.deviceName} from ${meta.location} (${meta.ip}) because it is not in your Trusted Locations.`,
            meta,
          });
          return {
            action: 'block' as const,
            status: 403,
            code: 'UNKNOWN_LOCATION_BLOCKED',
            alertEmail: profile.alert_email && profile.email ? profile.email : null,
            error: `Sign-in automatically blocked from unrecognized location (${meta.location}). Approve this location in Security Center or sign in from a Trusted Device.`,
          };
        }
      }
    }

    // 2. Two-Factor Authentication Challenge check
    const methods: Array<'authenticator' | 'sms' | 'email'> = [];
    if (profile.totp_enabled && profile.totp_secret) methods.push('authenticator');
    if (profile.email_2fa_enabled && (profile.email_2fa_address || profile.email)) methods.push('email');
    if (profile.sms_2fa_enabled && (profile.sms_2fa_phone || profile.phone)) methods.push('sms');

    if (profile.two_fa_enabled && methods.length > 0) {
      const primaryMethod = methods.includes(profile.two_fa_primary as 'authenticator' | 'sms' | 'email')
        ? (profile.two_fa_primary as 'authenticator' | 'sms' | 'email')
        : methods[0];

      const challengeId = `tfa_${crypto.randomBytes(16).toString('hex')}`;
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

      let generatedEmailOtp: string | null = null;
      let codeHash = '';
      let destination = '';
      if (primaryMethod === 'email') {
        generatedEmailOtp = generateSixDigitOtp();
        codeHash = hashSaltedValue(generatedEmailOtp);
        destination = profile.email_2fa_address || profile.email || '';
      } else if (primaryMethod === 'sms') {
        generatedEmailOtp = generateSixDigitOtp();
        codeHash = hashSaltedValue(generatedEmailOtp);
        destination = profile.sms_2fa_phone || profile.phone || '';
      }

      db.prepare(
        `INSERT INTO sec_2fa_challenges (
          id, user_uid, purpose, channel, code_hash, destination, firebase_email, firebase_secret, sql_user_id, expires_at
        ) VALUES (?, ?, 'login', ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        challengeId,
        userUid,
        primaryMethod,
        codeHash,
        destination,
        firebaseEmail,
        firebaseSecret,
        sqlUserId,
        expiresAt,
      );

      const recCount = db
        .prepare(
          'SELECT COUNT(*) AS cnt FROM sec_recovery_codes WHERE user_uid = ? AND used_at IS NULL',
        )
        .get(userUid) as {cnt: number};

      return {
        action: 'require_2fa' as const,
        challengeId,
        methods,
        primaryMethod,
        maskedEmail: profile.email_2fa_address || profile.email
          ? maskEmail(profile.email_2fa_address || profile.email)
          : '',
        emailDestination: primaryMethod === 'email' ? destination : '',
        maskedPhone: profile.sms_2fa_phone || profile.phone
          ? maskPhone(profile.sms_2fa_phone || profile.phone)
          : '',
        initialOtpCode: primaryMethod === 'email' ? generatedEmailOtp : null,
        smsDemoHint: primaryMethod === 'sms' ? generatedEmailOtp : null,
        hasRecoveryCodes: Number(recCount?.cnt || 0) > 0,
      };
    }

    return {action: 'allow' as const};
  }

  // =========================================================================
  // REST API ROUTES (/api/security-center/*)
  // =========================================================================

  // 1. Overview (Score + Checklist + All 11 Security Modules)
  app.get('/api/security-center/overview', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    const meta = extractClientMeta(req, {
      timezone: String(req.headers['x-client-timezone'] || ''),
      deviceKey: String(req.headers['x-device-key'] || ''),
      locationLabel: String(req.headers['x-client-location'] || ''),
    });
    res.json(computeSecurityOverview(fb.uid, sessionId, meta));
  });

  // 2. Active Session Check-In & Real-Time New Device / Location / IP Alert Detection
  app.post('/api/security-center/session/checkin', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const {sessionId, timezone, locationLabel, deviceModel, deviceKey} = req.body as {
      sessionId?: string;
      timezone?: string;
      locationLabel?: string;
      deviceModel?: string;
      deviceKey?: string;
    };

    const profile = getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    const meta = extractClientMeta(req, {timezone, locationLabel, deviceModel, deviceKey});
    const cleanSessionId =
      sessionId && /^[a-zA-Z0-9_-]{8,80}$/.test(sessionId)
        ? sessionId
        : `sec_${crypto.randomBytes(12).toString('hex')}`;

    const existingSession = db
      .prepare('SELECT * FROM sec_sessions WHERE session_id = ? AND user_uid = ?')
      .get(cleanSessionId, fb.uid) as
      | {session_id: string; revoked_at: string | null; ip_address: string; location: string}
      | undefined;

    if (existingSession?.revoked_at) {
      res.json({
        sessionRevoked: true,
        reason: 'This device session was signed out remotely from Security Center.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const triggeredAlerts: Array<{
      id: number;
      severity: 'warning' | 'critical';
      title: string;
      message: string;
      sendEmailTo: string | null;
      sendPush: boolean;
    }> = [];

    if (!existingSession) {
      // Check whether device, location, or IP has ever been seen or trusted for this user
      const priorSessions = db
        .prepare('SELECT device_key, ip_address, location FROM sec_sessions WHERE user_uid = ?')
        .all(fb.uid) as Array<{device_key: string; ip_address: string; location: string}>;
      const trustedDevices = db
        .prepare('SELECT device_key FROM sec_trusted_devices WHERE user_uid = ?')
        .all(fb.uid) as Array<{device_key: string}>;
      const trustedLocations = db
        .prepare('SELECT location_name, ip_prefix FROM sec_trusted_locations WHERE user_uid = ?')
        .all(fb.uid) as Array<{location_name: string; ip_prefix: string}>;

      const isFirstEverSession = priorSessions.length === 0;
      const isKnownDevice =
        priorSessions.some((s) => s.device_key === meta.deviceKey) ||
        trustedDevices.some((d) => d.device_key === meta.deviceKey);
      const isKnownIp = priorSessions.some((s) => s.ip_address === meta.ip);
      const isKnownLocation =
        priorSessions.some((s) => s.location.toLowerCase() === meta.location.toLowerCase()) ||
        trustedLocations.some((l) => {
          const ln = l.location_name.toLowerCase();
          const ml = meta.location.toLowerCase();
          return (ln && (ml.includes(ln) || ln.includes(ml))) || (l.ip_prefix && l.ip_prefix === meta.ipPrefix);
        });

      db.prepare(
        `INSERT INTO sec_sessions (
          session_id, user_uid, device_key, device_name, device_model, browser, os, ip_address, location, last_active_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        cleanSessionId,
        fb.uid,
        meta.deviceKey,
        meta.deviceName,
        meta.deviceModel,
        meta.browser,
        meta.os,
        meta.ip,
        meta.location,
        nowIso,
        nowIso,
      );

      addHistoryLog({
        userUid: fb.uid,
        eventType: 'login_success',
        category: 'login',
        severity: isFirstEverSession || isKnownDevice ? 'safe' : 'warning',
        title: isFirstEverSession
          ? `Signed in on ${meta.deviceName}`
          : isKnownDevice
            ? `Verified login on ${meta.deviceName}`
            : `New device sign-in: ${meta.deviceName}`,
        details: `Model: ${meta.deviceModel} · IP: ${meta.ip} · Location: ${meta.location}`,
        meta,
      });

      if (!isFirstEverSession) {
        const alertReasons: string[] = [];
        if (profile.alert_new_device && !isKnownDevice) alertReasons.push('new device');
        if (profile.alert_new_location && !isKnownLocation) alertReasons.push('new location');
        if (profile.alert_new_ip && !isKnownIp) alertReasons.push('new IP address');

        if (alertReasons.length > 0) {
          const title = `Login Alert: Unrecognized ${alertReasons.join(' & ')}`;
          const message = `A login was detected on ${meta.deviceName} (${meta.deviceModel}) from ${meta.location} (IP ${meta.ip}). If this wasn't you, revoke the session and change your password immediately.`;
          const alertId = addSecurityAlert({
            userUid: fb.uid,
            severity: !isKnownDevice && !isKnownLocation ? 'critical' : 'warning',
            category: 'login_alert',
            title,
            message,
            meta,
          });
          triggeredAlerts.push({
            id: alertId,
            severity: !isKnownDevice && !isKnownLocation ? 'critical' : 'warning',
            title,
            message,
            sendEmailTo: profile.alert_email && profile.email ? profile.email : null,
            sendPush: Boolean(profile.alert_push),
          });
        }
      }
    } else {
      // Existing active session: check if IP or location changed unexpectedly
      const ipChanged = existingSession.ip_address !== meta.ip;
      const locChanged =
        existingSession.location.toLowerCase() !== meta.location.toLowerCase();

      db.prepare(
        `UPDATE sec_sessions
         SET device_name = ?, device_model = ?, browser = ?, os = ?, ip_address = ?, location = ?, last_active_at = ?
         WHERE session_id = ? AND user_uid = ?`,
      ).run(
        meta.deviceName,
        meta.deviceModel,
        meta.browser,
        meta.os,
        meta.ip,
        meta.location,
        nowIso,
        cleanSessionId,
        fb.uid,
      );

      if ((ipChanged && profile.alert_new_ip) || (locChanged && profile.alert_new_location)) {
        const title = locChanged
          ? `New Location Detected: ${meta.location}`
          : `New IP Address Detected: ${meta.ip}`;
        const message = `Your active session on ${meta.deviceName} connected from ${meta.location} (IP ${meta.ip}).`;
        const alertId = addSecurityAlert({
          userUid: fb.uid,
          severity: 'warning',
          category: 'login_alert',
          title,
          message,
          meta,
        });
        addHistoryLog({
          userUid: fb.uid,
          eventType: locChanged ? 'new_location_detected' : 'new_ip_detected',
          category: 'alert',
          severity: 'warning',
          title,
          details: message,
          meta,
        });
        triggeredAlerts.push({
          id: alertId,
          severity: 'warning',
          title,
          message,
          sendEmailTo: profile.alert_email && profile.email ? profile.email : null,
          sendPush: Boolean(profile.alert_push),
        });
      }
    }

    res.json({
      sessionRevoked: false,
      sessionId: cleanSessionId,
      triggeredAlerts,
      overview: computeSecurityOverview(fb.uid, cleanSessionId, meta),
    });
  });

  // 3. Two-Factor Authentication — Authenticator App (TOTP) Init & Confirm
  app.post('/api/security-center/2fa/totp/init', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const profile = getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    const pendingSecret = generateBase32Secret(20);
    db.prepare('UPDATE sec_profiles SET totp_pending_secret = ?, updated_at = ? WHERE user_uid = ?').run(
      pendingSecret,
      new Date().toISOString(),
      fb.uid,
    );

    const accountLabel = profile.email || profile.phone || fb.uid.slice(0, 12);
    const otpauthUri = `otpauth://totp/${encodeURIComponent(`Verve Security:${accountLabel}`)}?secret=${pendingSecret}&issuer=${encodeURIComponent('Verve Security')}&algorithm=SHA1&digits=6&period=30`;

    res.json({
      secret: pendingSecret,
      otpauthUri,
      accountLabel,
    });
  });

  app.post('/api/security-center/2fa/totp/confirm', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const {code} = req.body as {code?: string};
    const profile = getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    const secret = profile.totp_pending_secret || profile.totp_secret;
    if (!secret) {
      res.status(400).json({error: 'Start Authenticator setup first to generate a secret key.'});
      return;
    }
    if (!verifyTotpCode(secret, String(code || ''))) {
      res.status(400).json({error: 'Invalid 6-digit Authenticator code. Check the code and try again.'});
      return;
    }

    db.prepare(
      `UPDATE sec_profiles
       SET totp_enabled = 1,
           totp_secret = ?,
           totp_pending_secret = '',
           two_fa_enabled = 1,
           two_fa_primary = 'authenticator',
           updated_at = ?
       WHERE user_uid = ?`,
    ).run(secret, new Date().toISOString(), fb.uid);

    const meta = extractClientMeta(req);
    addHistoryLog({
      userUid: fb.uid,
      eventType: '2fa_totp_enabled',
      category: '2fa',
      severity: 'safe',
      title: 'Authenticator App 2FA enabled',
      details: 'Time-based one-time passcode (TOTP) protection is now active for sign-ins.',
      meta,
    });

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({
      ok: true,
      message: 'Authenticator App 2FA is now active.',
      overview: computeSecurityOverview(fb.uid, sessionId, meta),
    });
  });

  // 4. Two-Factor Authentication — Email OTP & SMS OTP Setup
  app.post('/api/security-center/2fa/channel/send', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const {channel, destination} = req.body as {
      channel?: 'email' | 'sms';
      destination?: string;
    };
    if (channel !== 'email' && channel !== 'sms') {
      res.status(400).json({error: 'Choose Email OTP or SMS OTP.'});
      return;
    }
    const profile = getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    const cleanDest = String(
      destination || (channel === 'email' ? profile.email_2fa_address || profile.email : profile.sms_2fa_phone || profile.phone) || '',
    ).trim();

    if (channel === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanDest)) {
      res.status(400).json({error: 'Enter a valid email address for Email OTP 2FA.'});
      return;
    }
    if (channel === 'sms' && cleanDest.replace(/\D/g, '').length < 8) {
      res.status(400).json({error: 'Enter a valid phone number (with country code) for SMS OTP 2FA.'});
      return;
    }

    const code = generateSixDigitOtp();
    const challengeId = `tfa_setup_${crypto.randomBytes(12).toString('hex')}`;
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

    db.prepare(
      `INSERT INTO sec_2fa_challenges (
        id, user_uid, purpose, channel, code_hash, destination, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      challengeId,
      fb.uid,
      channel === 'email' ? 'setup_email' : 'setup_sms',
      channel,
      hashSaltedValue(code),
      cleanDest,
      expiresAt,
    );

    res.json({
      challengeId,
      channel,
      destination: cleanDest,
      maskedDestination: channel === 'email' ? maskEmail(cleanDest) : maskPhone(cleanDest),
      // EmailJS sends from browser; SMS preview code returned when no carrier SMS gateway is bound
      otpCode: code,
      expiresInSeconds: 300,
    });
  });

  app.post('/api/security-center/2fa/channel/verify', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const {challengeId, code} = req.body as {challengeId?: string; code?: string};
    const cleanCode = String(code || '').replace(/\s+/g, '');
    if (!challengeId || !/^\d{6}$/.test(cleanCode)) {
      res.status(400).json({error: 'Enter the 6-digit verification code.'});
      return;
    }

    const row = db
      .prepare('SELECT * FROM sec_2fa_challenges WHERE id = ? AND user_uid = ?')
      .get(challengeId, fb.uid) as
      | {
          id: string;
          channel: 'email' | 'sms';
          code_hash: string;
          destination: string;
          expires_at: string;
          used: number;
          attempts: number;
        }
      | undefined;

    if (!row || row.used) {
      res.status(400).json({error: 'Verification challenge expired. Send a new code.'});
      return;
    }
    if (new Date(row.expires_at).getTime() < Date.now()) {
      res.status(400).json({error: 'Code expired. Request a fresh 6-digit code.'});
      return;
    }
    if (row.attempts >= 5) {
      res.status(429).json({error: 'Too many wrong attempts. Request a new code.'});
      return;
    }
    if (!verifySaltedValue(cleanCode, row.code_hash)) {
      db.prepare('UPDATE sec_2fa_challenges SET attempts = attempts + 1 WHERE id = ?').run(row.id);
      res.status(400).json({error: 'Incorrect 6-digit code. Try again.'});
      return;
    }

    db.prepare('UPDATE sec_2fa_challenges SET used = 1 WHERE id = ?').run(row.id);

    const nowIso = new Date().toISOString();
    if (row.channel === 'email') {
      db.prepare(
        `UPDATE sec_profiles
         SET email_2fa_enabled = 1,
             email_2fa_address = ?,
             two_fa_enabled = 1,
             two_fa_primary = CASE WHEN totp_enabled = 1 THEN two_fa_primary ELSE 'email' END,
             updated_at = ?
         WHERE user_uid = ?`,
      ).run(row.destination, nowIso, fb.uid);
    } else {
      db.prepare(
        `UPDATE sec_profiles
         SET sms_2fa_enabled = 1,
             sms_2fa_phone = ?,
             two_fa_enabled = 1,
             two_fa_primary = CASE WHEN totp_enabled = 1 THEN two_fa_primary ELSE 'sms' END,
             updated_at = ?
         WHERE user_uid = ?`,
      ).run(row.destination, nowIso, fb.uid);
    }

    const meta = extractClientMeta(req);
    addHistoryLog({
      userUid: fb.uid,
      eventType: row.channel === 'email' ? '2fa_email_enabled' : '2fa_sms_enabled',
      category: '2fa',
      severity: 'safe',
      title: row.channel === 'email' ? 'Email OTP 2FA enabled' : 'SMS OTP 2FA enabled',
      details: `Verified ${row.channel === 'email' ? maskEmail(row.destination) : maskPhone(row.destination)} for two-factor login protection.`,
      meta,
    });

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({
      ok: true,
      message: `${row.channel === 'email' ? 'Email OTP' : 'SMS OTP'} 2FA enabled successfully.`,
      overview: computeSecurityOverview(fb.uid, sessionId, meta),
    });
  });

  app.post('/api/security-center/2fa/toggle', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const {method, enabled, primaryMethod} = req.body as {
      method?: 'authenticator' | 'sms' | 'email';
      enabled?: boolean;
      primaryMethod?: 'authenticator' | 'sms' | 'email';
    };

    const profile = getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    let totpEnabled = profile.totp_enabled;
    let smsEnabled = profile.sms_2fa_enabled;
    let emailEnabled = profile.email_2fa_enabled;
    let nextPrimary = profile.two_fa_primary;

    if (method === 'authenticator' && enabled === false) totpEnabled = 0;
    if (method === 'sms' && enabled === false) smsEnabled = 0;
    if (method === 'email' && enabled === false) emailEnabled = 0;

    if (primaryMethod && ['authenticator', 'sms', 'email'].includes(primaryMethod)) {
      nextPrimary = primaryMethod;
    }

    const anyEnabled = totpEnabled || smsEnabled || emailEnabled ? 1 : 0;
    if (anyEnabled) {
      if (nextPrimary === 'authenticator' && !totpEnabled) {
        nextPrimary = emailEnabled ? 'email' : 'sms';
      } else if (nextPrimary === 'email' && !emailEnabled) {
        nextPrimary = totpEnabled ? 'authenticator' : 'sms';
      } else if (nextPrimary === 'sms' && !smsEnabled) {
        nextPrimary = totpEnabled ? 'authenticator' : 'email';
      }
    }

    db.prepare(
      `UPDATE sec_profiles
       SET totp_enabled = ?,
           sms_2fa_enabled = ?,
           email_2fa_enabled = ?,
           two_fa_enabled = ?,
           two_fa_primary = ?,
           updated_at = ?
       WHERE user_uid = ?`,
    ).run(totpEnabled, smsEnabled, emailEnabled, anyEnabled, nextPrimary, new Date().toISOString(), fb.uid);

    const meta = extractClientMeta(req);
    addHistoryLog({
      userUid: fb.uid,
      eventType: enabled === false ? '2fa_method_disabled' : '2fa_primary_updated',
      category: '2fa',
      severity: anyEnabled ? 'safe' : 'warning',
      title:
        enabled === false
          ? `Disabled ${method?.toUpperCase()} 2FA`
          : `Primary 2FA method set to ${nextPrimary}`,
      details: anyEnabled
        ? `Active 2FA primary method: ${nextPrimary}.`
        : 'All 2FA methods are currently disabled. Re-enable 2FA to protect your account.',
      meta,
    });

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({
      ok: true,
      overview: computeSecurityOverview(fb.uid, sessionId, meta),
    });
  });

  // 5. 2FA Login Challenge Send & Verify (supports TOTP, Email OTP, SMS OTP, AND 10 Recovery Codes!)
  app.post('/api/security-center/2fa/login-send', (req: Request, res: Response) => {
    const {challengeId, channel} = req.body as {
      challengeId?: string;
      channel?: 'email' | 'sms';
    };
    if (!challengeId || (channel !== 'email' && channel !== 'sms')) {
      res.status(400).json({error: 'Invalid 2FA verification request.'});
      return;
    }

    const row = db
      .prepare("SELECT * FROM sec_2fa_challenges WHERE id = ? AND purpose = 'login'")
      .get(challengeId) as
      | {id: string; user_uid: string; expires_at: string; used: number}
      | undefined;

    if (!row || row.used || new Date(row.expires_at).getTime() < Date.now()) {
      res.status(400).json({error: 'Login session expired. Enter your password again.'});
      return;
    }

    const profile = getOrCreateSecProfile(row.user_uid);
    const destination =
      channel === 'email'
        ? profile.email_2fa_address || profile.email
        : profile.sms_2fa_phone || profile.phone;
    if (!destination) {
      res.status(400).json({error: `No ${channel} destination configured for 2FA.`});
      return;
    }

    const otpCode = generateSixDigitOtp();
    db.prepare(
      'UPDATE sec_2fa_challenges SET channel = ?, code_hash = ?, destination = ?, attempts = 0 WHERE id = ?',
    ).run(channel, hashSaltedValue(otpCode), destination, row.id);

    res.json({
      ok: true,
      channel,
      destination,
      maskedDestination: channel === 'email' ? maskEmail(destination) : maskPhone(destination),
      otpCode,
    });
  });

  app.post('/api/security-center/2fa/login-verify', (req: Request, res: Response) => {
    const {challengeId, mode, code} = req.body as {
      challengeId?: string;
      mode?: 'authenticator' | 'email' | 'sms' | 'recovery';
      code?: string;
    };

    const cleanCode = String(code || '').trim().toUpperCase();
    if (!challengeId || !cleanCode) {
      res.status(400).json({error: 'Enter your verification or recovery code.'});
      return;
    }

    const row = db
      .prepare("SELECT * FROM sec_2fa_challenges WHERE id = ? AND purpose = 'login'")
      .get(challengeId) as
      | {
          id: string;
          user_uid: string;
          channel: string;
          code_hash: string;
          firebase_email: string;
          firebase_secret: string;
          sql_user_id: number;
          attempts: number;
          expires_at: string;
          used: number;
        }
      | undefined;

    if (!row || row.used || new Date(row.expires_at).getTime() < Date.now()) {
      res.status(400).json({error: '2FA session expired. Please sign in again.'});
      return;
    }
    if (row.attempts >= 5) {
      res.status(429).json({error: 'Too many invalid 2FA attempts. Sign in again to get a new challenge.'});
      return;
    }

    const profile = getOrCreateSecProfile(row.user_uid);
    const meta = extractClientMeta(req);
    let verified = false;
    let usedRecoveryHint = '';

    if (mode === 'recovery') {
      const normalizedRec = cleanCode.replace(/[^A-Z0-9]/g, '');
      const formattedRec =
        normalizedRec.length === 8
          ? `${normalizedRec.slice(0, 4)}-${normalizedRec.slice(4)}`
          : cleanCode;
      const unusedCodes = db
        .prepare(
          'SELECT id, code_hash, code_hint FROM sec_recovery_codes WHERE user_uid = ? AND used_at IS NULL',
        )
        .all(row.user_uid) as Array<{id: number; code_hash: string; code_hint: string}>;

      for (const candidate of unusedCodes) {
        if (verifySaltedValue(formattedRec, candidate.code_hash)) {
          db.prepare('UPDATE sec_recovery_codes SET used_at = ? WHERE id = ?').run(
            new Date().toISOString(),
            candidate.id,
          );
          verified = true;
          usedRecoveryHint = candidate.code_hint;
          break;
        }
      }
    } else if (mode === 'authenticator') {
      if (profile.totp_enabled && profile.totp_secret) {
        verified = verifyTotpCode(profile.totp_secret, cleanCode);
      }
    } else if (mode === 'email' || mode === 'sms') {
      if (row.channel === mode && row.code_hash) {
        verified = verifySaltedValue(cleanCode.replace(/\s+/g, ''), row.code_hash);
      }
    }

    if (!verified) {
      db.prepare('UPDATE sec_2fa_challenges SET attempts = attempts + 1 WHERE id = ?').run(row.id);
      addHistoryLog({
        userUid: row.user_uid,
        eventType: '2fa_failed',
        category: 'alert',
        severity: 'warning',
        title: `Failed ${mode === 'recovery' ? 'Recovery Code' : '2FA'} verification`,
        details: `Invalid code entered during sign-in from ${meta.deviceName} (${meta.location}).`,
        meta,
      });
      res.status(401).json({
        error:
          mode === 'recovery'
            ? 'Invalid or already-used recovery code.'
            : 'Incorrect 6-digit 2FA code. Please try again.',
      });
      return;
    }

    db.prepare('UPDATE sec_2fa_challenges SET used = 1 WHERE id = ?').run(row.id);

    addHistoryLog({
      userUid: row.user_uid,
      eventType: mode === 'recovery' ? 'recovery_code_used' : '2fa_login_verified',
      category: '2fa',
      severity: mode === 'recovery' ? 'warning' : 'safe',
      title:
        mode === 'recovery'
          ? `Signed in using backup recovery code (${usedRecoveryHint})`
          : `2FA sign-in verified (${mode})`,
      details: `Authenticated on ${meta.deviceName} from ${meta.location} (${meta.ip}).`,
      meta,
    });

    if (mode === 'recovery') {
      addSecurityAlert({
        userUid: row.user_uid,
        severity: 'warning',
        category: 'recovery_code_used',
        title: 'Backup Recovery Code Used for Login',
        message: `One of your 10 recovery codes (${usedRecoveryHint}) was used to sign in from ${meta.deviceName} (${meta.location}).`,
        meta,
      });
    }

    const sessionToken = row.sql_user_id ? createSession(row.sql_user_id, req) : '';
    res.json({
      verified: true,
      firebaseEmail: row.firebase_email,
      firebaseSecret: row.firebase_secret,
      token: sessionToken,
    });
  });

  // 6. Generate 10 One-Time Recovery Backup Codes
  app.post('/api/security-center/recovery-codes/generate', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    const plaintextCodes = generateRecoveryCodeList(10);
    const nowIso = new Date().toISOString();

    const saveTx = db.transaction((codes: string[]) => {
      db.prepare('DELETE FROM sec_recovery_codes WHERE user_uid = ?').run(fb.uid);
      const insertStmt = db.prepare(
        'INSERT INTO sec_recovery_codes (user_uid, code_hash, code_hint, created_at) VALUES (?, ?, ?, ?)',
      );
      for (const c of codes) {
        insertStmt.run(fb.uid, hashSaltedValue(c), `${c.slice(0, 4)}-****`, nowIso);
      }
    });
    saveTx(plaintextCodes);

    const meta = extractClientMeta(req);
    addHistoryLog({
      userUid: fb.uid,
      eventType: 'recovery_codes_generated',
      category: '2fa',
      severity: 'safe',
      title: 'Generated 10 new backup recovery codes',
      details: 'Previous unused recovery codes were invalidated and replaced with 10 single-use codes.',
      meta,
    });

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({
      codes: plaintextCodes,
      message: '10 new recovery codes generated. Save them offline now.',
      overview: computeSecurityOverview(fb.uid, sessionId, meta),
    });
  });

  // 7. Login Alert Preferences & Alert Actions
  app.patch('/api/security-center/alerts/preferences', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const current = getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    const body = req.body as Partial<{
      alertNewDevice: boolean;
      alertNewLocation: boolean;
      alertNewIp: boolean;
      alertInApp: boolean;
      alertEmail: boolean;
      alertPush: boolean;
    }>;

    db.prepare(
      `UPDATE sec_profiles
       SET alert_new_device = ?,
           alert_new_location = ?,
           alert_new_ip = ?,
           alert_inapp = ?,
           alert_email = ?,
           alert_push = ?,
           updated_at = ?
       WHERE user_uid = ?`,
    ).run(
      typeof body.alertNewDevice === 'boolean' ? (body.alertNewDevice ? 1 : 0) : current.alert_new_device,
      typeof body.alertNewLocation === 'boolean' ? (body.alertNewLocation ? 1 : 0) : current.alert_new_location,
      typeof body.alertNewIp === 'boolean' ? (body.alertNewIp ? 1 : 0) : current.alert_new_ip,
      typeof body.alertInApp === 'boolean' ? (body.alertInApp ? 1 : 0) : current.alert_inapp,
      typeof body.alertEmail === 'boolean' ? (body.alertEmail ? 1 : 0) : current.alert_email,
      typeof body.alertPush === 'boolean' ? (body.alertPush ? 1 : 0) : current.alert_push,
      new Date().toISOString(),
      fb.uid,
    );

    const meta = extractClientMeta(req);
    addHistoryLog({
      userUid: fb.uid,
      eventType: 'login_alerts_updated',
      category: 'alert',
      severity: 'safe',
      title: 'Updated Login Alert preferences',
      details: 'Saved real-time notification settings for new devices, locations, and IP addresses.',
      meta,
    });

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({ok: true, overview: computeSecurityOverview(fb.uid, sessionId, meta)});
  });

  app.post('/api/security-center/alerts/read-all', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    db.prepare('UPDATE sec_alerts SET read = 1 WHERE user_uid = ?').run(fb.uid);
    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({ok: true, overview: computeSecurityOverview(fb.uid, sessionId, extractClientMeta(req))});
  });

  app.post('/api/security-center/alerts/:id/resolve', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const alertId = Number(req.params.id);
    if (!Number.isFinite(alertId)) {
      res.status(400).json({error: 'Invalid alert ID.'});
      return;
    }
    db.prepare('UPDATE sec_alerts SET read = 1, resolved = 1 WHERE id = ? AND user_uid = ?').run(
      alertId,
      fb.uid,
    );
    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({ok: true, overview: computeSecurityOverview(fb.uid, sessionId, extractClientMeta(req))});
  });

  // 8. Active Sessions — Single Device Logout & Logout All Devices
  app.delete('/api/security-center/sessions/:sessionId', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const targetId = String(req.params.sessionId || '').trim();
    const target = db
      .prepare('SELECT device_name, location FROM sec_sessions WHERE session_id = ? AND user_uid = ?')
      .get(targetId, fb.uid) as {device_name: string; location: string} | undefined;

    if (!target) {
      res.status(404).json({error: 'Session not found.'});
      return;
    }

    db.prepare('UPDATE sec_sessions SET revoked_at = ? WHERE session_id = ? AND user_uid = ?').run(
      new Date().toISOString(),
      targetId,
      fb.uid,
    );

    const meta = extractClientMeta(req);
    addHistoryLog({
      userUid: fb.uid,
      eventType: 'session_revoked',
      category: 'device',
      severity: 'safe',
      title: `Logged out device: ${target.device_name}`,
      details: `Revoked active session (${target.location}) from Security Center.`,
      meta,
    });

    const currentSessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({
      ok: true,
      revokedCurrent: currentSessionId === targetId,
      overview: computeSecurityOverview(fb.uid, currentSessionId, meta),
    });
  });

  app.post('/api/security-center/sessions/logout-all', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const {includeCurrent} = req.body as {includeCurrent?: boolean};
    const currentSessionId = String(req.headers['x-security-session-id'] || '').trim();
    const nowIso = new Date().toISOString();

    let revokedCount = 0;
    if (includeCurrent || !currentSessionId) {
      const r = db
        .prepare('UPDATE sec_sessions SET revoked_at = ? WHERE user_uid = ? AND revoked_at IS NULL')
        .run(nowIso, fb.uid);
      revokedCount = r.changes;
    } else {
      const r = db
        .prepare(
          'UPDATE sec_sessions SET revoked_at = ? WHERE user_uid = ? AND session_id != ? AND revoked_at IS NULL',
        )
        .run(nowIso, fb.uid, currentSessionId);
      revokedCount = r.changes;
    }

    const meta = extractClientMeta(req);
    addHistoryLog({
      userUid: fb.uid,
      eventType: 'sessions_logout_all',
      category: 'device',
      severity: 'warning',
      title: includeCurrent ? 'Logged out of ALL devices' : 'Logged out of all other devices',
      details: `Signed out ${revokedCount} active session(s) remotely.`,
      meta,
    });

    res.json({
      ok: true,
      revokedCount,
      shouldSignOutCurrent: Boolean(includeCurrent),
      overview: computeSecurityOverview(fb.uid, currentSessionId, meta),
    });
  });

  // 9. Password Manager — Policy Toggle & Strong Password Change
  app.patch('/api/security-center/password-policy', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const {forceStrongPassword} = req.body as {forceStrongPassword?: boolean};
    getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    db.prepare(
      'UPDATE sec_profiles SET force_strong_password = ?, updated_at = ? WHERE user_uid = ?',
    ).run(forceStrongPassword ? 1 : 0, new Date().toISOString(), fb.uid);

    const meta = extractClientMeta(req);
    addHistoryLog({
      userUid: fb.uid,
      eventType: 'password_policy_updated',
      category: 'password',
      severity: forceStrongPassword ? 'safe' : 'warning',
      title: forceStrongPassword
        ? 'Force Strong Password enabled'
        : 'Force Strong Password disabled',
      details: forceStrongPassword
        ? 'All future password changes must include 10+ chars, uppercase, lowercase, number, and symbol.'
        : 'Strong password requirement turned off.',
      meta,
    });

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({ok: true, overview: computeSecurityOverview(fb.uid, sessionId, meta)});
  });

  app.post('/api/security-center/change-password', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const {currentPassword, newPassword} = req.body as {
      currentPassword?: string;
      newPassword?: string;
    };
    const profile = getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    const strength = evaluatePasswordStrength(String(newPassword || ''));

    if (!currentPassword) {
      res.status(400).json({error: 'Enter your current password.'});
      return;
    }
    if (!newPassword || newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({error: 'Password must be between 6 and 128 characters.'});
      return;
    }
    if (profile.force_strong_password && !strength.isStrong) {
      res.status(400).json({
        error: `Force Strong Password is active. Missing: ${strength.missing.join(', ')}.`,
      });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({error: 'New password must be different from your current password.'});
      return;
    }

    const realEmail = fb.email && !fb.email.endsWith('@verve-auth.app') ? fb.email : null;
    let sqlUser = db
      .prepare('SELECT id, password_hash, firebase_bridge_secret FROM users WHERE firebase_uid = ? LIMIT 1')
      .get(fb.uid) as {id: number; password_hash: string; firebase_bridge_secret: string | null} | undefined;
    if (!sqlUser && realEmail) {
      sqlUser = db
        .prepare('SELECT id, password_hash, firebase_bridge_secret FROM users WHERE lower(email) = ? LIMIT 1')
        .get(realEmail) as {id: number; password_hash: string; firebase_bridge_secret: string | null} | undefined;
    }

    const meta = extractClientMeta(req);
    const nowIso = new Date().toISOString();

    if (!sqlUser || !sqlUser.firebase_bridge_secret) {
      // Client will update Firebase Auth directly and call /record-password-change
      res.json({ok: false, mode: 'firebase_direct'});
      return;
    }

    if (!verifyPassword(currentPassword, sqlUser.password_hash)) {
      res.status(401).json({error: 'Current password is incorrect.'});
      return;
    }

    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      hashPassword(newPassword),
      sqlUser.id,
    );
    db.prepare('UPDATE sec_profiles SET password_changed_at = ?, updated_at = ? WHERE user_uid = ?').run(
      nowIso,
      nowIso,
      fb.uid,
    );

    addHistoryLog({
      userUid: fb.uid,
      eventType: 'password_changed',
      category: 'password',
      severity: 'safe',
      title: 'Account password changed',
      details: `Password updated (${strength.label} strength, ${strength.score}% score) from ${meta.deviceName}.`,
      meta,
    });
    addSecurityAlert({
      userUid: fb.uid,
      severity: 'info',
      category: 'password_changed',
      title: 'Your Password Was Changed',
      message: `Your account password was changed from ${meta.deviceName} (${meta.location}). If you did not make this change, log out all devices immediately.`,
      meta,
    });

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({
      ok: true,
      mode: 'bridge',
      message: 'Password updated and logged in Security History.',
      overview: computeSecurityOverview(fb.uid, sessionId, meta),
    });
  });

  app.post('/api/security-center/record-password-change', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    const nowIso = new Date().toISOString();
    const meta = extractClientMeta(req);
    db.prepare('UPDATE sec_profiles SET password_changed_at = ?, updated_at = ? WHERE user_uid = ?').run(
      nowIso,
      nowIso,
      fb.uid,
    );
    addHistoryLog({
      userUid: fb.uid,
      eventType: 'password_changed',
      category: 'password',
      severity: 'safe',
      title: 'Account password changed',
      details: `Password updated via Firebase Auth from ${meta.deviceName} (${meta.location}).`,
      meta,
    });
    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({ok: true, overview: computeSecurityOverview(fb.uid, sessionId, meta)});
  });

  // 10. Suspicious Activity Detector (3-Wrong-Password Auto-Lock & Unknown Location Auto-Block)
  app.patch('/api/security-center/suspicious', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const current = getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    const body = req.body as Partial<{
      autoLockFailedAttempts: boolean;
      blockUnknownLocation: boolean;
    }>;

    const nextAutoLock =
      typeof body.autoLockFailedAttempts === 'boolean'
        ? body.autoLockFailedAttempts
          ? 1
          : 0
        : current.auto_lock_failed_attempts;
    const nextBlockLoc =
      typeof body.blockUnknownLocation === 'boolean'
        ? body.blockUnknownLocation
          ? 1
          : 0
        : current.block_unknown_location;

    db.prepare(
      `UPDATE sec_profiles
       SET auto_lock_failed_attempts = ?,
           block_unknown_location = ?,
           updated_at = ?
       WHERE user_uid = ?`,
    ).run(nextAutoLock, nextBlockLoc, new Date().toISOString(), fb.uid);

    const meta = extractClientMeta(req);
    addHistoryLog({
      userUid: fb.uid,
      eventType: 'suspicious_rules_updated',
      category: 'alert',
      severity: 'safe',
      title: 'Updated Suspicious Activity Detector rules',
      details: `3-wrong-password auto-lock: ${nextAutoLock ? 'ON' : 'OFF'} · Unknown location auto-block: ${nextBlockLoc ? 'ON' : 'OFF'}.`,
      meta,
    });

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({ok: true, overview: computeSecurityOverview(fb.uid, sessionId, meta)});
  });

  app.post('/api/security-center/suspicious/unlock', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    db.prepare(
      'UPDATE sec_profiles SET failed_password_attempts = 0, account_locked_until = ?, updated_at = ? WHERE user_uid = ?',
    ).run('', new Date().toISOString(), fb.uid);

    const meta = extractClientMeta(req);
    addHistoryLog({
      userUid: fb.uid,
      eventType: 'account_unlocked',
      category: 'alert',
      severity: 'safe',
      title: 'Account lock cleared by owner',
      details: 'Failed password counter reset and account lock removed.',
      meta,
    });

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({ok: true, overview: computeSecurityOverview(fb.uid, sessionId, meta)});
  });

  // 11. Biometric + PIN App Lock
  app.post('/api/security-center/app-lock/pin', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const {pin, currentPin, enabled, lockOnOpen, timeoutMin, removePin} = req.body as {
      pin?: string;
      currentPin?: string;
      enabled?: boolean;
      lockOnOpen?: boolean;
      timeoutMin?: number;
      removePin?: boolean;
    };

    const current = getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    let nextPinHash = current.app_lock_pin_hash;

    if (removePin) {
      if (current.app_lock_pin_hash && (!currentPin || !verifySaltedValue(currentPin, current.app_lock_pin_hash))) {
        res.status(401).json({error: 'Enter your current PIN to remove PIN Lock.'});
        return;
      }
      nextPinHash = '';
    } else if (typeof pin === 'string' && pin.length > 0) {
      if (!/^\d{4,6}$/.test(pin)) {
        res.status(400).json({error: 'PIN must be 4 to 6 digits (numbers only).'});
        return;
      }
      if (current.app_lock_pin_hash && currentPin && !verifySaltedValue(currentPin, current.app_lock_pin_hash)) {
        res.status(401).json({error: 'Current PIN is incorrect.'});
        return;
      }
      nextPinHash = hashSaltedValue(pin);
    }

    const bioCount = (
      db.prepare('SELECT COUNT(*) AS cnt FROM sec_biometrics WHERE user_uid = ?').get(fb.uid) as {
        cnt: number;
      }
    ).cnt;

    const nextEnabled =
      typeof enabled === 'boolean'
        ? enabled && (Boolean(nextPinHash) || (Boolean(current.app_lock_biometric_enabled) && bioCount > 0))
          ? 1
          : 0
        : removePin && bioCount === 0
          ? 0
          : Boolean(nextPinHash)
            ? 1
            : current.app_lock_enabled;

    const nextLockOnOpen =
      typeof lockOnOpen === 'boolean' ? (lockOnOpen ? 1 : 0) : current.app_lock_on_open;
    const nextTimeout =
      typeof timeoutMin === 'number' && timeoutMin >= 0 && timeoutMin <= 60
        ? Math.floor(timeoutMin)
        : current.app_lock_timeout_min;

    db.prepare(
      `UPDATE sec_profiles
       SET app_lock_pin_hash = ?,
           app_lock_enabled = ?,
           app_lock_on_open = ?,
           app_lock_timeout_min = ?,
           updated_at = ?
       WHERE user_uid = ?`,
    ).run(nextPinHash, nextEnabled, nextLockOnOpen, nextTimeout, new Date().toISOString(), fb.uid);

    const meta = extractClientMeta(req);
    addHistoryLog({
      userUid: fb.uid,
      eventType: removePin ? 'app_lock_pin_removed' : pin ? 'app_lock_pin_set' : 'app_lock_updated',
      category: 'device',
      severity: nextEnabled ? 'safe' : 'warning',
      title: removePin
        ? 'App Lock PIN removed'
        : pin
          ? 'App Lock PIN configured'
          : `App Lock ${nextEnabled ? 'enabled' : 'disabled'}`,
      details: `Lock on app open: ${nextLockOnOpen ? 'ON' : 'OFF'} · Auto-lock: ${nextTimeout === 0 ? 'Immediate' : `${nextTimeout} min`}.`,
      meta,
    });

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({ok: true, overview: computeSecurityOverview(fb.uid, sessionId, meta)});
  });

  app.post('/api/security-center/app-lock/verify-pin', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const {pin} = req.body as {pin?: string};
    const profile = getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    if (!profile.app_lock_pin_hash) {
      res.json({verified: true});
      return;
    }
    if (!pin || !verifySaltedValue(String(pin), profile.app_lock_pin_hash)) {
      res.status(401).json({verified: false, error: 'Incorrect PIN. Please try again.'});
      return;
    }
    res.json({verified: true});
  });

  app.post('/api/security-center/biometrics/register', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const {credentialId, label, deviceType} = req.body as {
      credentialId?: string;
      label?: string;
      deviceType?: 'fingerprint' | 'face_id' | 'passkey';
    };
    if (!credentialId || credentialId.trim().length < 8) {
      res.status(400).json({error: 'Invalid biometric credential.'});
      return;
    }

    const meta = extractClientMeta(req);
    const cleanLabel = (label || `${meta.deviceModel} Biometric`).trim().slice(0, 80);
    const cleanType =
      deviceType === 'face_id' || deviceType === 'passkey' ? deviceType : 'fingerprint';
    const nowIso = new Date().toISOString();

    getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    db.prepare(
      `INSERT OR REPLACE INTO sec_biometrics (user_uid, credential_id, label, device_type, created_at, last_used_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(fb.uid, credentialId.trim().slice(0, 256), cleanLabel, cleanType, nowIso, nowIso);

    db.prepare(
      `UPDATE sec_profiles
       SET app_lock_biometric_enabled = 1,
           app_lock_enabled = 1,
           updated_at = ?
       WHERE user_uid = ?`,
    ).run(nowIso, fb.uid);

    addHistoryLog({
      userUid: fb.uid,
      eventType: 'biometric_registered',
      category: 'device',
      severity: 'safe',
      title: `Biometric App Lock added (${cleanLabel})`,
      details: `Registered ${cleanType === 'face_id' ? 'Face ID' : 'Fingerprint / Platform Biometric'} credential for instant unlock.`,
      meta,
    });

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.status(201).json({ok: true, overview: computeSecurityOverview(fb.uid, sessionId, meta)});
  });

  app.delete('/api/security-center/biometrics/:id', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const bioId = Number(req.params.id);
    db.prepare('DELETE FROM sec_biometrics WHERE id = ? AND user_uid = ?').run(bioId, fb.uid);

    const remaining = (
      db.prepare('SELECT COUNT(*) AS cnt FROM sec_biometrics WHERE user_uid = ?').get(fb.uid) as {
        cnt: number;
      }
    ).cnt;
    if (remaining === 0) {
      const profile = getOrCreateSecProfile(fb.uid);
      db.prepare(
        `UPDATE sec_profiles
         SET app_lock_biometric_enabled = 0,
             app_lock_enabled = CASE WHEN app_lock_pin_hash != '' THEN app_lock_enabled ELSE 0 END,
             updated_at = ?
         WHERE user_uid = ?`,
      ).run(new Date().toISOString(), fb.uid);
      void profile;
    }

    const meta = extractClientMeta(req);
    addHistoryLog({
      userUid: fb.uid,
      eventType: 'biometric_removed',
      category: 'device',
      severity: 'warning',
      title: 'Removed Biometric credential',
      details: 'Deleted registered Fingerprint / Face ID credential from App Lock.',
      meta,
    });

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({ok: true, overview: computeSecurityOverview(fb.uid, sessionId, meta)});
  });

  // 12. Trusted Devices & Trusted Locations
  app.post('/api/security-center/trusted-devices', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const {deviceKey, deviceName, deviceModel, os, browser, ipAddress, location} = req.body as {
      deviceKey?: string;
      deviceName?: string;
      deviceModel?: string;
      os?: string;
      browser?: string;
      ipAddress?: string;
      location?: string;
    };
    const meta = extractClientMeta(req, {deviceKey, deviceModel, locationLabel: location});
    const finalKey = (deviceKey || meta.deviceKey).slice(0, 80);
    const finalName = (deviceName || meta.deviceName).trim().slice(0, 80);
    const finalModel = (deviceModel || meta.deviceModel).trim().slice(0, 80);

    getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    db.prepare(
      `INSERT OR REPLACE INTO sec_trusted_devices (
        user_uid, device_key, device_name, device_model, os, browser, ip_address, location, trusted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      fb.uid,
      finalKey,
      finalName,
      finalModel,
      (os || meta.os).slice(0, 48),
      (browser || meta.browser).slice(0, 48),
      (ipAddress || meta.ip).slice(0, 64),
      (location || meta.location).slice(0, 90),
      new Date().toISOString(),
    );

    addHistoryLog({
      userUid: fb.uid,
      eventType: 'trusted_device_added',
      category: 'device',
      severity: 'safe',
      title: `Marked device as Trusted: ${finalName}`,
      details: `Model: ${finalModel} · Location: ${location || meta.location}`,
      meta,
    });

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.status(201).json({ok: true, overview: computeSecurityOverview(fb.uid, sessionId, meta)});
  });

  app.delete('/api/security-center/trusted-devices/:id', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT device_name FROM sec_trusted_devices WHERE id = ? AND user_uid = ?')
      .get(id, fb.uid) as {device_name: string} | undefined;
    db.prepare('DELETE FROM sec_trusted_devices WHERE id = ? AND user_uid = ?').run(id, fb.uid);

    const meta = extractClientMeta(req);
    if (existing) {
      addHistoryLog({
        userUid: fb.uid,
        eventType: 'trusted_device_removed',
        category: 'device',
        severity: 'warning',
        title: `Removed Trusted Device: ${existing.device_name}`,
        details: 'Device is no longer marked as trusted.',
        meta,
      });
    }

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({ok: true, overview: computeSecurityOverview(fb.uid, sessionId, meta)});
  });

  app.post('/api/security-center/trusted-locations', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const {label, locationName, useCurrentIp, latitude, longitude} = req.body as {
      label?: string;
      locationName?: string;
      useCurrentIp?: boolean;
      latitude?: number;
      longitude?: number;
    };
    const meta = extractClientMeta(req);
    const cleanLabel = (label || 'Home').trim().slice(0, 48);
    const cleanLoc = (locationName || meta.location).trim().slice(0, 100);
    if (cleanLoc.length < 2) {
      res.status(400).json({error: 'Enter a valid city or location name.'});
      return;
    }

    getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    db.prepare(
      `INSERT INTO sec_trusted_locations (
        user_uid, label, location_name, ip_prefix, latitude, longitude, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      fb.uid,
      cleanLabel,
      cleanLoc,
      useCurrentIp !== false ? meta.ipPrefix : '',
      typeof latitude === 'number' && Number.isFinite(latitude) ? latitude : null,
      typeof longitude === 'number' && Number.isFinite(longitude) ? longitude : null,
      new Date().toISOString(),
    );

    addHistoryLog({
      userUid: fb.uid,
      eventType: 'trusted_location_added',
      category: 'device',
      severity: 'safe',
      title: `Trusted Location added: ${cleanLabel} (${cleanLoc})`,
      details: `Sign-ins from ${cleanLoc} will be recognized as safe.`,
      meta,
    });

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.status(201).json({ok: true, overview: computeSecurityOverview(fb.uid, sessionId, meta)});
  });

  app.delete('/api/security-center/trusted-locations/:id', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT label, location_name FROM sec_trusted_locations WHERE id = ? AND user_uid = ?')
      .get(id, fb.uid) as {label: string; location_name: string} | undefined;
    db.prepare('DELETE FROM sec_trusted_locations WHERE id = ? AND user_uid = ?').run(id, fb.uid);

    const meta = extractClientMeta(req);
    if (existing) {
      addHistoryLog({
        userUid: fb.uid,
        eventType: 'trusted_location_removed',
        category: 'device',
        severity: 'warning',
        title: `Removed Trusted Location: ${existing.label}`,
        details: `${existing.location_name} removed from Trusted Locations.`,
        meta,
      });
    }

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({ok: true, overview: computeSecurityOverview(fb.uid, sessionId, meta)});
  });

  // 13. Privacy Lock (Profile Screenshot Block + Profile Photo Download Block)
  app.patch('/api/security-center/privacy-lock', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const current = getOrCreateSecProfile(fb.uid, fb.email, fb.phoneNumber);
    const body = req.body as Partial<{
      blockProfileScreenshot: boolean;
      blockPhotoDownload: boolean;
    }>;

    const nextShot =
      typeof body.blockProfileScreenshot === 'boolean'
        ? body.blockProfileScreenshot
          ? 1
          : 0
        : current.block_profile_screenshot;
    const nextPhoto =
      typeof body.blockPhotoDownload === 'boolean'
        ? body.blockPhotoDownload
          ? 1
          : 0
        : current.block_photo_download;

    db.prepare(
      `UPDATE sec_profiles
       SET block_profile_screenshot = ?,
           block_photo_download = ?,
           updated_at = ?
       WHERE user_uid = ?`,
    ).run(nextShot, nextPhoto, new Date().toISOString(), fb.uid);

    const meta = extractClientMeta(req);
    addHistoryLog({
      userUid: fb.uid,
      eventType: 'privacy_lock_updated',
      category: 'privacy',
      severity: 'safe',
      title: 'Updated Profile Privacy Lock',
      details: `Profile screenshot block: ${nextShot ? 'ON' : 'OFF'} · Profile photo download block: ${nextPhoto ? 'ON' : 'OFF'}.`,
      meta,
    });

    const sessionId = String(req.headers['x-security-session-id'] || '').trim();
    res.json({ok: true, overview: computeSecurityOverview(fb.uid, sessionId, meta)});
  });

  // Safe public lookup for Privacy Lock flags (zero PII returned — only 2 booleans)
  app.get('/api/security-center/profile-lock/:uid', (req: Request, res: Response) => {
    const uid = String(req.params.uid || '').trim();
    if (!uid || uid.length > 128) {
      res.json({blockProfileScreenshot: false, blockPhotoDownload: false});
      return;
    }
    const row = db
      .prepare(
        'SELECT block_profile_screenshot, block_photo_download FROM sec_profiles WHERE user_uid = ? LIMIT 1',
      )
      .get(uid) as {block_profile_screenshot: number; block_photo_download: number} | undefined;
    res.json({
      blockProfileScreenshot: Boolean(row?.block_profile_screenshot),
      blockPhotoDownload: Boolean(row?.block_photo_download),
    });
  });

  // Log screenshot attempt alert to profile owner when blocked viewer triggers screenshot key
  app.post('/api/security-center/privacy-lock/report-screenshot', async (req: Request, res: Response) => {
    const fb = await requireFirebaseUser(req, res);
    if (!fb) return;

    const {targetUid, trigger} = req.body as {targetUid?: string; trigger?: string};
    const cleanTarget = String(targetUid || '').trim();
    if (!cleanTarget || cleanTarget === fb.uid) {
      res.json({ok: true});
      return;
    }

    const row = db
      .prepare('SELECT block_profile_screenshot FROM sec_profiles WHERE user_uid = ? LIMIT 1')
      .get(cleanTarget) as {block_profile_screenshot: number} | undefined;
    if (row?.block_profile_screenshot) {
      const meta = extractClientMeta(req);
      addSecurityAlert({
        userUid: cleanTarget,
        severity: 'warning',
        category: 'screenshot_blocked',
        title: 'Profile Screenshot Attempt Blocked',
        message: `${fb.displayName || 'A viewer'} triggered a screen capture shortcut (${String(trigger || 'PrintScreen').slice(0, 32)}) on your protected profile. Privacy Lock shielded your content.`,
        meta,
      });
      addHistoryLog({
        userUid: cleanTarget,
        eventType: 'screenshot_blocked',
        category: 'privacy',
        severity: 'warning',
        title: 'Blocked profile screenshot attempt',
        details: `Privacy Lock intercepted capture action (${String(trigger || 'PrintScreen').slice(0, 32)}).`,
        meta,
      });
    }
    res.json({ok: true});
  });

  return {
    checkPrePasswordLogin,
    recordFailedPasswordLogin,
    evaluatePostPasswordLogin,
    getOrCreateSecProfile,
    addHistoryLog,
    addSecurityAlert,
  };
}
