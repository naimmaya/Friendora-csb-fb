import {sendEmailJsOtp} from './emailjsOtp';
import {auth} from './firebase';
import type {
  ProfileLockState,
  SecurityCenterOverview,
  TwoFactorMethod,
} from '../types';

const SEC_SESSION_STORAGE_KEY = 'verve_sec_session_id';
const SEC_DEVICE_KEY_STORAGE = 'verve_sec_device_key';

export function getSecuritySessionId(): string {
  try {
    const existing = localStorage.getItem(SEC_SESSION_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,80}$/.test(existing)) return existing;
    const rand =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? `sec_${crypto.randomUUID().replace(/-/g, '')}`
        : `sec_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(SEC_SESSION_STORAGE_KEY, rand);
    return rand;
  } catch {
    return 'sec_browser_session';
  }
}

export function resetSecuritySessionId(): void {
  try {
    localStorage.removeItem(SEC_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getSecurityDeviceKey(): string {
  try {
    const existing = localStorage.getItem(SEC_DEVICE_KEY_STORAGE);
    if (existing && /^[a-zA-Z0-9_-]{8,80}$/.test(existing)) return existing;
    const rand =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? `dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`
        : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(SEC_DEVICE_KEY_STORAGE, rand);
    return rand;
  } catch {
    return 'dev_browser_default';
  }
}

export function getClientTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
}

export function getClientDeviceModelHint(): string {
  const nav = navigator as Navigator & {
    userAgentData?: {platform?: string; mobile?: boolean; brands?: Array<{brand: string}>};
  };
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'Apple iPhone';
  if (/iPad/i.test(ua)) return 'Apple iPad';
  if (/Android/i.test(ua)) {
    const m = ua.match(/Android[^;]*;\s*([^)]+)\)/i);
    if (m?.[1]) return m[1].replace(/\s*Build\/.*$/i, '').trim().slice(0, 48);
    return 'Android Smartphone';
  }
  if (/Macintosh/i.test(ua)) return 'Apple Mac';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (nav.userAgentData?.platform) return `${nav.userAgentData.platform} Device`;
  return 'Web Device';
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in to manage Security Center.');
  const idToken = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${idToken}`,
    'X-Security-Session-Id': getSecuritySessionId(),
    'X-Device-Key': getSecurityDeviceKey(),
    'X-Client-Timezone': getClientTimezone(),
  };
}

async function authedSecurityFetch<T>(
  path: string,
  opts: {method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: Record<string, unknown>} = {},
): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as {error?: string} & T;
  if (!res.ok) {
    throw new Error(data.error || 'Security Center request failed.');
  }
  return data;
}

export async function fetchSecurityOverviewApi(): Promise<SecurityCenterOverview> {
  return authedSecurityFetch<SecurityCenterOverview>('/api/security-center/overview');
}

export interface TriggeredLoginAlert {
  id: number;
  severity: 'warning' | 'critical';
  title: string;
  message: string;
  sendEmailTo: string | null;
  sendPush: boolean;
}

export async function checkInSecuritySessionApi(): Promise<{
  sessionRevoked: boolean;
  reason?: string;
  sessionId?: string;
  triggeredAlerts?: TriggeredLoginAlert[];
  overview?: SecurityCenterOverview;
}> {
  const data = await authedSecurityFetch<{
    sessionRevoked: boolean;
    reason?: string;
    sessionId?: string;
    triggeredAlerts?: TriggeredLoginAlert[];
    overview?: SecurityCenterOverview;
  }>('/api/security-center/session/checkin', {
    method: 'POST',
    body: {
      sessionId: getSecuritySessionId(),
      deviceKey: getSecurityDeviceKey(),
      timezone: getClientTimezone(),
      deviceModel: getClientDeviceModelHint(),
    },
  });

  // Deliver instant browser Push Notification & EmailJS Security Alert if new device/location/IP triggered
  if (data.triggeredAlerts && data.triggeredAlerts.length > 0) {
    for (const alert of data.triggeredAlerts) {
      if (alert.sendPush) {
        triggerBrowserSecurityPush(alert.title, alert.message);
      }
      if (alert.sendEmailTo) {
        void sendEmailJsOtp({
          userEmail: alert.sendEmailTo,
          otpCode: `SECURITY ALERT: ${alert.title}`,
        }).catch(() => {});
      }
    }
  }

  return data;
}

export function triggerBrowserSecurityPush(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      tag: 'verve-security-alert',
    });
  } catch {
    // Ignore browser notification restrictions
  }
}

export async function requestBrowserPushPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function initTotpSetupApi(): Promise<{
  secret: string;
  otpauthUri: string;
  accountLabel: string;
}> {
  return authedSecurityFetch('/api/security-center/2fa/totp/init', {
    method: 'POST',
    body: {},
  });
}

