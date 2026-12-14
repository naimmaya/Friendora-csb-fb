import {useCallback, useEffect, useMemo, useState} from 'react';
import type {FormEvent} from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  CameraOff,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  Fingerprint,
  Globe,
  History,
  ImageOff,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  MessageSquare,
  MonitorSmartphone,
  Plus,
  RefreshCw,
  ScanFace,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
} from 'lucide-react';
import {formatRelativeTime} from '../lib/api';
import {changePasswordReal, formatFirestoreErrorMessage} from '../lib/firebase';
import {
  addTrustedDeviceApi,
  addTrustedLocationApi,
  changeSecurityPasswordApi,
  confirmTotpSetupApi,
  deleteBiometricCredentialApi,
  deleteTrustedDeviceApi,
  deleteTrustedLocationApi,
  fetchSecurityOverviewApi,
  generateRecoveryCodesApi,
  initTotpSetupApi,
  isPlatformBiometricAvailable,
  logoutAllSecuritySessionsApi,
  markAllSecurityAlertsReadApi,
  measurePasswordStrengthClient,
  recordFirebasePasswordChangeApi,
  registerWebAuthnBiometricApi,
  requestBrowserPushPermission,
  resolveSecurityAlertApi,
  revokeSecuritySessionApi,
  saveAppLockPinApi,
  sendChannel2faSetupCodeApi,
  toggle2faMethodApi,
  triggerBrowserSecurityPush,
  unlockSecurityAccountApi,
  updateLoginAlertPrefsApi,
  updatePasswordPolicyApi,
  updatePrivacyLockApi,
  updateSuspiciousRulesApi,
  verifyChannel2faSetupCodeApi,
} from '../lib/securityCenterApi';
import type {SecurityCenterOverview, TwoFactorMethod, UserProfile} from '../types';

type SecurityTab =
  | 'overview'
  | 'two-factor'
  | 'recovery'
  | 'alerts'
  | 'sessions'
  | 'password'
  | 'suspicious'
  | 'app-lock'
  | 'trusted'
  | 'privacy-lock'
  | 'history';

interface SecurityCenterViewProps {
  currentUser: UserProfile;
  initialOverview?: SecurityCenterOverview | null;
  onOverviewChange?: (overview: SecurityCenterOverview) => void;
  onBack: () => void;
  onLockNow?: () => void;
  onForceSignOut: () => void;
}

