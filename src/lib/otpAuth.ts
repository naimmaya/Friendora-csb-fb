import type {User} from 'firebase/auth';
import {doc, serverTimestamp, setDoc, Timestamp} from 'firebase/firestore';
import {sendEmailJsOtp} from './emailjsOtp';
import {db} from './firebase';

export type OtpPurpose = 'signup' | 'login' | 'forgot';

let authFlowHoldCount = 0;

export function setAuthFlowHold(active: boolean) {
  if (active) {
    authFlowHoldCount += 1;
  } else {
    authFlowHoldCount = Math.max(0, authFlowHoldCount - 1);
  }
}

export function isAuthFlowHoldActive(): boolean {
  return authFlowHoldCount > 0;
}

export interface OtpAuditMeta {
  id: string;
  email: string;
  codeHash: string;
  purpose: OtpPurpose;
  createdAt: string;
  expireAt: string;
}

export class OtpApiError extends Error {
  code?: string;
  status?: number;
  retryAfterSeconds?: number;
  remainingAttempts?: number;

  constructor(
    message: string,
    opts?: {
      code?: string;
      status?: number;
      retryAfterSeconds?: number;
      remainingAttempts?: number;
    },
  ) {
    super(message);
    this.name = 'OtpApiError';
    this.code = opts?.code;
    this.status = opts?.status;
    this.retryAfterSeconds = opts?.retryAfterSeconds;
    this.remainingAttempts = opts?.remainingAttempts;
  }
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function postOtpJson<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const retryDelaysMs = [1500, 2000, 2500, 3000, 4000];
  let lastError: OtpApiError | null = null;

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
    let res: Response;
    try {
      res = await fetch(path, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Accept: 'application/json'},
        body: JSON.stringify(body),
      });
    } catch {
      if (attempt < retryDelaysMs.length) {
        await waitMs(retryDelaysMs[attempt]);
        continue;
      }
      throw new OtpApiError(
        'Network error reaching verification server. Check your internet connection.',
      );
    }

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) {
      const rawPreview = (await res.text().catch(() => '')).trim().slice(0, 180);
      const isServerBooting =
        /starting server|loading|booting/i.test(rawPreview) ||
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504;

      if (isServerBooting && attempt < retryDelaysMs.length) {
        await waitMs(retryDelaysMs[attempt]);
        continue;
      }

      lastError = new OtpApiError(
        isServerBooting
          ? 'The server is still starting up. Please wait a few seconds and click Send Code again.'
          : 'Verification server did not return a valid response. Please try again in a moment.',
        {
          code: isServerBooting ? 'SERVER_STARTING' : 'INVALID_OTP_SERVER_RESPONSE',
          status: res.status,
        },
      );
      throw lastError;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = data as {
        error?: string;
        code?: string;
        retryAfterSeconds?: number;
        remainingAttempts?: number;
      };
      throw new OtpApiError(err.error || 'Verification request failed. Please try again.', {
        code: err.code,
        status: res.status,
        retryAfterSeconds: err.retryAfterSeconds,
        remainingAttempts: err.remainingAttempts,
      });
    }
    return data as T;
  }

  throw lastError || new OtpApiError('Verification request failed. Please try again.');
}

export async function sendOtpCodeApi(params: {
  channel: 'email' | 'phone';
  contact: string;
  purpose: OtpPurpose;
}): Promise<{
  sent: true;
  deliveryMode: 'emailjs' | 'email' | 'sms';
  challengeId: string;
  channel: 'email' | 'phone';
  destination: string;
  purpose: OtpPurpose;
  maskedDestination: string;
  expiresInSeconds: number;
  resendCooldownSeconds: number;
  expireAt: string;
  message: string;
}> {
  const cleanContact = String(params.contact || '').trim();
  if (!cleanContact) {
    const msg =
      params.channel === 'email'
        ? 'Please enter your email address first.'
        : 'Please enter your phone number first.';
    throw new OtpApiError(msg, {code: 'EMPTY_CONTACT', status: 400});
  }

  const res = await postOtpJson<{
    sent?: boolean;
    deliveryMode?: 'emailjs' | 'email' | 'sms';
    otpCode?: string;
    challengeId?: string;
    channel?: 'email' | 'phone';
    destination?: string;
    purpose?: OtpPurpose;
    maskedDestination?: string;
    expiresInSeconds?: number;
    resendCooldownSeconds?: number;
    expireAt?: string;
    message?: string;
  }>('/api/auth/otp/send', {
    ...params,
    contact: cleanContact,
  });

  if (!res.sent || !res.challengeId) {
    throw new OtpApiError('Could not generate verification code. Please try again.', {
      code: 'INCOMPLETE_OTP_RESPONSE',
      status: 502,
    });
  }

  const safeDestination = (res.destination || '').trim() || cleanContact;
  const safeMasked = (res.maskedDestination || '').trim() || safeDestination;

  // Send real 6-digit OTP email from the browser via EmailJS CDN SDK
  if (params.channel === 'email' && res.otpCode) {
    try {
      await sendEmailJsOtp({
        userEmail: safeDestination,
        otpCode: res.otpCode,
      });
    } catch (emailErr) {
      // Cancel the unsent challenge so the user can retry immediately without waiting 60s
      await fetch('/api/auth/otp/cancel', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({challengeId: res.challengeId}),
      }).catch(() => {});
      throw new OtpApiError(
        emailErr instanceof Error
          ? emailErr.message
          : 'Failed to send OTP email via EmailJS. Please try again.',
        {code: 'EMAILJS_SEND_FAILED', status: 502},
      );
    }
  }

  return {
    sent: true,
    deliveryMode: res.deliveryMode || 'emailjs',
    challengeId: res.challengeId,
    channel: res.channel || params.channel,
    destination: safeDestination,
    purpose: res.purpose || params.purpose,
    maskedDestination: safeMasked,
    expiresInSeconds: res.expiresInSeconds || 300,
    resendCooldownSeconds: res.resendCooldownSeconds || 60,
    expireAt: res.expireAt || new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    message: res.message || `6-digit code sent to ${safeMasked}. Valid for 5 minutes.`,
  };
}