export async function confirmTotpSetupApi(code: string): Promise<{
  ok: true;
  message: string;
  overview: SecurityCenterOverview;
}> {
  return authedSecurityFetch('/api/security-center/2fa/totp/confirm', {
    method: 'POST',
    body: {code},
  });
}

export async function sendChannel2faSetupCodeApi(
  channel: 'email' | 'sms',
  destination: string,
): Promise<{
  challengeId: string;
  channel: 'email' | 'sms';
  destination: string;
  maskedDestination: string;
  otpCode: string;
  expiresInSeconds: number;
}> {
  const res = await authedSecurityFetch<{
    challengeId: string;
    channel: 'email' | 'sms';
    destination: string;
    maskedDestination: string;
    otpCode: string;
    expiresInSeconds: number;
  }>('/api/security-center/2fa/channel/send', {
    method: 'POST',
    body: {channel, destination},
  });

  if (channel === 'email' && res.otpCode) {
    await sendEmailJsOtp({
      userEmail: res.destination,
      otpCode: res.otpCode,
    });
  }

  return res;
}

export async function verifyChannel2faSetupCodeApi(
  challengeId: string,
  code: string,
): Promise<{ok: true; message: string; overview: SecurityCenterOverview}> {
  return authedSecurityFetch('/api/security-center/2fa/channel/verify', {
    method: 'POST',
    body: {challengeId, code},
  });
}

export async function toggle2faMethodApi(params: {
  method?: TwoFactorMethod;
  enabled?: boolean;
  primaryMethod?: TwoFactorMethod;
}): Promise<{ok: true; overview: SecurityCenterOverview}> {
  return authedSecurityFetch('/api/security-center/2fa/toggle', {
    method: 'POST',
    body: params as Record<string, unknown>,
  });
}

export async function sendLogin2faChallengeCodeApi(
  challengeId: string,
  channel: 'email' | 'sms',
): Promise<{
  ok: true;
  channel: 'email' | 'sms';
  destination: string;
  maskedDestination: string;
  otpCode: string;
}> {
  const res = await fetch('/api/security-center/2fa/login-send', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Accept: 'application/json'},
    body: JSON.stringify({challengeId, channel}),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    ok: true;
    channel: 'email' | 'sms';
    destination: string;
    maskedDestination: string;
    otpCode: string;
  };
  if (!res.ok) throw new Error(data.error || 'Could not send 2FA code.');

  if (channel === 'email' && data.otpCode && data.destination) {
    await sendEmailJsOtp({
      userEmail: data.destination,
      otpCode: data.otpCode,
    });
  }
  return data;
}

export async function verifyLogin2faChallengeApi(params: {
  challengeId: string;
  mode: TwoFactorMethod | 'recovery';
  code: string;
}): Promise<{
  verified: true;
  firebaseEmail: string;
  firebaseSecret: string;
  token: string;
}> {
  const res = await fetch('/api/security-center/2fa/login-verify', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Accept: 'application/json'},
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    verified: true;
    firebaseEmail: string;
    firebaseSecret: string;
    token: string;
  };
  if (!res.ok) throw new Error(data.error || 'Invalid 2FA verification code.');
  return data;
}

export async function generateRecoveryCodesApi(): Promise<{
  codes: string[];
  message: string;
  overview: SecurityCenterOverview;
}> {
  return authedSecurityFetch('/api/security-center/recovery-codes/generate', {
    method: 'POST',
    body: {},
  });
}

export async function updateLoginAlertPrefsApi(prefs: {
  alertNewDevice?: boolean;
  alertNewLocation?: boolean;
  alertNewIp?: boolean;
  alertInApp?: boolean;
  alertEmail?: boolean;
  alertPush?: boolean;
}): Promise<{ok: true; overview: SecurityCenterOverview}> {
  return authedSecurityFetch('/api/security-center/alerts/preferences', {
    method: 'PATCH',
    body: prefs as Record<string, unknown>,
  });
}

export async function markAllSecurityAlertsReadApi(): Promise<{
  ok: true;
  overview: SecurityCenterOverview;
}> {
  return authedSecurityFetch('/api/security-center/alerts/read-all', {
    method: 'POST',
    body: {},
  });
}

export async function resolveSecurityAlertApi(
  alertId: number,
): Promise<{ok: true; overview: SecurityCenterOverview}> {
  return authedSecurityFetch(`/api/security-center/alerts/${alertId}/resolve`, {
    method: 'POST',
    body: {},
  });
}