function ToggleSwitch({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A] disabled:opacity-50 cursor-pointer ${
        checked ? 'bg-[#16A34A]' : 'bg-[#CBD5E1] dark:bg-[#334155]'
      }`}
    >
      <span
        className={`inline-block h-4.5 w-4.5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
          checked ? 'translate-x-5.5' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

function SecurityScoreGauge({
  score,
  riskLevel,
}: {
  score: number;
  riskLevel: 'safe' | 'moderate' | 'risk';
}) {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const dashOffset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    riskLevel === 'safe' ? '#16A34A' : riskLevel === 'moderate' ? '#D97706' : '#DC2626';
  const textColor =
    riskLevel === 'safe'
      ? 'text-[#16A34A] dark:text-[#4ADE80]'
      : riskLevel === 'moderate'
        ? 'text-[#D97706] dark:text-[#FBBF24]'
        : 'text-[#DC2626] dark:text-[#F87171]';

  return (
    <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
      <svg className="w-36 h-36 -rotate-90" viewBox="0 0 128 128" aria-hidden="true">
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="10"
          className="text-[#E5E8EE] dark:text-[#252A34]"
        />
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className="transition-all duration-300"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {riskLevel === 'safe' ? (
          <ShieldCheck className="w-5 h-5 text-[#16A34A] dark:text-[#4ADE80] mb-0.5" />
        ) : riskLevel === 'moderate' ? (
          <Shield className="w-5 h-5 text-[#D97706] dark:text-[#FBBF24] mb-0.5" />
        ) : (
          <ShieldAlert className="w-5 h-5 text-[#DC2626] dark:text-[#F87171] mb-0.5" />
        )}
        <span className={`text-2xl font-display font-extrabold tabular-nums ${textColor}`}>
          {clamped}%
        </span>
        <span className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
          Safe Score
        </span>
      </div>
    </div>
  );
}

const NAV_ITEMS: Array<{
  id: SecurityTab;
  label: string;
  shortLabel: string;
  icon: typeof ShieldCheck;
}> = [
  {id: 'overview', label: 'Security Score', shortLabel: 'Score', icon: ShieldCheck},
  {id: 'two-factor', label: 'Two-Factor (2FA)', shortLabel: '2FA', icon: Smartphone},
  {id: 'recovery', label: 'Recovery Codes', shortLabel: 'Backup Codes', icon: KeyRound},
  {id: 'alerts', label: 'Login Alerts', shortLabel: 'Alerts', icon: Bell},
  {id: 'sessions', label: 'Active Sessions', shortLabel: 'Sessions', icon: MonitorSmartphone},
  {id: 'password', label: 'Password Manager', shortLabel: 'Password', icon: Lock},
  {id: 'suspicious', label: 'Threat Detector', shortLabel: 'Threats', icon: ShieldAlert},
  {id: 'app-lock', label: 'Biometric & App Lock', shortLabel: 'App Lock', icon: Fingerprint},
  {id: 'trusted', label: 'Trusted Devices', shortLabel: 'Trusted', icon: MapPin},
  {id: 'privacy-lock', label: 'Privacy Lock', shortLabel: 'Privacy Lock', icon: CameraOff},
  {id: 'history', label: 'Security History', shortLabel: 'History', icon: History},
];

function formatDateDisplay(iso: string): string {
  if (!iso) return 'Not recorded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SecurityCenterView({
  currentUser,
  initialOverview = null,
  onOverviewChange,
  onBack,
  onLockNow,
  onForceSignOut,
}: SecurityCenterViewProps) {
  const [activeTab, setActiveTab] = useState<SecurityTab>('overview');
  const [overview, setOverview] = useState<SecurityCenterOverview | null>(initialOverview);
  const [loading, setLoading] = useState(!initialOverview);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  // 2FA Authenticator (TOTP) setup state
  const [totpSetup, setTotpSetup] = useState<{
    secret: string;
    otpauthUri: string;
    qrDataUrl: string;
  } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);

  // 2FA Email / SMS setup state
  const [email2faInput, setEmail2faInput] = useState(currentUser.email || '');
  const [email2faChallenge, setEmail2faChallenge] = useState<{
    challengeId: string;
    masked: string;
  } | null>(null);
  const [email2faCode, setEmail2faCode] = useState('');

  const [sms2faInput, setSms2faInput] = useState(currentUser.phone || '');
  const [sms2faChallenge, setSms2faChallenge] = useState<{
    challengeId: string;
    masked: string;
    codePreview: string;
  } | null>(null);
  const [sms2faCode, setSms2faCode] = useState('');

  // Recovery codes newly generated plaintext (shown once!)
  const [generatedCodes, setGeneratedCodes] = useState<string[] | null>(null);
  const [copiedAllCodes, setCopiedAllCodes] = useState(false);

  // Push notification permission state
  const [pushPerm, setPushPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported',
  );

  // Password manager form state
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showPw, setShowPw] = useState(false);

  // App Lock PIN & Biometric state
  const [bioAvailable, setBioAvailable] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [bioLabel, setBioLabel] = useState('');
  const [bioType, setBioType] = useState<'fingerprint' | 'face_id'>('fingerprint');

  // Trusted Locations form state
  const [locLabel, setLocLabel] = useState('Home');
  const [locName, setLocName] = useState('');
  const [locGeoBusy, setLocGeoBusy] = useState(false);

  // History log filters
  const [historyFilter, setHistoryFilter] = useState<
    'all' | 'login' | 'alert' | '2fa' | 'password' | 'device' | 'privacy'
  >('all');
  const [historySearch, setHistorySearch] = useState('');

  const applyOverview = useCallback(
    (next: SecurityCenterOverview) => {
      setOverview(next);
      onOverviewChange?.(next);
    },
    [onOverviewChange],
  );

  const refreshOverview = useCallback(async () => {
    setLoading(true);
    setBannerError(null);
    try {
      const data = await fetchSecurityOverviewApi();
      applyOverview(data);
      if (data.config.email2faAddress) setEmail2faInput(data.config.email2faAddress);
      if (data.config.sms2faPhone) setSms2faInput(data.config.sms2faPhone);
      if (data.currentClient?.location && !locName) setLocName(data.currentClient.location);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to load Security Center.');
    } finally {
      setLoading(false);
    }
  }, [applyOverview, locName]);

  useEffect(() => {
    void refreshOverview();
    isPlatformBiometricAvailable()
      .then(setBioAvailable)
      .catch(() => setBioAvailable(false));
  }, []);

  function notifySuccess(msg: string) {
    setBannerError(null);
    setBannerSuccess(msg);
  }

  function notifyError(err: unknown) {
    setBannerSuccess(null);
    setBannerError(err instanceof Error ? err.message : formatFirestoreErrorMessage(err));
  }

  // ---- 2FA Handlers ----
  async function handleStartTotp() {
    setBusyKey('totp_init');
    setBannerError(null);
    try {
      const res = await initTotpSetupApi();
      const qrDataUrl = await QRCode.toDataURL(res.otpauthUri, {
        width: 220,
        margin: 1,
        color: {dark: '#0F172A', light: '#FFFFFF'},
      });
      setTotpSetup({secret: res.secret, otpauthUri: res.otpauthUri, qrDataUrl});
      setTotpCode('');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleConfirmTotp(e: FormEvent) {
    e.preventDefault();
    setBusyKey('totp_confirm');
    try {
      const res = await confirmTotpSetupApi(totpCode);
      applyOverview(res.overview);
      setTotpSetup(null);
      setTotpCode('');
      notifySuccess(res.message);
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSendChannel2fa(channel: 'email' | 'sms') {
    const dest = channel === 'email' ? email2faInput.trim() : sms2faInput.trim();
    if (!dest) {
      notifyError(
        channel === 'email'
          ? 'Enter your Gmail / email address first.'
          : 'Enter your phone number (with country code) first.',
      );
      return;
    }
    setBusyKey(`send_2fa_${channel}`);
    try {
      const res = await sendChannel2faSetupCodeApi(channel, dest);
      if (channel === 'email') {
        setEmail2faChallenge({challengeId: res.challengeId, masked: res.maskedDestination});
        setEmail2faCode('');
        notifySuccess(`6-digit verification code sent to ${res.maskedDestination} via EmailJS.`);
      } else {
        setSms2faChallenge({
          challengeId: res.challengeId,
          masked: res.maskedDestination,
          codePreview: res.otpCode,
        });
        setSms2faCode('');
        notifySuccess(`SMS verification challenge ready for ${res.maskedDestination}.`);
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleVerifyChannel2fa(channel: 'email' | 'sms', e: FormEvent) {
    e.preventDefault();
    const challengeId =
      channel === 'email' ? email2faChallenge?.challengeId : sms2faChallenge?.challengeId;
    const code = channel === 'email' ? email2faCode : sms2faCode;
    if (!challengeId) return;
    setBusyKey(`verify_2fa_${channel}`);
    try {
      const res = await verifyChannel2faSetupCodeApi(challengeId, code);
      applyOverview(res.overview);
      if (channel === 'email') {
        setEmail2faChallenge(null);
        setEmail2faCode('');
      } else {
        setSms2faChallenge(null);
        setSms2faCode('');
      }
      notifySuccess(res.message);
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggle2fa(params: {
    method?: TwoFactorMethod;
    enabled?: boolean;
    primaryMethod?: TwoFactorMethod;
  }) {
    setBusyKey('toggle_2fa');
    try {
      const res = await toggle2faMethodApi(params);
      applyOverview(res.overview);
      notifySuccess('Two-Factor Authentication settings updated.');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyKey(null);
    }
  }

  // ---- Recovery Codes Handlers ----
  async function handleGenerateRecoveryCodes() {
    setBusyKey('gen_codes');
    try {
      const res = await generateRecoveryCodesApi();
      applyOverview(res.overview);
      setGeneratedCodes(res.codes);
      notifySuccess(res.message);
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyKey(null);
    }
  }

  function handleDownloadRecoveryCodes() {
    if (!generatedCodes) return;
    const content = [
      'VERVE BANK-LEVEL SECURITY — 10 BACKUP RECOVERY CODES',
      `Account: ${currentUser.name} (${currentUser.email || currentUser.phone || currentUser.uid})`,
      `Generated: ${new Date().toISOString()}`,
      '',
      'Each code can be used ONCE if you lose access to your 2FA Authenticator/Phone/Email:',
      '',
      ...generatedCodes.map((c, idx) => `${String(idx + 1).padStart(2, '0')}. ${c}`),
    ].join('\n');
    const blob = new Blob([content], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'verve-recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  // ---- Login Alerts Handlers ----
  async function handleUpdateAlertPref(
    patch: Parameters<typeof updateLoginAlertPrefsApi>[0],
  ) {
    setBusyKey('alert_prefs');
    try {
      const res = await updateLoginAlertPrefsApi(patch);
      applyOverview(res.overview);
      notifySuccess('Login alert preferences saved.');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleEnablePushAlerts() {
    const result = await requestBrowserPushPermission();
    setPushPerm(result);
    if (result === 'granted') {
      await handleUpdateAlertPref({alertPush: true});
      triggerBrowserSecurityPush(
        'Verve Security Push Alerts Active',
        'You will be notified instantly on unrecognized logins or threats.',
      );
    } else if (result === 'denied') {
      notifyError('Browser notifications are blocked. Allow notifications in browser site settings.');
    }
  }

  // ---- Sessions Handlers ----
  async function handleRevokeSession(sessionId: string) {
    setBusyKey(`sess_${sessionId}`);
    try {
      const res = await revokeSecuritySessionApi(sessionId);
      applyOverview(res.overview);
      if (res.revokedCurrent) {
        onForceSignOut();
        return;
      }
      notifySuccess('Device session signed out remotely.');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleLogoutAllSessions(includeCurrent: boolean) {
    setBusyKey(includeCurrent ? 'logout_all_inc' : 'logout_all_others');
    try {
      const res = await logoutAllSecuritySessionsApi(includeCurrent);
      applyOverview(res.overview);
      if (res.shouldSignOutCurrent) {
        onForceSignOut();
        return;
      }
      notifySuccess(`Signed out ${res.revokedCount} other active device(s).`);
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyKey(null);
    }
  }

  // ---- Password Manager Handlers ----
  const pwStrength = useMemo(() => measurePasswordStrengthClient(newPw), [newPw]);

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (!curPw || !newPw) {
      notifyError('Fill in both your current password and new password.');
      return;
    }
    if (newPw !== confirmPw) {
      notifyError('New password and confirmation do not match.');
      return;
    }
    if (overview?.config.forceStrongPassword && !pwStrength.isStrong) {
      notifyError(
        'Force Strong Password is active. Meet all 5 strength requirements before saving.',
      );
      return;
    }
    setBusyKey('change_pw');
    try {
      const res = await changeSecurityPasswordApi(curPw, newPw);
      if (res.ok && res.overview) {
        applyOverview(res.overview);
        setCurPw('');
        setNewPw('');
        setConfirmPw('');
        notifySuccess(res.message || 'Password updated securely.');
      } else if (res.mode === 'firebase_direct') {
        await changePasswordReal(curPw, newPw);
        const rec = await recordFirebasePasswordChangeApi();
        applyOverview(rec.overview);
        setCurPw('');
        setNewPw('');
        setConfirmPw('');
        notifySuccess('Password updated securely and logged in Security History.');
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyKey(null);
    }
  }

  // ---- App Lock PIN & Biometrics ----
  async function handleSavePin(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{4,6}$/.test(pinInput)) {
      notifyError('PIN must be 4 to 6 numbers (e.g. 4829).');
      return;
    }
    if (pinInput !== pinConfirm) {
      notifyError('PIN and Confirm PIN do not match.');
      return;
    }
    setBusyKey('save_pin');
    try {
      const res = await saveAppLockPinApi({
        pin: pinInput,
        currentPin: currentPinInput || undefined,
        enabled: true,
        lockOnOpen: true,
      });
      applyOverview(res.overview);
      setPinInput('');
      setPinConfirm('');
      setCurrentPinInput('');
      notifySuccess('App Lock PIN saved and activated.');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRegisterBiometric() {
    if (!currentUser.uid) return;
    setBusyKey('reg_bio');
    try {
      const res = await registerWebAuthnBiometricApi({
        uid: currentUser.uid,
        displayName: currentUser.name,
        emailOrPhone: currentUser.email || currentUser.phone || currentUser.uid,
        label:
          bioLabel.trim() ||
          `${bioType === 'face_id' ? 'Face ID' : 'Fingerprint'} · ${overview?.currentClient?.deviceModel || 'This Device'}`,
        deviceType: bioType,
      });
      applyOverview(res.overview);
      setBioLabel('');
      notifySuccess('Biometric App Lock registered on this device.');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyKey(null);
    }
  }

  // ---- Trusted Devices & Locations ----
  async function handleTrustCurrentDevice() {
    setBusyKey('trust_dev');
    try {
      const res = await addTrustedDeviceApi();
      applyOverview(res.overview);
      notifySuccess('This device is now marked as Trusted.');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAddTrustedLocation(e: FormEvent) {
    e.preventDefault();
    if (!locName.trim()) {
      notifyError('Enter a city or home location name.');
      return;
    }
    setBusyKey('add_loc');
    try {
      const res = await addTrustedLocationApi({
        label: locLabel.trim() || 'Home',
        locationName: locName.trim(),
        useCurrentIp: true,
      });
      applyOverview(res.overview);
      notifySuccess(`"${locLabel.trim() || 'Home'}" marked as a Trusted Location.`);
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyKey(null);
    }
  }

  function handleDetectGpsLocation() {
    if (!navigator.geolocation) {
      notifyError('Geolocation is not supported in this browser.');
      return;
    }
    setLocGeoBusy(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const lat = Number(pos.coords.latitude.toFixed(4));
          const lng = Number(pos.coords.longitude.toFixed(4));
          const labelCity = overview?.currentClient?.location || `GPS (${lat}, ${lng})`;
          const res = await addTrustedLocationApi({
            label: locLabel.trim() || 'Home (GPS)',
            locationName: labelCity,
            useCurrentIp: true,
            latitude: lat,
            longitude: lng,
          });
          applyOverview(res.overview);
          notifySuccess(`Current GPS location (${labelCity}) saved as Trusted.`);
        } catch (err) {
          notifyError(err);
        } finally {
          setLocGeoBusy(false);
        }
      },
      () => {
        setLocGeoBusy(false);
        notifyError('Location permission denied. You can still type your Home city above and save.');
      },
      {timeout: 10000},
    );
  }

  // Filtered security history log
  const filteredHistory = useMemo(() => {
    if (!overview) return [];
    const q = historySearch.trim().toLowerCase();
    return overview.history.filter((item) => {
      if (historyFilter !== 'all' && item.category !== historyFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.details.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        item.ipAddress.toLowerCase().includes(q) ||
        item.deviceName.toLowerCase().includes(q)
      );
    });
  }, [overview, historyFilter, historySearch]);

  const activeThreatsCount = useMemo(() => {
    if (!overview) return 0;
    return overview.alerts.filter((a) => !a.resolved && a.severity !== 'info').length;
  }, [overview]);

  if (loading && !overview) {
    return (
      <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-10 text-center space-y-3">
        <Loader2 className="w-7 h-7 animate-spin text-[#16A34A] mx-auto" />
        <p className="text-sm font-medium text-[#64748B] dark:text-[#94A3B8]">
          Loading Bank-Level Security Center...
        </p>
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-8 text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-[#DC2626] mx-auto" />
        <p className="text-sm text-[#DC2626] dark:text-[#F87171]">
          {bannerError || 'Could not load Security Center.'}
        </p>
        <button
          type="button"
          onClick={() => void refreshOverview()}
          className="px-4 h-10 rounded-xl bg-[#1877F2] text-white text-sm font-semibold cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const {config} = overview;

  return (
    <div className="space-y-4 pb-8">
      {/* Top Banking-Grade Header */}
      <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="w-10 h-10 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342] text-[#0F172A] dark:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <span
            className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
              overview.riskLevel === 'safe'
                ? 'bg-[#DCFCE7] dark:bg-[#14532D]/40 text-[#16A34A] dark:text-[#4ADE80]'
                : overview.riskLevel === 'moderate'
                  ? 'bg-[#FEF3C7] dark:bg-[#78350F]/40 text-[#D97706] dark:text-[#FBBF24]'
                  : 'bg-[#FEE2E2] dark:bg-[#7F1D1D]/40 text-[#DC2626] dark:text-[#F87171]'
            }`}
          >
            {overview.riskLevel === 'risk' ? (
              <ShieldAlert className="w-6 h-6" />
            ) : (
              <ShieldCheck className="w-6 h-6" />
            )}
          </span>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-display font-extrabold tracking-tight text-[#0F172A] dark:text-white truncate">
              Security Center
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] dark:text-[#94A3B8] tabular-nums">
              <span
                className={`font-semibold ${
                  overview.riskLevel === 'safe'
                    ? 'text-[#16A34A] dark:text-[#4ADE80]'
                    : overview.riskLevel === 'moderate'
                      ? 'text-[#D97706] dark:text-[#FBBF24]'
                      : 'text-[#DC2626] dark:text-[#F87171]'
                }`}
              >
                {overview.score}% Safe · {overview.gradeLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span>{overview.sessions.length} active device(s)</span>
              {activeThreatsCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[#DC2626] dark:text-[#F87171]">
                    {activeThreatsCount} unresolved alert(s)
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {config.appLockEnabled && onLockNow && (
            <button
              type="button"
              onClick={onLockNow}
              className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-xl bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs font-semibold whitespace-nowrap hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Lock App Now</span>
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void refreshOverview()}
            aria-label="Refresh security status"
            className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342] text-[#0F172A] dark:text-white text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Feedback Banners */}
      {bannerError && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-[#FEF2F2] dark:bg-[#3B181A] border border-[#FECACA] dark:border-[#7F1D1D] text-xs sm:text-sm text-[#B91C1C] dark:text-[#FCA5A5]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1">{bannerError}</span>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {bannerSuccess && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-[#F0FDF4] dark:bg-[#14532D]/30 border border-[#BBF7D0] dark:border-[#166534] text-xs sm:text-sm text-[#15803D] dark:text-[#86EFAC]">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1">{bannerSuccess}</span>
          <button
            type="button"
            onClick={() => setBannerSuccess(null)}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Critical Account Lock Warning Banner */}
      {config.isAccountLocked && (
        <div className="p-4 rounded-2xl bg-[#FEF2F2] dark:bg-[#3B181A] border border-[#FCA5A5] dark:border-[#991B1B] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-[#DC2626] dark:text-[#F87171] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-[#991B1B] dark:text-[#FCA5A5]">
                Account Password Login Locked (3 Wrong Attempts Detected)
              </p>
              <p className="text-xs text-[#B91C1C] dark:text-[#FECACA]">
                Auto-lock is protecting your ID until{' '}
                {config.accountLockedUntil ? formatDateDisplay(config.accountLockedUntil) : 'cooldown expires'}.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busyKey === 'unlock_acc'}
            onClick={async () => {
              setBusyKey('unlock_acc');
              try {
                const res = await unlockSecurityAccountApi();
                applyOverview(res.overview);
                notifySuccess('Account lock cleared and failed attempt counter reset.');
              } catch (err) {
                notifyError(err);
              } finally {
                setBusyKey(null);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            <Unlock className="w-3.5 h-3.5" />
            <span>Unlock Now</span>
          </button>
        </div>
      )}

      {/* Mobile Horizontal Navigation Tabs */}
      <div className="md:hidden flex items-center gap-1.5 overflow-x-auto pb-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 h-10 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] border-transparent'
                  : 'bg-white dark:bg-[#16191F] text-[#475569] dark:text-[#CBD5E1] border-[#E5E8EE] dark:border-[#252A34]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Main 2-Column Bank Security Workspace */}
      <div className="grid grid-cols-1 md:grid-cols-[248px_minmax(0,1fr)] gap-4 items-start">
        {/* Desktop Sidebar */}
        <aside className="hidden md:block bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-2 space-y-0.5 sticky top-20">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const showDot =
              (item.id === 'alerts' && overview.unreadAlertsCount > 0) ||
              (item.id === 'suspicious' && config.isAccountLocked);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 text-left text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80] font-semibold'
                    : 'text-[#334155] dark:text-[#CBD5E1] hover:bg-[#F4F6F9] dark:hover:bg-[#1E222B]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {showDot && (
                  <span className="text-[11px] font-bold text-[#DC2626] dark:text-[#F87171] tabular-nums">
                    {item.id === 'alerts' ? overview.unreadAlertsCount : '!'}
                  </span>
                )}
              </button>
            );
          })}
        </aside>

        {/* Active Panel Viewport */}
        <section className="min-w-0 space-y-4">
          {/* =============================================================== */}
          {/* 1. SECURITY SCORE & CHECKLIST OVERVIEW                         */}
          {/* =============================================================== */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              {/* Score Hero Panel */}
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row items-center gap-6">
                <SecurityScoreGauge score={overview.score} riskLevel={overview.riskLevel} />
                <div className="flex-1 min-w-0 space-y-2.5 text-center sm:text-left">
                  <p className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                    Real-Time Account Protection Audit
                  </p>
                  <h2 className="text-xl sm:text-2xl font-display font-bold text-[#0F172A] dark:text-white">
                    {overview.gradeLabel}
                  </h2>
                  <p className="text-sm text-[#475569] dark:text-[#94A3B8] leading-relaxed">
                    {overview.remainingCount === 0
                      ? 'Every bank-level defense is enabled and verified on your account.'
                      : `Your ID is ${overview.score}% protected. Complete the ${overview.remainingCount} remaining security check(s) below to reach 100% bank-grade protection.`}
                  </p>

                  {/* 4 Key Metrics Strip (unboxed hairline grid) */}
                  <div className="pt-3 border-t border-[#E5E8EE] dark:border-[#252A34] grid grid-cols-2 sm:grid-cols-4 gap-3 text-left tabular-nums">
                    <div>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">2FA Status</p>
                      <p
                        className={`text-sm font-bold ${
                          config.twoFaEnabled
                            ? 'text-[#16A34A] dark:text-[#4ADE80]'
                            : 'text-[#DC2626] dark:text-[#F87171]'
                        }`}
                      >
                        {config.twoFaEnabled ? 'Protected' : 'Off'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Backup Codes</p>
                      <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                        {overview.recoveryCodes.remaining}/{overview.recoveryCodes.total || 10}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Active Devices</p>
                      <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                        {overview.sessions.length}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">App Lock</p>
                      <p
                        className={`text-sm font-bold ${
                          config.appLockEnabled
                            ? 'text-[#16A34A] dark:text-[#4ADE80]'
                            : 'text-[#D97706] dark:text-[#FBBF24]'
                        }`}
                      >
                        {config.appLockEnabled ? 'Locked' : 'Off'}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Actionable Checklist ("What's Completed & What's Remaining") */}
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E5E8EE] dark:border-[#252A34] flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display font-bold text-base text-[#0F172A] dark:text-white">
                      Security Checklist ({overview.checklist.filter((c) => c.completed).length}/
                      {overview.checklist.length} Complete)
                    </h3>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Click any remaining item to configure it immediately
                    </p>
                  </div>
                  <span className="text-xs font-mono font-semibold text-[#16A34A] dark:text-[#4ADE80] tabular-nums">
                    {overview.score}/100 pts
                  </span>
                </div>

                <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
                  {overview.checklist.map((item) => (
                    <div
                      key={item.id}
                      className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[#F8FAFC] dark:hover:bg-[#1B1F28] transition-colors"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        {item.completed ? (
                          <CheckCircle2 className="w-5 h-5 text-[#16A34A] dark:text-[#4ADE80] shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-5 h-5 text-[#DC2626] dark:text-[#F87171] shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                            {item.title}{' '}
                            <span className="font-mono text-xs font-normal text-[#64748B] dark:text-[#94A3B8]">
                              (+{item.points}%)
                            </span>
                          </p>
                          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                            {item.description}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab(item.tab as SecurityTab)}
                        className={`inline-flex items-center gap-1 px-3 h-8 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          item.completed
                            ? 'text-[#15803D] dark:text-[#4ADE80] hover:bg-[#DCFCE7]/50 dark:hover:bg-[#14532D]/30'
                            : 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
                        }`}
                      >
                        <span>{item.completed ? 'Manage' : item.actionLabel}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 2. TWO-FACTOR AUTHENTICATION (AUTHENTICATOR + SMS + EMAIL OTP)  */}
          {/* =============================================================== */}
          {activeTab === 'two-factor' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                      Two-Factor Authentication (2FA)
                    </h2>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                      Protect your ID with Authenticator App, SMS OTP, and Email OTP. Required automatically on password sign-in.
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                      config.twoFaEnabled
                        ? 'text-[#16A34A] dark:text-[#4ADE80]'
                        : 'text-[#DC2626] dark:text-[#F87171]'
                    }`}
                  >
                    {config.twoFaEnabled ? (
                      <ShieldCheck className="w-4 h-4" />
                    ) : (
                      <ShieldAlert className="w-4 h-4" />
                    )}
                    <span>{config.twoFaEnabled ? '2FA Active' : '2FA Disabled'}</span>
                  </span>
                </div>

                {/* Option A: Authenticator App (TOTP) */}
                <div className="pt-4 border-t border-[#E5E8EE] dark:border-[#252A34] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <Smartphone className="w-5 h-5 text-[#16A34A] dark:text-[#4ADE80] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                          1. Authenticator App (Google Authenticator / Authy)
                        </p>
                        <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                          Strongest bank-grade option — generates offline 6-digit TOTP codes every 30 seconds.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {config.totpEnabled ? (
                        <>
                          {config.twoFaPrimary !== 'authenticator' && (
                            <button
                              type="button"
                              disabled={busyKey === 'toggle_2fa'}
                              onClick={() => handleToggle2fa({primaryMethod: 'authenticator'})}
                              className="px-3 h-9 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] text-xs font-semibold text-[#0F172A] dark:text-white cursor-pointer"
                            >
                              Set Primary
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyKey === 'toggle_2fa'}
                            onClick={() =>
                              handleToggle2fa({method: 'authenticator', enabled: false})
                            }
                            className="px-3 h-9 rounded-xl border border-[#FCA5A5] dark:border-[#7F1D1D] text-xs font-semibold text-[#DC2626] dark:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#3B181A] cursor-pointer"
                          >
                            Disable
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={busyKey === 'totp_init'}
                          onClick={handleStartTotp}
                          className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold cursor-pointer"
                        >
                          {busyKey === 'totp_init' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Setup Authenticator</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {config.totpEnabled && (
                    <p className="text-xs font-medium text-[#15803D] dark:text-[#4ADE80] pl-8">
                      Active{config.twoFaPrimary === 'authenticator' ? ' · Primary 2FA method' : ''}
                    </p>
                  )}

                  {totpSetup && (
                    <div className="mt-3 p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#E5E8EE] dark:border-[#262C3A] flex flex-col sm:flex-row items-center gap-5">
                      <img
                        src={totpSetup.qrDataUrl}
                        alt="Authenticator App QR Code"
                        className="w-44 h-44 rounded-xl bg-white p-2 border border-[#E5E8EE] shrink-0"
                      />
                      <form onSubmit={handleConfirmTotp} className="flex-1 min-w-0 space-y-3 w-full">
                        <div>
                          <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                            Scan QR Code in Google Authenticator or Authy
                          </p>
                          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                            Or enter this secret setup key manually:
                          </p>
                          <div className="mt-1.5 flex items-center gap-2">
                            <code className="flex-1 px-3 py-1.5 rounded-lg bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] font-mono text-xs text-[#0F172A] dark:text-[#E2E8F0] truncate">
                              {totpSetup.secret}
                            </code>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(totpSetup.secret);
                                setCopiedSecret(true);
                                setTimeout(() => setCopiedSecret(false), 2000);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-[#E5E8EE] dark:bg-[#232732] text-xs font-semibold text-[#0F172A] dark:text-white cursor-pointer"
                            >
                              {copiedSecret ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={totpCode}
                            onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="Enter 6-digit app code"
                            className="flex-1 h-10 px-3 rounded-xl bg-white dark:bg-[#16191F] border border-[#CBD5E1] dark:border-[#334155] font-mono text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#16A34A]"
                          />
                          <button
                            type="submit"
                            disabled={totpCode.length !== 6 || busyKey === 'totp_confirm'}
                            className="px-4 h-10 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            {busyKey === 'totp_confirm' ? 'Verifying...' : 'Verify & Enable'}
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </div>

                {/* Option B: Email OTP 2FA */}
                <div className="pt-4 border-t border-[#E5E8EE] dark:border-[#252A34] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <Mail className="w-5 h-5 text-[#1877F2] dark:text-[#60A5FA] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                          2. Email OTP Verification
                        </p>
                        <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                          Receive a real 6-digit login code at your email inbox via EmailJS.
                        </p>
                      </div>
                    </div>

                    {config.email2faEnabled && (
                      <div className="flex items-center gap-2">
                        {config.twoFaPrimary !== 'email' && (
                          <button
                            type="button"
                            disabled={busyKey === 'toggle_2fa'}
                            onClick={() => handleToggle2fa({primaryMethod: 'email'})}
                            className="px-3 h-9 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] text-xs font-semibold text-[#0F172A] dark:text-white cursor-pointer"
                          >
                            Set Primary
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyKey === 'toggle_2fa'}
                          onClick={() => handleToggle2fa({method: 'email', enabled: false})}
                          className="px-3 h-9 rounded-xl border border-[#FCA5A5] dark:border-[#7F1D1D] text-xs font-semibold text-[#DC2626] dark:text-[#F87171] cursor-pointer"
                        >
                          Disable
                        </button>
                      </div>
                    )}
                  </div>

                  {config.email2faEnabled ? (
                    <p className="text-xs font-medium text-[#15803D] dark:text-[#4ADE80] pl-8">
                      Active on {config.email2faAddress}
                      {config.twoFaPrimary === 'email' ? ' · Primary 2FA method' : ''}
                    </p>
                  ) : (
                    <div className="pl-0 sm:pl-8 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="email"
                          value={email2faInput}
                          onChange={(e) => setEmail2faInput(e.target.value)}
                          placeholder="yourname@gmail.com"
                          className="flex-1 min-w-[200px] h-10 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white"
                        />
                        <button
                          type="button"
                          disabled={busyKey === 'send_2fa_email'}
                          onClick={() => void handleSendChannel2fa('email')}
                          className="px-4 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                        >
                          {busyKey === 'send_2fa_email' ? 'Sending...' : 'Send Email Code'}
                        </button>
                      </div>
                      {email2faChallenge && (
                        <form
                          onSubmit={(e) => void handleVerifyChannel2fa('email', e)}
                          className="flex items-center gap-2"
                        >
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={email2faCode}
                            onChange={(e) =>
                              setEmail2faCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                            }
                            placeholder={`6-digit code sent to ${email2faChallenge.masked}`}
                            className="flex-1 h-10 px-3 rounded-xl bg-white dark:bg-[#16191F] border border-[#1877F2] font-mono text-sm text-[#0F172A] dark:text-white"
                          />
                          <button
                            type="submit"
                            disabled={email2faCode.length !== 6 || busyKey === 'verify_2fa_email'}
                            className="px-4 h-10 rounded-xl bg-[#16A34A] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            Verify Email 2FA
                          </button>
                        </form>
                      )}
                    </div>
                  )}
                </div>

                {/* Option C: SMS OTP 2FA */}
                <div className="pt-4 border-t border-[#E5E8EE] dark:border-[#252A34] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <MessageSquare className="w-5 h-5 text-[#7C3AED] dark:text-[#A78BFA] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                          3. SMS OTP Verification
                        </p>
                        <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                          Verify sign-ins with a 6-digit SMS one-time passcode to your registered mobile number.
                        </p>
                      </div>
                    </div>

                    {config.sms2faEnabled && (
                      <div className="flex items-center gap-2">
                        {config.twoFaPrimary !== 'sms' && (
                          <button
                            type="button"
                            disabled={busyKey === 'toggle_2fa'}
                            onClick={() => handleToggle2fa({primaryMethod: 'sms'})}
                            className="px-3 h-9 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] text-xs font-semibold text-[#0F172A] dark:text-white cursor-pointer"
                          >
                            Set Primary
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyKey === 'toggle_2fa'}
                          onClick={() => handleToggle2fa({method: 'sms', enabled: false})}
                          className="px-3 h-9 rounded-xl border border-[#FCA5A5] dark:border-[#7F1D1D] text-xs font-semibold text-[#DC2626] dark:text-[#F87171] cursor-pointer"
                        >
                          Disable
                        </button>
                      </div>
                    )}
                  </div>

                  {config.sms2faEnabled ? (
                    <p className="text-xs font-medium text-[#15803D] dark:text-[#4ADE80] pl-8">
                      Active on {config.sms2faPhone}
                      {config.twoFaPrimary === 'sms' ? ' · Primary 2FA method' : ''}
                    </p>
                  ) : (
                    <div className="pl-0 sm:pl-8 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="tel"
                          value={sms2faInput}
                          onChange={(e) => setSms2faInput(e.target.value)}
                          placeholder="+8801712345678"
                          className="flex-1 min-w-[200px] h-10 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white"
                        />
                        <button
                          type="button"
                          disabled={busyKey === 'send_2fa_sms'}
                          onClick={() => void handleSendChannel2fa('sms')}
                          className="px-4 h-10 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                        >
                          {busyKey === 'send_2fa_sms' ? 'Generating...' : 'Send SMS Code'}
                        </button>
                      </div>
                      {sms2faChallenge && (
                        <div className="space-y-2">
                          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                            Verification code for {sms2faChallenge.masked}:{' '}
                            <span className="font-mono font-bold text-[#0F172A] dark:text-white">
                              {sms2faChallenge.codePreview}
                            </span>
                          </p>
                          <form
                            onSubmit={(e) => void handleVerifyChannel2fa('sms', e)}
                            className="flex items-center gap-2"
                          >
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={sms2faCode}
                              onChange={(e) =>
                                setSms2faCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                              }
                              placeholder="Enter 6-digit SMS code"
                              className="flex-1 h-10 px-3 rounded-xl bg-white dark:bg-[#16191F] border border-[#7C3AED] font-mono text-sm text-[#0F172A] dark:text-white"
                            />
                            <button
                              type="submit"
                              disabled={sms2faCode.length !== 6 || busyKey === 'verify_2fa_sms'}
                              className="px-4 h-10 rounded-xl bg-[#16A34A] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                            >
                              Verify SMS 2FA
                            </button>
                          </form>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 3. RECOVERY CODES (10 SINGLE-USE BACKUP CODES)                  */}
          {/* =============================================================== */}
          {activeTab === 'recovery' && (
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                    10 Backup Recovery Codes
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    If you ever lose your Authenticator phone or cannot receive 2FA codes, sign in using one of these 10 single-use backup codes.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyKey === 'gen_codes'}
                  onClick={handleGenerateRecoveryCodes}
                  className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  {busyKey === 'gen_codes' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <KeyRound className="w-4 h-4" />
                  )}
                  <span>
                    {overview.recoveryCodes.total > 0
                      ? 'Regenerate 10 New Codes'
                      : 'Generate 10 Backup Codes'}
                  </span>
                </button>
              </div>

              <div className="py-3 border-y border-[#E5E8EE] dark:border-[#252A34] flex flex-wrap items-center justify-between gap-3 text-sm tabular-nums">
                <span className="text-[#475569] dark:text-[#CBD5E1]">
                  Unused recovery codes stored securely (salted hash) in database:
                </span>
                <span
                  className={`font-mono font-bold ${
                    overview.recoveryCodes.remaining > 0
                      ? 'text-[#16A34A] dark:text-[#4ADE80]'
                      : 'text-[#DC2626] dark:text-[#F87171]'
                  }`}
                >
                  {overview.recoveryCodes.remaining} of {overview.recoveryCodes.total || 10} remaining
                </span>
              </div>

              {generatedCodes ? (
                <div className="space-y-4">
                  <div className="p-3 rounded-xl bg-[#FEF3C7] dark:bg-[#78350F]/30 border border-[#FCD34D] dark:border-[#92400E] text-xs text-[#92400E] dark:text-[#FDE68A]">
                    Save these 10 codes now. For bank-grade security, only hashed versions stay in our database—you won&apos;t be able to view these exact codes again once you leave this page.
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    {generatedCodes.map((code, i) => (
                      <div
                        key={code}
                        className="px-3 py-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#CBD5E1] dark:border-[#334155] text-center font-mono text-sm font-bold text-[#0F172A] dark:text-white tabular-nums"
                      >
                        <span className="text-[10px] text-[#94A3B8] mr-1.5">
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        {code}
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(generatedCodes.join('\n'));
                        setCopiedAllCodes(true);
                        setTimeout(() => setCopiedAllCodes(false), 2200);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342] text-xs font-semibold text-[#0F172A] dark:text-white cursor-pointer"
                    >
                      {copiedAllCodes ? (
                        <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedAllCodes ? 'Copied All 10 Codes' : 'Copy All Codes'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadRecoveryCodes}
                      className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-semibold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download .TXT File</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-6 text-center space-y-2 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#E5E8EE] dark:border-[#262C3A]">
                  <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                    {overview.recoveryCodes.remaining > 0
                      ? `${overview.recoveryCodes.remaining} active backup codes are encrypted in your vault`
                      : 'No backup recovery codes generated yet'}
                  </p>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    Click the button above to generate a fresh set of 10 single-use recovery codes.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* =============================================================== */}
          {/* 4. LOGIN ALERTS (NEW DEVICE, LOCATION, IP + IN-APP/EMAIL/PUSH)  */}
          {/* =============================================================== */}
          {activeTab === 'alerts' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                    Instant Login Alerts
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    Get alerted immediately when your account is accessed from a new device, location, or IP address.
                  </p>
                </div>

                <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
                  {[
                    {
                      key: 'alertNewDevice' as const,
                      title: 'Alert on New Device Login',
                      desc: 'Instant warning whenever an unrecognized phone, tablet, or browser signs in.',
                      value: config.alertNewDevice,
                    },
                    {
                      key: 'alertNewLocation' as const,
                      title: 'Alert on New Location',
                      desc: 'Notify immediately if a login comes from a new city or region.',
                      value: config.alertNewLocation,
                    },
                    {
                      key: 'alertNewIp' as const,
                      title: 'Alert on New IP Address',
                      desc: 'Track network changes and alert on unfamiliar IP addresses.',
                      value: config.alertNewIp,
                    },
                    {
                      key: 'alertInApp' as const,
                      title: 'In-App Instant Notification Banner',
                      desc: 'Show live security alerts directly inside the app.',
                      value: config.alertInApp,
                    },
                    {
                      key: 'alertEmail' as const,
                      title: 'Email Security Alerts',
                      desc: `Dispatch email warning alerts to ${currentUser.email || 'your account email'}.`,
                      value: config.alertEmail,
                    },
                  ].map((row) => (
                    <div key={row.key} className="py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                          {row.title}
                        </p>
                        <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{row.desc}</p>
                      </div>
                      <ToggleSwitch
                        checked={row.value}
                        disabled={busyKey === 'alert_prefs'}
                        label={row.title}
                        onChange={(next) => void handleUpdateAlertPref({[row.key]: next})}
                      />
                    </div>
                  ))}

                  {/* Browser Push Alerts Row */}
                  <div className="py-3.5 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                        Browser / Device Push Alerts
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                        Permission status: <strong className="capitalize">{pushPerm}</strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      {pushPerm !== 'granted' && pushPerm !== 'unsupported' && (
                        <button
                          type="button"
                          onClick={() => void handleEnablePushAlerts()}
                          className="px-3 h-8 rounded-lg bg-[#1877F2] text-white text-xs font-semibold cursor-pointer"
                        >
                          Allow Push
                        </button>
                      )}
                      <ToggleSwitch
                        checked={config.alertPush}
                        disabled={busyKey === 'alert_prefs'}
                        label="Browser Push Alerts"
                        onChange={(next) => void handleUpdateAlertPref({alertPush: next})}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Recorded Alerts Feed */}
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E5E8EE] dark:border-[#252A34] flex items-center justify-between gap-2">
                  <h3 className="font-display font-bold text-base text-[#0F172A] dark:text-white">
                    Recent Security Alerts ({overview.alerts.length})
                  </h3>
                  {overview.unreadAlertsCount > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await markAllSecurityAlertsReadApi();
                        applyOverview(res.overview);
                      }}
                      className="text-xs font-semibold text-[#1877F2] dark:text-[#60A5FA] hover:underline cursor-pointer"
                    >
                      Mark all read
                    </button>
                  )}
                </div>

                {overview.alerts.length === 0 ? (
                  <div className="p-8 text-center text-sm text-[#64748B] dark:text-[#94A3B8]">
                    No suspicious login alerts recorded. Your account activity looks clean.
                  </div>
                ) : (
                  <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
                    {overview.alerts.map((alert) => (
                      <div key={alert.id} className="px-5 py-4 flex items-start justify-between gap-4">
                        <div className="flex items-start gap-3 min-w-0">
                          {alert.severity === 'critical' ? (
                            <ShieldAlert className="w-5 h-5 text-[#DC2626] dark:text-[#F87171] shrink-0 mt-0.5" />
                          ) : alert.severity === 'warning' ? (
                            <AlertTriangle className="w-5 h-5 text-[#D97706] dark:text-[#FBBF24] shrink-0 mt-0.5" />
                          ) : (
                            <ShieldCheck className="w-5 h-5 text-[#16A34A] dark:text-[#4ADE80] shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0 space-y-1">
                            <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                              {alert.title}
                            </p>
                            <p className="text-xs text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                              {alert.message}
                            </p>
                            <p className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                              {alert.deviceName || 'Device'} · {alert.location || 'Unknown'} ·{' '}
                              {alert.ipAddress || 'IP N/A'} · {formatRelativeTime(alert.createdAt)}
                            </p>
                          </div>
                        </div>

                        {!alert.resolved ? (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await resolveSecurityAlertApi(alert.id);
                              applyOverview(res.overview);
                              notifySuccess('Alert marked as reviewed & resolved.');
                            }}
                            className="px-3 h-8 rounded-lg bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] text-xs font-semibold text-[#0F172A] dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Mark Safe
                          </button>
                        ) : (
                          <span className="text-xs font-semibold text-[#16A34A] dark:text-[#4ADE80] shrink-0">
                            Resolved
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 5. ACTIVE SESSIONS (DEVICE, MODEL, IP, LOCATION, 1-CLICK LOGOUT)*/}
          {/* =============================================================== */}
          {activeTab === 'sessions' && (
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl overflow-hidden">
              <div className="p-5 sm:p-6 border-b border-[#E5E8EE] dark:border-[#252A34] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                    Active Sessions ({overview.sessions.length})
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    Every device currently signed into your account with Model, IP, Location, and Last Active time.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyKey === 'logout_all_others' || overview.sessions.length <= 1}
                    onClick={() => void handleLogoutAllSessions(false)}
                    className="px-3.5 h-9 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] disabled:opacity-50 text-xs font-semibold text-[#0F172A] dark:text-white whitespace-nowrap cursor-pointer"
                  >
                    Log Out Other Devices
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === 'logout_all_inc'}
                    onClick={() => void handleLogoutAllSessions(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>All Logout</span>
                  </button>
                </div>
              </div>

              <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
                {overview.sessions.map((sess) => {
                  const isMobile = /iPhone|Android|iPad|Mobile/i.test(
                    `${sess.deviceModel} ${sess.os}`,
                  );
                  return (
                    <div
                      key={sess.sessionId}
                      className="px-5 py-4 flex flex-wrap items-center justify-between gap-4"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <span
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            sess.isCurrent
                              ? 'bg-[#DCFCE7] dark:bg-[#14532D]/40 text-[#16A34A] dark:text-[#4ADE80]'
                              : 'bg-[#F4F6F9] dark:bg-[#232732] text-[#475569] dark:text-[#CBD5E1]'
                          }`}
                        >
                          {isMobile ? (
                            <Smartphone className="w-5 h-5" />
                          ) : (
                            <Laptop className="w-5 h-5" />
                          )}
                        </span>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#0F172A] dark:text-white">
                            <span>{sess.deviceName}</span>
                            {sess.isCurrent && (
                              <span className="text-xs font-semibold text-[#16A34A] dark:text-[#4ADE80]">
                                · This Device
                              </span>
                            )}
                            {sess.isTrusted && (
                              <span className="text-xs font-semibold text-[#1877F2] dark:text-[#60A5FA]">
                                · Trusted
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums">
                            <span>Model: {sess.deviceModel}</span>
                            <span>·</span>
                            <span>IP: {sess.ipAddress}</span>
                            <span>·</span>
                            <span>Location: {sess.location}</span>
                            <span>·</span>
                            <span>Last Active: {formatRelativeTime(sess.lastActiveAt)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {!sess.isTrusted && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await addTrustedDeviceApi({
                                deviceKey: sess.deviceKey,
                                deviceName: sess.deviceName,
                                deviceModel: sess.deviceModel,
                                os: sess.os,
                                browser: sess.browser,
                                ipAddress: sess.ipAddress,
                                location: sess.location,
                              });
                              applyOverview(res.overview);
                              notifySuccess(`Marked "${sess.deviceName}" as Trusted.`);
                            }}
                            className="px-3 h-8 rounded-lg bg-[#F0FDF4] dark:bg-[#14532D]/30 text-xs font-semibold text-[#15803D] dark:text-[#4ADE80] cursor-pointer"
                          >
                            Trust
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyKey === `sess_${sess.sessionId}`}
                          onClick={() => void handleRevokeSession(sess.sessionId)}
                          className="inline-flex items-center gap-1 px-3 h-8 rounded-lg border border-[#FCA5A5] dark:border-[#7F1D1D] text-xs font-semibold text-[#DC2626] dark:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#3B181A] cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Log Out</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 6. PASSWORD MANAGER (LAST CHANGE, STRENGTH METER, FORCE STRONG) */}
          {/* =============================================================== */}
          {activeTab === 'password' && (
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                    Password Manager
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5 tabular-nums">
                    Last password change:{' '}
                    <strong className="text-[#0F172A] dark:text-white">
                      {formatDateDisplay(config.passwordChangedAt)}
                    </strong>
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                      Force Strong Password
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      Block weak passwords on backend
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={config.forceStrongPassword}
                    disabled={busyKey === 'pw_policy'}
                    label="Force Strong Password"
                    onChange={async (next) => {
                      setBusyKey('pw_policy');
                      try {
                        const res = await updatePasswordPolicyApi(next);
                        applyOverview(res.overview);
                        notifySuccess(
                          next
                            ? 'Force Strong Password policy enabled.'
                            : 'Force Strong Password policy disabled.',
                        );
                      } catch (err) {
                        notifyError(err);
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                  />
                </div>
              </div>

              <form
                onSubmit={handleChangePassword}
                className="pt-4 border-t border-[#E5E8EE] dark:border-[#252A34] space-y-4 max-w-xl"
              >
                <div>
                  <label className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] mb-1.5">
                    Current Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPw ? 'text' : 'password'}
                      value={curPw}
                      onChange={(e) => setCurPw(e.target.value)}
                      placeholder="Enter your current password"
                      className="w-full h-11 pl-3.5 pr-10 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((p) => !p)}
                      aria-label="Toggle password visibility"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] cursor-pointer"
                    >
                      {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] mb-1.5">
                    New Password
                  </label>
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                    placeholder="Create a bank-grade password"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white"
                  />

                  {/* Live Password Strength Meter */}
                  <div className="mt-2.5 space-y-2">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="text-[#64748B] dark:text-[#94A3B8]">
                        Password Strength Meter
                      </span>
                      <span
                        className={`font-bold ${
                          pwStrength.score >= 80
                            ? 'text-[#16A34A] dark:text-[#4ADE80]'
                            : pwStrength.score >= 50
                              ? 'text-[#D97706] dark:text-[#FBBF24]'
                              : 'text-[#DC2626] dark:text-[#F87171]'
                        }`}
                      >
                        {newPw ? `${pwStrength.label} (${pwStrength.score}%)` : '0%'}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[#E5E8EE] dark:bg-[#252A34] overflow-hidden">
                      <div
                        className={`h-full transition-all duration-200 ${pwStrength.colorClass}`}
                        style={{width: `${pwStrength.score}%`}}
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                      {pwStrength.checks.map((chk) => (
                        <div
                          key={chk.label}
                          className={`flex items-center gap-1.5 text-xs ${
                            chk.passed
                              ? 'text-[#15803D] dark:text-[#4ADE80]'
                              : 'text-[#64748B] dark:text-[#94A3B8]'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{chk.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] mb-1.5">
                    Confirm New Password
                  </label>
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={confirmPw}
                    onChange={(e) => setConfirmPw(e.target.value)}
                    placeholder="Re-enter your new password"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busyKey === 'change_pw'}
                  className="inline-flex items-center gap-2 px-5 h-11 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
                >
                  {busyKey === 'change_pw' && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Save New Password</span>
                </button>
              </form>
            </div>
          )}

          {/* =============================================================== */}
          {/* 7. SUSPICIOUS ACTIVITY DETECTOR                                 */}
          {/* =============================================================== */}
          {activeTab === 'suspicious' && (
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-5">
              <div>
                <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                  Suspicious Activity Detector
                </h2>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Active bank-grade threat defense enforced directly on the backend login engine.
                </p>
              </div>

              <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
                <div className="py-4 flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                      3 Wrong Passwords → Auto-Lock &amp; Owner Alert
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Automatically locks password sign-ins for 15 minutes after 3 consecutive wrong passwords and sends an urgent owner alert.
                    </p>
                    <p className="text-xs font-mono text-[#475569] dark:text-[#CBD5E1] tabular-nums">
                      Current failed password counter: {config.failedPasswordAttempts}/3 · Status:{' '}
                      <strong
                        className={
                          config.isAccountLocked
                            ? 'text-[#DC2626] dark:text-[#F87171]'
                            : 'text-[#16A34A] dark:text-[#4ADE80]'
                        }
                      >
                        {config.isAccountLocked ? 'LOCKED' : 'Clear'}
                      </strong>
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={config.autoLockFailedAttempts}
                    disabled={busyKey === 'susp_rules'}
                    label="3 Wrong Passwords Auto-Lock"
                    onChange={async (next) => {
                      setBusyKey('susp_rules');
                      try {
                        const res = await updateSuspiciousRulesApi({autoLockFailedAttempts: next});
                        applyOverview(res.overview);
                        notifySuccess('3-attempt auto-lock rule updated.');
                      } catch (err) {
                        notifyError(err);
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                  />
                </div>

                <div className="py-4 flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                      Unknown Location Auto-Block
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Automatically block password login attempts from any city/IP outside your Trusted Locations and Trusted Devices.
                    </p>
                    {overview.trustedLocations.length === 0 && (
                      <p className="text-xs text-[#D97706] dark:text-[#FBBF24]">
                        Add at least 1 Trusted Location (e.g. Home) in the Trusted Devices tab so your home login is always allowed.
                      </p>
                    )}
                  </div>
                  <ToggleSwitch
                    checked={config.blockUnknownLocation}
                    disabled={busyKey === 'susp_rules'}
                    label="Unknown Location Auto-Block"
                    onChange={async (next) => {
                      setBusyKey('susp_rules');
                      try {
                        const res = await updateSuspiciousRulesApi({blockUnknownLocation: next});
                        applyOverview(res.overview);
                        notifySuccess(
                          next
                            ? 'Unknown Location Auto-Block activated.'
                            : 'Unknown Location Auto-Block turned off.',
                        );
                      } catch (err) {
                        notifyError(err);
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 8. BIOMETRIC + APP LOCK (FINGERPRINT, FACE ID, PIN LOCK)        */}
          {/* =============================================================== */}
          {activeTab === 'app-lock' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                      Biometric + App Lock
                    </h2>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Require Fingerprint, Face ID, or PIN Lock every time the app opens.
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    {config.appLockEnabled && onLockNow && (
                      <button
                        type="button"
                        onClick={onLockNow}
                        className="px-3.5 h-9 rounded-xl bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs font-semibold cursor-pointer"
                      >
                        Test Lock Screen
                      </button>
                    )}
                    <ToggleSwitch
                      checked={config.appLockEnabled}
                      disabled={
                        busyKey === 'toggle_lock' ||
                        (!config.hasPinConfigured && overview.biometrics.length === 0)
                      }
                      label="Enable App Lock"
                      onChange={async (next) => {
                        setBusyKey('toggle_lock');
                        try {
                          const res = await saveAppLockPinApi({enabled: next});
                          applyOverview(res.overview);
                          notifySuccess(next ? 'App Lock turned ON.' : 'App Lock turned OFF.');
                        } catch (err) {
                          notifyError(err);
                        } finally {
                          setBusyKey(null);
                        }
                      }}
                    />
                  </div>
                </div>

                {/* Lock on App Open Toggle */}
                <div className="pt-4 border-t border-[#E5E8EE] dark:border-[#252A34] flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                      Lock Immediately When App Opens
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Require PIN or Biometric unlock on every app launch or browser reload.
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={config.appLockOnOpen}
                    disabled={busyKey === 'toggle_open'}
                    label="Lock immediately when app opens"
                    onChange={async (next) => {
                      setBusyKey('toggle_open');
                      try {
                        const res = await saveAppLockPinApi({lockOnOpen: next});
                        applyOverview(res.overview);
                        notifySuccess('App Lock startup behavior saved.');
                      } catch (err) {
                        notifyError(err);
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                  />
                </div>

                {/* Biometric Registration (WebAuthn Fingerprint / Face ID) */}
                <div className="pt-4 border-t border-[#E5E8EE] dark:border-[#252A34] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <Fingerprint className="w-5 h-5 text-[#16A34A] dark:text-[#4ADE80] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                          Fingerprint &amp; Face ID (WebAuthn Platform Biometrics)
                        </p>
                        <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                          {bioAvailable
                            ? 'Platform biometric sensor detected on this device.'
                            : 'Use your device biometric prompt (Touch ID, Face ID, Windows Hello, Android Fingerprint) or set up PIN Lock below.'}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={bioType}
                      onChange={(e) => setBioType(e.target.value as 'fingerprint' | 'face_id')}
                      className="h-10 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#CBD5E1] dark:border-[#334155] text-xs font-semibold text-[#0F172A] dark:text-white"
                    >
                      <option value="fingerprint">Fingerprint Sensor</option>
                      <option value="face_id">Face ID / Facial Unlock</option>
                    </select>
                    <input
                      type="text"
                      value={bioLabel}
                      onChange={(e) => setBioLabel(e.target.value)}
                      placeholder="Device label (e.g. My iPhone Face ID)"
                      className="flex-1 min-w-[180px] h-10 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white"
                    />
                    <button
                      type="button"
                      disabled={busyKey === 'reg_bio'}
                      onClick={() => void handleRegisterBiometric()}
                      className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      {busyKey === 'reg_bio' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : bioType === 'face_id' ? (
                        <ScanFace className="w-4 h-4" />
                      ) : (
                        <Fingerprint className="w-4 h-4" />
                      )}
                      <span>Register Biometric</span>
                    </button>
                  </div>

                  {overview.biometrics.length > 0 && (
                    <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34] border border-[#E5E8EE] dark:border-[#252A34] rounded-xl">
                      {overview.biometrics.map((bio) => (
                        <div
                          key={bio.id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5">
                            {bio.deviceType === 'face_id' ? (
                              <ScanFace className="w-4 h-4 text-[#16A34A]" />
                            ) : (
                              <Fingerprint className="w-4 h-4 text-[#16A34A]" />
                            )}
                            <div>
                              <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                                {bio.label}
                              </p>
                              <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                                Added {formatRelativeTime(bio.createdAt)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await deleteBiometricCredentialApi(bio.id);
                              applyOverview(res.overview);
                              notifySuccess('Biometric credential removed.');
                            }}
                            className="p-1.5 rounded-lg text-[#DC2626] hover:bg-[#FEF2F2] dark:hover:bg-[#3B181A] cursor-pointer"
                            aria-label="Remove biometric"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* PIN Lock Form */}
                <form
                  onSubmit={handleSavePin}
                  className="pt-4 border-t border-[#E5E8EE] dark:border-[#252A34] space-y-3 max-w-md"
                >
                  <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                    {config.hasPinConfigured ? 'Change or Remove Security PIN' : 'Set 4–6 Digit Security PIN'}
                  </p>

                  {config.hasPinConfigured && (
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={currentPinInput}
                      onChange={(e) => setCurrentPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Current PIN (required to change/remove)"
                      className="w-full h-10 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#CBD5E1] dark:border-[#334155] font-mono text-sm text-[#0F172A] dark:text-white"
                    />
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="New PIN (4–6 digits)"
                      className="h-10 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#CBD5E1] dark:border-[#334155] font-mono text-sm text-[#0F172A] dark:text-white"
                    />
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={pinConfirm}
                      onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Confirm PIN"
                      className="h-10 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#CBD5E1] dark:border-[#334155] font-mono text-sm text-[#0F172A] dark:text-white"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={busyKey === 'save_pin'}
                      className="px-4 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-semibold cursor-pointer"
                    >
                      {busyKey === 'save_pin'
                        ? 'Saving PIN...'
                        : config.hasPinConfigured
                          ? 'Update PIN'
                          : 'Save & Enable PIN Lock'}
                    </button>

                    {config.hasPinConfigured && (
                      <button
                        type="button"
                        onClick={async () => {
                          setBusyKey('rm_pin');
                          try {
                            const res = await saveAppLockPinApi({
                              removePin: true,
                              currentPin: currentPinInput,
                            });
                            applyOverview(res.overview);
                            setCurrentPinInput('');
                            notifySuccess('PIN Lock removed.');
                          } catch (err) {
                            notifyError(err);
                          } finally {
                            setBusyKey(null);
                          }
                        }}
                        className="px-3.5 h-10 rounded-xl border border-[#FCA5A5] dark:border-[#7F1D1D] text-xs font-semibold text-[#DC2626] dark:text-[#F87171] cursor-pointer"
                      >
                        Remove PIN
                      </button>
                    )}
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 9. TRUSTED DEVICES & LOCATIONS                                  */}
          {/* =============================================================== */}
          {activeTab === 'trusted' && (
            <div className="space-y-4">
              {/* Trusted Devices */}
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                      Trusted Devices
                    </h2>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Mark your personal phone or computer as Trusted so it bypasses unknown-location blocks.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyKey === 'trust_dev'}
                    onClick={() => void handleTrustCurrentDevice()}
                    className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Mark This Device Trusted</span>
                  </button>
                </div>

                {overview.trustedDevices.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-3">
                    No trusted devices yet. Click &ldquo;Mark This Device Trusted&rdquo; to save your current device.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
                    {overview.trustedDevices.map((dev) => (
                      <div key={dev.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                            {dev.deviceName}
                            {dev.isCurrent && (
                              <span className="text-xs font-semibold text-[#16A34A] dark:text-[#4ADE80] ml-1.5">
                                · Current Device
                              </span>
                            )}
                          </p>
                          <p className="text-xs font-mono text-[#64748B] dark:text-[#94A3B8]">
                            {dev.deviceModel} · {dev.location} · Trusted{' '}
                            {formatRelativeTime(dev.trustedAt)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await deleteTrustedDeviceApi(dev.id);
                            applyOverview(res.overview);
                            notifySuccess('Removed device from Trusted list.');
                          }}
                          className="p-2 rounded-lg text-[#DC2626] hover:bg-[#FEF2F2] dark:hover:bg-[#3B181A] cursor-pointer"
                          aria-label="Remove trusted device"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Trusted Locations (Home / Office) */}
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                    Trusted Locations (Home / Office)
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    Mark your home city and network as Trusted for Unknown Location Auto-Block.
                  </p>
                </div>

                <form onSubmit={handleAddTrustedLocation} className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={locLabel}
                    onChange={(e) => setLocLabel(e.target.value)}
                    placeholder="Label (e.g. Home)"
                    className="w-36 h-10 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white"
                  />
                  <input
                    type="text"
                    value={locName}
                    onChange={(e) => setLocName(e.target.value)}
                    placeholder={overview.currentClient?.location || 'City, Country (e.g. Dhaka, Bangladesh)'}
                    className="flex-1 min-w-[180px] h-10 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={busyKey === 'add_loc'}
                    className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Save Location</span>
                  </button>
                  <button
                    type="button"
                    disabled={locGeoBusy}
                    onClick={handleDetectGpsLocation}
                    className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] text-xs font-semibold text-[#0F172A] dark:text-white whitespace-nowrap cursor-pointer"
                  >
                    {locGeoBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <MapPin className="w-3.5 h-3.5 text-[#16A34A]" />
                    )}
                    <span>Use Current GPS</span>
                  </button>
                </form>

                {overview.trustedLocations.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-2">
                    No trusted locations saved yet. Add your Home location above.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
                    {overview.trustedLocations.map((loc) => (
                      <div key={loc.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <Globe className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                          <div>
                            <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                              {loc.label} — {loc.locationName}
                            </p>
                            <p className="text-xs font-mono text-[#64748B] dark:text-[#94A3B8]">
                              {loc.ipPrefix ? `Network ${loc.ipPrefix}.*` : 'Location Match'} · Added{' '}
                              {formatRelativeTime(loc.createdAt)}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await deleteTrustedLocationApi(loc.id);
                            applyOverview(res.overview);
                            notifySuccess('Trusted location removed.');
                          }}
                          className="p-2 rounded-lg text-[#DC2626] hover:bg-[#FEF2F2] dark:hover:bg-[#3B181A] cursor-pointer"
                          aria-label="Remove trusted location"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 10. PRIVACY LOCK (PROFILE SCREENSHOT & PHOTO DOWNLOAD BLOCK)    */}
          {/* =============================================================== */}
          {activeTab === 'privacy-lock' && (
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-5">
              <div>
                <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                  Profile Privacy Lock
                </h2>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Active Profile Guard that shields your profile and photos when other people visit your page.
                </p>
              </div>

              <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
                <div className="py-4 flex items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <CameraOff className="w-5 h-5 text-[#16A34A] dark:text-[#4ADE80] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                        Block Profile Screenshots
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                        Intercepts PrintScreen / screen-capture shortcuts &amp; print mode on your profile, blurs content immediately, and logs an alert in your Security Center.
                      </p>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={config.blockProfileScreenshot}
                    disabled={busyKey === 'priv_lock'}
                    label="Block Profile Screenshots"
                    onChange={async (next) => {
                      setBusyKey('priv_lock');
                      try {
                        const res = await updatePrivacyLockApi({blockProfileScreenshot: next});
                        applyOverview(res.overview);
                        notifySuccess(
                          next
                            ? 'Profile Screenshot Block enabled.'
                            : 'Profile Screenshot Block disabled.',
                        );
                      } catch (err) {
                        notifyError(err);
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                  />
                </div>

                <div className="py-4 flex items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <ImageOff className="w-5 h-5 text-[#1877F2] dark:text-[#60A5FA] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                        Block Profile Photo Download
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                        Activates Facebook-style Profile Picture Guard: disables right-click save, drag-and-drop export, and long-press image downloads on your avatar and cover photo.
                      </p>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={config.blockPhotoDownload}
                    disabled={busyKey === 'priv_lock'}
                    label="Block Profile Photo Download"
                    onChange={async (next) => {
                      setBusyKey('priv_lock');
                      try {
                        const res = await updatePrivacyLockApi({blockPhotoDownload: next});
                        applyOverview(res.overview);
                        notifySuccess(
                          next
                            ? 'Profile Photo Download Block enabled.'
                            : 'Profile Photo Download Block disabled.',
                        );
                      } catch (err) {
                        notifyError(err);
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 11. SECURITY HISTORY LOG (IMMUTABLE AUDIT TRAIL)                */}
          {/* =============================================================== */}
          {activeTab === 'history' && (
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl overflow-hidden">
              <div className="p-5 sm:p-6 border-b border-[#E5E8EE] dark:border-[#252A34] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                      Security History Log
                    </h2>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Complete record of logins, password changes, 2FA updates, blocked threats, and device actions.
                    </p>
                  </div>
                  <span className="text-xs font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                    {filteredHistory.length} event(s)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder="Search by event, IP, device, or city..."
                      className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1118] border border-[#CBD5E1] dark:border-[#334155] text-xs text-[#0F172A] dark:text-white"
                    />
                  </div>
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F4F6F9] dark:bg-[#0E1118] overflow-x-auto">
                    {(
                      [
                        ['all', 'All'],
                        ['login', 'Logins'],
                        ['alert', 'Threats'],
                        ['2fa', '2FA'],
                        ['password', 'Password'],
                        ['device', 'Devices'],
                        ['privacy', 'Privacy'],
                      ] as const
                    ).map(([cat, lbl]) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setHistoryFilter(cat)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                          historyFilter === cat
                            ? 'bg-white dark:bg-[#232732] text-[#0F172A] dark:text-white shadow-xs'
                            : 'text-[#64748B] dark:text-[#94A3B8]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {filteredHistory.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#64748B] dark:text-[#94A3B8]">
                  No security events match your filter.
                </div>
              ) : (
                <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
                  {filteredHistory.map((ev) => (
                    <div key={ev.id} className="px-5 py-3.5 flex items-start gap-3">
                      {ev.severity === 'critical' ? (
                        <ShieldAlert className="w-4.5 h-4.5 text-[#DC2626] dark:text-[#F87171] shrink-0 mt-0.5" />
                      ) : ev.severity === 'warning' ? (
                        <AlertTriangle className="w-4.5 h-4.5 text-[#D97706] dark:text-[#FBBF24] shrink-0 mt-0.5" />
                      ) : (
                        <ShieldCheck className="w-4.5 h-4.5 text-[#16A34A] dark:text-[#4ADE80] shrink-0 mt-0.5" />
                      )}
                      <div className="flex-1 min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                            {ev.title}
                          </p>
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums shrink-0">
                            <Clock className="w-3 h-3" />
                            <span>{formatDateDisplay(ev.createdAt)}</span>
                          </span>
                        </div>
                        {ev.details && (
                          <p className="text-xs text-[#475569] dark:text-[#94A3B8]">{ev.details}</p>
                        )}
                        <p className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                          {ev.deviceName || 'Web Session'} · {ev.location || 'Verified Region'} ·{' '}
                          {ev.ipAddress || 'Internal'}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