export async function verifyOtpCodeApi(params: {
  challengeId: string;
  code: string;
  purpose: OtpPurpose;
}): Promise<{
  verified: true;
  verificationToken: string;
  destination: string;
  channel: 'email' | 'phone';
  purpose: OtpPurpose;
  otpAudit: OtpAuditMeta;
}> {
  return postOtpJson('/api/auth/otp/verify', params);
}

export async function completeEmailSignupOtpApi(params: {
  name: string;
  email: string;
  password: string;
  verificationToken: string;
}): Promise<{
  firebaseEmail: string;
  firebaseSecret: string;
  token: string;
}> {
  return postOtpJson('/api/auth/otp/complete-signup', params);
}

export async function completePhoneSignupOtpApi(params: {
  name: string;
  phone: string;
  password: string;
  firebaseIdToken: string;
}): Promise<{
  firebaseEmail: string;
  firebaseSecret: string;
  token: string;
}> {
  return postOtpJson('/api/auth/otp/complete-phone-signup', params);
}

export async function linkFirebaseUidApi(firebaseIdToken: string): Promise<void> {
  await postOtpJson('/api/auth/otp/link-uid', {firebaseIdToken}).catch(() => {});
}

export async function syncFirebaseAccountApi(firebaseIdToken: string, name?: string): Promise<void> {
  await postOtpJson('/api/auth/otp/sync-account', {firebaseIdToken, name}).catch(() => {});
}

export async function passwordLoginOtpApi(params: {
  identifier: string;
  password: string;
  timezone?: string;
  locationLabel?: string;
  deviceModel?: string;
  deviceKey?: string;
}): Promise<
  | {legacyFallback: true}
  | {
      legacyFallback: false;
      requires2fa: true;
      challengeId: string;
      methods: Array<'authenticator' | 'sms' | 'email'>;
      primaryMethod: 'authenticator' | 'sms' | 'email';
      maskedEmail: string;
      emailDestination: string;
      maskedPhone: string;
      initialOtpCode: string | null;
      smsDemoHint: string | null;
      hasRecoveryCodes: boolean;
    }
  | {
      legacyFallback: false;
      requires2fa?: false;
      firebaseEmail: string;
      firebaseSecret: string;
      channel: 'email' | 'phone';
      token: string;
    }
> {
  return postOtpJson('/api/auth/otp/password-login', params);
}

export async function loginWithCodeOtpApi(params: {
  challengeId: string;
  code: string;
}): Promise<{
  verified: true;
  firebaseEmail: string;
  firebaseSecret: string;
  token: string;
  otpAudit: OtpAuditMeta;
}> {
  return postOtpJson('/api/auth/otp/login-with-code', params);
}

export async function checkPhoneAccountApi(params: {
  phone: string;
  purpose: OtpPurpose;
}): Promise<{ok: true; phone: string}> {
  return postOtpJson('/api/auth/otp/check-phone-account', params);
}

export async function reportPhoneOtpAttemptApi(params: {
  phone: string;
  purpose: OtpPurpose;
  success: boolean;
}): Promise<{locked: boolean; remainingAttempts: number; error?: string}> {
  return postOtpJson('/api/auth/otp/phone-attempt', params);
}

export async function resetPasswordWithOtpApi(params: {
  channel: 'email' | 'phone';
  contact: string;
  verificationToken?: string;
  firebaseIdToken?: string;
  newPassword: string;
}): Promise<{ok: true; message: string}> {
  return postOtpJson('/api/auth/otp/reset-password', params);
}

/**
 * Save verified OTP audit record to Cloud Firestore `otpCodes/{id}` (owner-only, hashed code only).
 */
export async function saveVerifiedOtpAuditToFirestore(
  user: User,
  audit: OtpAuditMeta,
): Promise<void> {
  if (!user.uid || !audit.id) return;
  try {
    const safeId = audit.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || `otp_${Date.now()}`;
    const expireDate = new Date(audit.expireAt);
    const validExpireMs = Number.isFinite(expireDate.getTime())
      ? expireDate.getTime()
      : Date.now() + 5 * 60 * 1000;
    await setDoc(doc(db, 'otpCodes', safeId), {
      id: safeId,
      uid: user.uid,
      email: audit.email.slice(0, 120),
      codeHash: audit.codeHash.slice(0, 128),
      purpose: audit.purpose,
      createdAt: serverTimestamp(),
      expireAt: Timestamp.fromMillis(validExpireMs),
    });
  } catch {
    // Non-fatal audit write — never block sign-in if offline or quota limited
  }
}