export async function revokeSecuritySessionApi(sessionId: string): Promise<{
  ok: true;
  revokedCurrent: boolean;
  overview: SecurityCenterOverview;
}> {
  return authedSecurityFetch(`/api/security-center/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
}

export async function logoutAllSecuritySessionsApi(includeCurrent: boolean): Promise<{
  ok: true;
  revokedCount: number;
  shouldSignOutCurrent: boolean;
  overview: SecurityCenterOverview;
}> {
  return authedSecurityFetch('/api/security-center/sessions/logout-all', {
    method: 'POST',
    body: {includeCurrent},
  });
}

export async function updatePasswordPolicyApi(
  forceStrongPassword: boolean,
): Promise<{ok: true; overview: SecurityCenterOverview}> {
  return authedSecurityFetch('/api/security-center/password-policy', {
    method: 'PATCH',
    body: {forceStrongPassword},
  });
}

export async function changeSecurityPasswordApi(
  currentPassword: string,
  newPassword: string,
): Promise<{
  ok: boolean;
  mode: 'bridge' | 'firebase_direct';
  message?: string;
  overview?: SecurityCenterOverview;
}> {
  return authedSecurityFetch('/api/security-center/change-password', {
    method: 'POST',
    body: {currentPassword, newPassword},
  });
}

export async function recordFirebasePasswordChangeApi(): Promise<{
  ok: true;
  overview: SecurityCenterOverview;
}> {
  return authedSecurityFetch('/api/security-center/record-password-change', {
    method: 'POST',
    body: {},
  });
}

export async function updateSuspiciousRulesApi(rules: {
  autoLockFailedAttempts?: boolean;
  blockUnknownLocation?: boolean;
}): Promise<{ok: true; overview: SecurityCenterOverview}> {
  return authedSecurityFetch('/api/security-center/suspicious', {
    method: 'PATCH',
    body: rules as Record<string, unknown>,
  });
}

export async function unlockSecurityAccountApi(): Promise<{
  ok: true;
  overview: SecurityCenterOverview;
}> {
  return authedSecurityFetch('/api/security-center/suspicious/unlock', {
    method: 'POST',
    body: {},
  });
}

export async function saveAppLockPinApi(params: {
  pin?: string;
  currentPin?: string;
  enabled?: boolean;
  lockOnOpen?: boolean;
  timeoutMin?: number;
  removePin?: boolean;
}): Promise<{ok: true; overview: SecurityCenterOverview}> {
  return authedSecurityFetch('/api/security-center/app-lock/pin', {
    method: 'POST',
    body: params as Record<string, unknown>,
  });
}

export async function verifyAppLockPinApi(pin: string): Promise<{verified: boolean}> {
  return authedSecurityFetch('/api/security-center/app-lock/verify-pin', {
    method: 'POST',
    body: {pin},
  });
}

function bufferToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBuffer(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64.length / 4) * 4, '=');
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function isPlatformBiometricAvailable(): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    !window.PublicKeyCredential ||
    !PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable
  ) {
    return false;
  }
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function registerWebAuthnBiometricApi(params: {
  uid: string;
  displayName: string;
  emailOrPhone: string;
  label: string;
  deviceType: 'fingerprint' | 'face_id' | 'passkey';
}): Promise<{ok: true; overview: SecurityCenterOverview}> {
  if (typeof window === 'undefined' || !navigator.credentials?.create || !window.PublicKeyCredential) {
    throw new Error(
      'Biometric WebAuthn is not supported in this browser. Use PIN Lock or open on a device with Fingerprint / Face ID.',
    );
  }

  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const userIdBytes = new TextEncoder().encode(params.uid.slice(0, 64));

  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: {
        name: 'Verve Security Vault',
        id: window.location.hostname,
      },
      user: {
        id: userIdBytes,
        name: params.emailOrPhone || params.displayName || params.uid,
        displayName: params.displayName || 'Verve Account',
      },
      pubKeyCredParams: [
        {alg: -7, type: 'public-key'},
        {alg: -257, type: 'public-key'},
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;

  if (!cred) {
    throw new Error('Biometric registration was cancelled.');
  }

  const credentialId = bufferToBase64Url(cred.rawId);
  return authedSecurityFetch('/api/security-center/biometrics/register', {
    method: 'POST',
    body: {
      credentialId,
      label: params.label,
      deviceType: params.deviceType,
    },
  });
}

export async function verifyWebAuthnBiometricUnlock(credentialIds: string[]): Promise<boolean> {
  if (typeof window === 'undefined' || !navigator.credentials?.get || !window.PublicKeyCredential) {
    throw new Error('Biometric unlock is unavailable in this browser. Use your PIN instead.');
  }

  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);

  const allowCredentials: PublicKeyCredentialDescriptor[] = credentialIds
    .filter(Boolean)
    .map((id) => ({
      id: base64UrlToBuffer(id) as unknown as BufferSource,
      type: 'public-key',
    }));

  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId: window.location.hostname,
      userVerification: 'required',
      allowCredentials: allowCredentials.length > 0 ? allowCredentials : undefined,
      timeout: 60000,
    },
  });

  return Boolean(assertion);
}

export async function deleteBiometricCredentialApi(
  id: number,
): Promise<{ok: true; overview: SecurityCenterOverview}> {
  return authedSecurityFetch(`/api/security-center/biometrics/${id}`, {
    method: 'DELETE',
  });
}

export async function addTrustedDeviceApi(payload?: {
  deviceKey?: string;
  deviceName?: string;
  deviceModel?: string;
  os?: string;
  browser?: string;
  ipAddress?: string;
  location?: string;
}): Promise<{ok: true; overview: SecurityCenterOverview}> {
  return authedSecurityFetch('/api/security-center/trusted-devices', {
    method: 'POST',
    body: {
      deviceKey: payload?.deviceKey || getSecurityDeviceKey(),
      deviceModel: payload?.deviceModel || getClientDeviceModelHint(),
      ...(payload || {}),
    },
  });
}

export async function deleteTrustedDeviceApi(
  id: number,
): Promise<{ok: true; overview: SecurityCenterOverview}> {
  return authedSecurityFetch(`/api/security-center/trusted-devices/${id}`, {
    method: 'DELETE',
  });
}

export async function addTrustedLocationApi(payload: {
  label: string;
  locationName: string;
  useCurrentIp?: boolean;
  latitude?: number;
  longitude?: number;
}): Promise<{ok: true; overview: SecurityCenterOverview}> {
  return authedSecurityFetch('/api/security-center/trusted-locations', {
    method: 'POST',
    body: payload as Record<string, unknown>,
  });
}

export async function deleteTrustedLocationApi(
  id: number,
): Promise<{ok: true; overview: SecurityCenterOverview}> {
  return authedSecurityFetch(`/api/security-center/trusted-locations/${id}`, {
    method: 'DELETE',
  });
}

export async function updatePrivacyLockApi(payload: {
  blockProfileScreenshot?: boolean;
  blockPhotoDownload?: boolean;
}): Promise<{ok: true; overview: SecurityCenterOverview}> {
  return authedSecurityFetch('/api/security-center/privacy-lock', {
    method: 'PATCH',
    body: payload as Record<string, unknown>,
  });
}

export async function fetchProfileLockStateApi(uid: string): Promise<ProfileLockState> {
  if (!uid) return {blockProfileScreenshot: false, blockPhotoDownload: false};
  try {
    const res = await fetch(`/api/security-center/profile-lock/${encodeURIComponent(uid)}`, {
      headers: {Accept: 'application/json'},
    });
    if (!res.ok) return {blockProfileScreenshot: false, blockPhotoDownload: false};
    const data = (await res.json()) as Partial<ProfileLockState>;
    return {
      blockProfileScreenshot: Boolean(data.blockProfileScreenshot),
      blockPhotoDownload: Boolean(data.blockPhotoDownload),
    };
  } catch {
    return {blockProfileScreenshot: false, blockPhotoDownload: false};
  }
}

export async function reportProfileScreenshotAttemptApi(
  targetUid: string,
  trigger: string,
): Promise<void> {
  try {
    await authedSecurityFetch('/api/security-center/privacy-lock/report-screenshot', {
      method: 'POST',
      body: {targetUid, trigger},
    });
  } catch {
    // Non-fatal
  }
}

export function measurePasswordStrengthClient(password: string): {
  score: number;
  label: 'Very Weak' | 'Weak' | 'Fair' | 'Strong' | 'Bank-Grade';
  colorClass: string;
  isStrong: boolean;
  checks: Array<{label: string; passed: boolean}>;
} {
  const checks = [
    {label: 'At least 10 characters', passed: password.length >= 10},
    {label: 'Uppercase letter (A-Z)', passed: /[A-Z]/.test(password)},
    {label: 'Lowercase letter (a-z)', passed: /[a-z]/.test(password)},
    {label: 'Number (0-9)', passed: /\d/.test(password)},
    {label: 'Special symbol (!@#$%^&*)', passed: /[^A-Za-z0-9]/.test(password)},
  ];

  let score = 0;
  if (checks[0].passed) score += 25;
  if (checks[1].passed) score += 20;
  if (checks[2].passed) score += 15;
  if (checks[3].passed) score += 20;
  if (checks[4].passed) score += 20;
  if (password.length >= 14 && checks.every((c) => c.passed)) score = 100;
  if (/^(123456|password|qwerty|111111|000000|abcdef)/i.test(password)) {
    score = Math.min(score, 25);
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

  const colorClass =
    score >= 80
      ? 'bg-[#16A34A]'
      : score >= 50
        ? 'bg-[#D97706]'
        : 'bg-[#DC2626]';

  return {
    score: password ? score : 0,
    label,
    colorClass,
    isStrong: checks.every((c) => c.passed) && score >= 80,
    checks,
  };
}
