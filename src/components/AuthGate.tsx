import {useEffect, useRef, useState} from 'react';
import type {FormEvent, MouseEvent} from 'react';
import type {ConfirmationResult, User as FirebaseUser} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  Moon,
  Phone,
  RefreshCw,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import {
  listVaultAccounts,
  removeVaultAccount,
  saveAccountToVault,
  type VaultAccountRecord,
} from '../lib/accountVault';
import {PRESET_COVERS} from '../lib/assets';
import {COUNTRY_CODES, validateRealEmail, validateRealPhone} from '../lib/contactValidation';
import {
  clearPhoneRecaptcha,
  createFirebaseEmailAccountAfterOtp,
  FIREBASE_CONSOLE_AUTH_URL,
  formatFirestoreErrorMessage,
  linkPhoneAccountEmailBridge,
  sendFirebasePhoneOtp,
  signInWithEmailFirebase,
  signInWithGooglePopup,
  signOutFirebase,
} from '../lib/firebase';
import {ensureAndLoadUserProfile} from '../lib/firestoreStore';
import {
  checkPhoneAccountApi,
  completeEmailSignupOtpApi,
  completePhoneSignupOtpApi,
  linkFirebaseUidApi,
  loginWithCodeOtpApi,
  OtpApiError,
  passwordLoginOtpApi,
  reportPhoneOtpAttemptApi,
  resetPasswordWithOtpApi,
  saveVerifiedOtpAuditToFirestore,
  sendOtpCodeApi,
  setAuthFlowHold,
  syncFirebaseAccountApi,
  verifyOtpCodeApi,
  type OtpAuditMeta,
} from '../lib/otpAuth';
import {sendEmailJsOtp} from '../lib/emailjsOtp';
import {
  getClientDeviceModelHint,
  getClientTimezone,
  getSecurityDeviceKey,
  sendLogin2faChallengeCodeApi,
  verifyLogin2faChallengeApi,
} from '../lib/securityCenterApi';
import type {AuthView, TwoFactorMethod, UserProfile} from '../types';
import {ContactFormCard} from './ContactFormCard';
import {Avatar, CoverImage} from './MediaImage';
import {OtpCodeInput} from './OtpCodeInput';

interface AuthGateProps {
  authView: AuthView;
  resetTokenFromUrl: string;
  pendingVerificationUser?: FirebaseUser | null;
  onPendingVerificationChange?: (user: FirebaseUser | null) => void;
  onNavigateAuth: (view: AuthView, query?: string) => void;
  onAuthenticated: (user: UserProfile, token: string) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const OTP_EXPIRE_SECONDS = 300; // 5 minutes
const OTP_RESEND_SECONDS = 60; // 60 seconds

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function getFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as {code?: unknown}).code || '');
  }
  return '';
}

function mapFirebaseAuthError(err: unknown): {message: string; needsProviderEnable?: 'email' | 'phone'} {
  if (err instanceof OtpApiError) {
    return {message: err.message};
  }
  const code = getFirebaseErrorCode(err);
  switch (code) {
    case 'auth/operation-not-allowed':
      return {
        message:
          'Email/Password sign-in is not turned on in your Firebase project yet. Enable it in Firebase Console or use Continue with Google.',
        needsProviderEnable: 'email',
      };
    case 'auth/email-already-in-use':
      return {
        message: 'An account with this email already exists. Switch to Sign In to log in.',
      };
    case 'auth/invalid-email':
      return {message: 'Please enter a valid real email address (e.g. name@gmail.com).'};
    case 'auth/weak-password':
      return {message: 'Password must be at least 6 characters long.'};
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {message: 'Invalid email/phone or password. Try again or use Login with Code.'};
    case 'auth/too-many-requests':
      return {message: 'Too many attempts. Please wait a few minutes and try again.'};
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return {message: 'Google sign-in popup was closed before finishing.'};
    case 'auth/popup-blocked':
      return {message: 'Browser blocked the Google sign-in popup. Please allow popups and try again.'};
    case 'auth/unauthorized-domain':
      return {
        message:
          'Google Sign-In is not authorized on this domain yet. Please sign in with Email OTP or authorize this domain in Firebase Console.',
      };
    case 'auth/web-storage-unsupported':
      return {
        message:
          'Browser storage is restricted in this embedded view. Allow cookies/storage, open in a new tab, or sign in with Email OTP.',
      };
    case 'auth/internal-error':
      return {message: 'Google sign-in was interrupted before completing. Please try again.'};
    case 'auth/network-request-failed':
      return {message: 'Network error contacting Firebase. Check your internet connection.'};
    default: {
      const formatted = formatFirestoreErrorMessage(err);
      if (/INTERNAL ASSERTION FAILED|Pending promise was never set/i.test(formatted)) {
        return {message: 'Google sign-in popup was closed or interrupted. Please try again.'};
      }
      return {message: formatted};
    }
  }
}

function formatTimerMMSS(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function computePasswordStrength(password: string): number {
  if (!password) return 0;
  let s = 0;
  if (password.length >= 6) s++;
  if (password.length >= 10) s++;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) s++;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) s++;
  return Math.min(4, Math.max(1, s));
}

export function AuthGate({
  authView,
  onPendingVerificationChange,
  onNavigateAuth,
  onAuthenticated,
  theme,
  onToggleTheme,
}: AuthGateProps) {
  // ---- LOGIN STATE (Password OR Login with Code) ----
  const [loginMode, setLoginMode] = useState<'password' | 'code'>('password');
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<VaultAccountRecord[]>([]);
  const [loginSuccessMsg, setLoginSuccessMsg] = useState<string | null>(null);
  const [pending2fa, setPending2fa] = useState<{
    challengeId: string;
    methods: TwoFactorMethod[];
    activeMode: TwoFactorMethod | 'recovery';
    maskedEmail: string;
    maskedPhone: string;
    smsDemoHint: string | null;
    hasRecoveryCodes: boolean;
    channel: 'email' | 'phone';
  } | null>(null);
  const [twoFaCodeInput, setTwoFaCodeInput] = useState('');
  const [twoFaSending, setTwoFaSending] = useState(false);

  // Login with Code state
  const [loginCodeChannel, setLoginCodeChannel] = useState<'email' | 'phone'>('email');
  const [loginCodeEmail, setLoginCodeEmail] = useState('');
  const [loginCodeCountry, setLoginCodeCountry] = useState('+880');
  const [loginCodePhone, setLoginCodePhone] = useState('');
  const [loginCodeSent, setLoginCodeSent] = useState(false);
  const [loginCodeTarget, setLoginCodeTarget] = useState('');
  const [loginCodeChallengeId, setLoginCodeChallengeId] = useState('');
  const [loginPhoneConfirm, setLoginPhoneConfirm] = useState<ConfirmationResult | null>(null);
  const [loginOtpDigits, setLoginOtpDigits] = useState('');

  // ---- SIGNUP STATE (Name + Gmail/Phone + Password -> Send Code -> 6-box Verify) ----
  const [regMode, setRegMode] = useState<'email' | 'phone'>('email');
  const [regCountryCode, setRegCountryCode] = useState('+880');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  // Signup OTP Step state
  const [regOtpStep, setRegOtpStep] = useState(false);
  const [regOtpTarget, setRegOtpTarget] = useState('');
  const [regOtpChallengeId, setRegOtpChallengeId] = useState('');
  const [regPhoneConfirm, setRegPhoneConfirm] = useState<ConfirmationResult | null>(null);
  const [regOtpDigits, setRegOtpDigits] = useState('');

  // ---- FORGOT PASSWORD STATE (Step 1: Contact -> Step 2: 6-box Code -> Step 3: New Password) ----
  const [forgotChannel, setForgotChannel] = useState<'email' | 'phone'>('email');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotCountryCode, setForgotCountryCode] = useState('+880');
  const [forgotPhone, setForgotPhone] = useState('');
  const [forgotStep, setForgotStep] = useState<'contact' | 'verify' | 'new-password'>('contact');
  const [forgotTarget, setForgotTarget] = useState('');
  const [forgotChallengeId, setForgotChallengeId] = useState('');
  const [forgotPhoneConfirm, setForgotPhoneConfirm] = useState<ConfirmationResult | null>(null);
  const [forgotOtpDigits, setForgotOtpDigits] = useState('');
  const [forgotVerificationToken, setForgotVerificationToken] = useState('');
  const [forgotFirebaseIdToken, setForgotFirebaseIdToken] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [showForgotNewPassword, setShowForgotNewPassword] = useState(false);
  const [showForgotConfirmPassword, setShowForgotConfirmPassword] = useState(false);

  // ---- SHARED TIMERS & UI STATE ----
  const [resendCooldown, setResendCooldown] = useState(0);
  const [otpExpiresLeft, setOtpExpiresLeft] = useState(0);
  const [otpWrongHighlight, setOtpWrongHighlight] = useState(false);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const googleAuthInFlightRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [providerHelp, setProviderHelp] = useState<'email' | 'phone' | null>(null);
  const [contactModalOpen, setContactModalOpen] = useState(false);

  useEffect(() => {
    listVaultAccounts()
      .then((accounts) => setSavedAccounts(accounts))
      .catch(() => setSavedAccounts([]));
    return () => {
      clearPhoneRecaptcha();
    };
  }, []);

  // 60s Resend Code countdown
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  // 5-minute OTP validity countdown
  useEffect(() => {
    if (otpExpiresLeft <= 0) return;
    const timer = window.setInterval(() => {
      setOtpExpiresLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpExpiresLeft]);

  // Reset transient error/step state when switching top-level auth views
  useEffect(() => {
    setError(null);
    setProviderHelp(null);
    setInfoMsg(null);
    setOtpWrongHighlight(false);
    if (authView !== 'login') {
      setLoginSuccessMsg(null);
      setLoginCodeSent(false);
      setLoginOtpDigits('');
      setLoginPhoneConfirm(null);
      setPending2fa(null);
      setTwoFaCodeInput('');
    }
    if (authView !== 'register') {
      setRegOtpStep(false);
      setRegOtpDigits('');
      setRegPhoneConfirm(null);
    }
    if (authView !== 'forgot-password' && authView !== 'reset-password') {
      setForgotStep('contact');
      setForgotOtpDigits('');
      setForgotPhoneConfirm(null);
      setForgotVerificationToken('');
      setForgotFirebaseIdToken('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
    }
  }, [authView]);

  async function finalizeAuthenticatedUser(
    fbUser: FirebaseUser,
    idToken: string,
    authMethod: 'google' | 'email_otp' | 'phone_otp',
    opts?: {
      nameOverride?: string;
      phoneOverride?: string;
      emailOverride?: string;
      otpAudit?: OtpAuditMeta;
    },
  ) {
    if (opts?.otpAudit) {
      await saveVerifiedOtpAuditToFirestore(fbUser, opts.otpAudit);
    }
    const profile = await ensureAndLoadUserProfile(fbUser, {
      name: opts?.nameOverride || fbUser.displayName || undefined,
      phone: opts?.phoneOverride,
      email: opts?.emailOverride,
      authMethod,
    });
    await saveAccountToVault({
      user: profile,
      authMethod,
      firebaseUid: fbUser.uid,
      sessionToken: idToken,
    }).catch(() => {});
    onPendingVerificationChange?.(null);
    onAuthenticated(profile, idToken);
  }

  // =========================================================================
  // 1. LOGIN — PASSWORD (Gmail / Phone Number + Password)
  // =========================================================================
  async function handlePasswordLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setProviderHelp(null);
    setLoginSuccessMsg(null);

    const rawId = loginIdentifier.trim();
    if (!rawId) {
      setError('Enter your Gmail / email or phone number.');
      return;
    }
    if (!loginPassword) {
      setError('Enter your password.');
      return;
    }

    const looksLikeEmail = rawId.includes('@');
    let normalizedIdentifier = rawId;
    if (looksLikeEmail) {
      const emailCheck = validateRealEmail(rawId);
      if (!emailCheck.valid) {
        setError(emailCheck.error);
        return;
      }
      normalizedIdentifier = emailCheck.email;
    } else {
      const phoneCheck = validateRealPhone(rawId, rawId.startsWith('+') ? '' : '+880');
      if (!phoneCheck.valid) {
        setError('Enter a valid Gmail address or phone number (with country code, e.g. +8801712345678).');
        return;
      }
      normalizedIdentifier = phoneCheck.phone;
    }

    setLoading(true);
    try {
      const result = await passwordLoginOtpApi({
        identifier: normalizedIdentifier,
        password: loginPassword,
        timezone: getClientTimezone(),
        deviceModel: getClientDeviceModelHint(),
        deviceKey: getSecurityDeviceKey(),
      });

      if (result.legacyFallback) {
        if (!looksLikeEmail) {
          setError('No account found with this phone number and password. Try "Login with Code" instead.');
          return;
        }
        const {user, idToken} = await signInWithEmailFirebase(normalizedIdentifier, loginPassword);
        void syncFirebaseAccountApi(idToken, user.displayName || undefined);
        await finalizeAuthenticatedUser(user, idToken, 'email_otp');
        return;
      }

      if ('requires2fa' in result && result.requires2fa) {
        setPending2fa({
          challengeId: result.challengeId,
          methods: result.methods,
          activeMode: result.primaryMethod,
          maskedEmail: result.maskedEmail,
          maskedPhone: result.maskedPhone,
          smsDemoHint: result.smsDemoHint,
          hasRecoveryCodes: result.hasRecoveryCodes,
          channel: looksLikeEmail ? 'email' : 'phone',
        });
        setTwoFaCodeInput('');
        if (
          result.primaryMethod === 'email' &&
          result.initialOtpCode &&
          result.emailDestination
        ) {
          try {
            await sendEmailJsOtp({
              userEmail: result.emailDestination,
              otpCode: result.initialOtpCode,
            });
            setInfoMsg(`2FA verification code sent to ${result.maskedEmail}.`);
          } catch {
            setInfoMsg('Enter your 2FA code or tap Resend Email Code below.');
          }
        } else if (result.primaryMethod === 'sms' && result.smsDemoHint) {
          setInfoMsg(`SMS OTP sent to ${result.maskedPhone}. Verification code: ${result.smsDemoHint}`);
        } else {
          setInfoMsg('Enter the 6-digit code from your Authenticator App to finish signing in.');
        }
        return;
      }

      const {user, idToken} = await signInWithEmailFirebase(
        result.firebaseEmail,
        result.firebaseSecret,
      );
      await finalizeAuthenticatedUser(
        user,
        idToken,
        result.channel === 'phone' ? 'phone_otp' : 'email_otp',
      );
    } catch (err) {
      const mapped = mapFirebaseAuthError(err);
      setError(mapped.message);
      if (mapped.needsProviderEnable) setProviderHelp(mapped.needsProviderEnable);
    } finally {
      setLoading(false);
    }
  }

  async function handleSendLogin2faCode(channel: 'email' | 'sms') {
    if (!pending2fa) return;
    setError(null);
    setInfoMsg(null);
    setTwoFaSending(true);
    try {
      const res = await sendLogin2faChallengeCodeApi(pending2fa.challengeId, channel);
      setPending2fa((prev) =>
        prev
          ? {
              ...prev,
              activeMode: channel,
              smsDemoHint: channel === 'sms' ? res.otpCode : prev.smsDemoHint,
            }
          : null,
      );
      if (channel === 'email') {
        setInfoMsg(`2FA code sent to ${res.maskedDestination}. Check your inbox.`);
      } else {
        setInfoMsg(`SMS 2FA code sent to ${res.maskedDestination}. Code: ${res.otpCode}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send 2FA verification code.');
    } finally {
      setTwoFaSending(false);
    }
  }

  async function handleVerifyLogin2fa(e: FormEvent) {
    e.preventDefault();
    if (!pending2fa) return;
    setError(null);

    const trimmed = twoFaCodeInput.trim();
    if (!trimmed) {
      setError(
        pending2fa.activeMode === 'recovery'
          ? 'Enter one of your 10-character backup recovery codes.'
          : 'Enter the 6-digit 2FA verification code.',
      );
      return;
    }

    setLoading(true);
    try {
      const verified = await verifyLogin2faChallengeApi({
        challengeId: pending2fa.challengeId,
        mode: pending2fa.activeMode,
        code: trimmed,
      });
      const {user, idToken} = await signInWithEmailFirebase(
        verified.firebaseEmail,
        verified.firebaseSecret,
      );
      const loginChannel = pending2fa.channel;
      setPending2fa(null);
      setTwoFaCodeInput('');
      await finalizeAuthenticatedUser(
        user,
        idToken,
        loginChannel === 'phone' ? 'phone_otp' : 'email_otp',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid 2FA verification code.');
    } finally {
      setLoading(false);
    }
  }

  // =========================================================================
  // 2. LOGIN WITH CODE (Gmail OTP OR Firebase Phone Auth SMS OTP)
  // =========================================================================
  async function sendLoginCodeInternal(isResend: boolean) {
    setError(null);
    setProviderHelp(null);
    setInfoMsg(null);
    setOtpWrongHighlight(false);

    if (loginCodeChannel === 'email') {
      const trimmedEmail = loginCodeEmail.trim();
      if (!trimmedEmail) {
        setError('Please enter your Gmail or email address first.');
        return;
      }
      const emailCheck = validateRealEmail(trimmedEmail);
      if (!emailCheck.valid) {
        setError(emailCheck.error);
        return;
      }
      if (isResend) setResending(true);
      else setLoading(true);
      try {
        const res = await sendOtpCodeApi({
          channel: 'email',
          contact: emailCheck.email,
          purpose: 'login',
        });
        const displayDest = res.maskedDestination || res.destination || emailCheck.email;
        setLoginCodeChallengeId(res.challengeId);
        setLoginCodeTarget(emailCheck.email);
        setLoginCodeSent(true);
        setLoginOtpDigits('');
        setResendCooldown(res.resendCooldownSeconds || OTP_RESEND_SECONDS);
        setOtpExpiresLeft(res.expiresInSeconds || OTP_EXPIRE_SECONDS);
        setInfoMsg(`6-digit login code sent to ${displayDest}. Check your inbox (or Spam) — valid for 5 minutes.`);
      } catch (err) {
        if (err instanceof OtpApiError && err.code === 'OTP_COOLDOWN' && err.retryAfterSeconds) {
          setResendCooldown(err.retryAfterSeconds);
        }
        setError(mapFirebaseAuthError(err).message);
      } finally {
        setLoading(false);
        setResending(false);
      }
      return;
    }

    // Phone Login with Code (Real Firebase Phone Auth SMS)
    const phoneCheck = validateRealPhone(loginCodePhone, loginCodeCountry);
    if (!phoneCheck.valid) {
      setError(phoneCheck.error);
      return;
    }
    if (isResend) setResending(true);
    else setLoading(true);
    try {
      await checkPhoneAccountApi({phone: phoneCheck.phone, purpose: 'login'});
      const confirmation = await sendFirebasePhoneOtp(
        phoneCheck.phone,
        'firebase-recaptcha-container',
      );
      setLoginPhoneConfirm(confirmation);
      setLoginCodeTarget(phoneCheck.phone);
      setLoginCodeSent(true);
      setLoginOtpDigits('');
      setResendCooldown(OTP_RESEND_SECONDS);
      setOtpExpiresLeft(OTP_EXPIRE_SECONDS);
      setInfoMsg(`6-digit SMS login code sent to ${phoneCheck.phone}. Valid for 5 minutes.`);
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/billing-not-enabled' ||
        code === 'auth/configuration-not-found'
      ) {
        setProviderHelp('phone');
        setError(
          'Firebase Phone SMS Auth is not enabled yet. Enable Phone provider in Firebase Console, or switch to Gmail.',
        );
      } else {
        setError(mapFirebaseAuthError(err).message);
      }
    } finally {
      setLoading(false);
      setResending(false);
    }
  }

  async function handleLoginWithCodeSubmit(e: FormEvent) {
    e.preventDefault();
    if (!loginCodeSent) {
      await sendLoginCodeInternal(false);
      return;
    }

    setError(null);
    setOtpWrongHighlight(false);

    if (otpExpiresLeft <= 0) {
      setError('Code expired (5 minutes limit). Please tap Resend Code.');
      return;
    }

    const cleanCode = loginOtpDigits.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setError('Enter all 6 digits of your login code.');
      return;
    }

    setLoading(true);
    try {
      if (loginCodeChannel === 'email') {
        const res = await loginWithCodeOtpApi({
          challengeId: loginCodeChallengeId,
          code: cleanCode,
        });
        const {user, idToken} = await signInWithEmailFirebase(
          res.firebaseEmail,
          res.firebaseSecret,
        );
        await finalizeAuthenticatedUser(user, idToken, 'email_otp', {
          otpAudit: res.otpAudit,
        });
        return;
      }

      if (!loginPhoneConfirm) {
        setError('Tap Resend Code to get a fresh SMS code.');
        return;
      }
      const cred = await loginPhoneConfirm.confirm(cleanCode);
      const idToken = await cred.user.getIdToken(true);
      void reportPhoneOtpAttemptApi({phone: loginCodeTarget, purpose: 'login', success: true}).catch(() => {});
      void syncFirebaseAccountApi(idToken, cred.user.displayName || undefined);
      await finalizeAuthenticatedUser(cred.user, idToken, 'phone_otp', {
        phoneOverride: loginCodeTarget,
      });
    } catch (err) {
      const fbCode = getFirebaseErrorCode(err);
      if (fbCode === 'auth/invalid-verification-code') {
        setOtpWrongHighlight(true);
        try {
          const attempt = await reportPhoneOtpAttemptApi({
            phone: loginCodeTarget,
            purpose: 'login',
            success: false,
          });
          setError(attempt.error || 'Wrong Code');
        } catch (lockErr) {
          setError(mapFirebaseAuthError(lockErr).message);
          setLoginCodeSent(false);
          setLoginPhoneConfirm(null);
        }
      } else if (fbCode === 'auth/code-expired') {
        setError('Code expired (5 minutes limit). Please tap Resend Code.');
      } else {
        if (err instanceof OtpApiError && (err.code === 'WRONG_CODE' || err.code === 'OTP_LOCKED')) {
          setOtpWrongHighlight(true);
          if (err.code === 'OTP_LOCKED') {
            setLoginCodeSent(false);
            setLoginOtpDigits('');
          }
        }
        setError(mapFirebaseAuthError(err).message);
      }
    } finally {
      setLoading(false);
    }
  }

  // =========================================================================
  // 3. SIGNUP — OTP CODE (Name + Gmail/Phone + Password -> Send Code -> Verify)
  // =========================================================================
  async function sendSignupCodeInternal(isResend: boolean) {
    setError(null);
    setProviderHelp(null);
    setInfoMsg(null);
    setOtpWrongHighlight(false);

    const trimmedName = regName.trim();
    if (trimmedName.length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (regPassword.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (regMode === 'email') {
      const trimmedEmail = regEmail.trim();
      if (!trimmedEmail) {
        setError('Please enter your Gmail or email address first.');
        return;
      }
      const emailCheck = validateRealEmail(trimmedEmail);
      if (!emailCheck.valid) {
        setError(emailCheck.error);
        return;
      }
      if (isResend) setResending(true);
      else setLoading(true);
      try {
        const res = await sendOtpCodeApi({
          channel: 'email',
          contact: emailCheck.email,
          purpose: 'signup',
        });
        const displayDest = res.maskedDestination || res.destination || emailCheck.email;
        setRegOtpChallengeId(res.challengeId);
        setRegOtpTarget(emailCheck.email);
        setRegOtpStep(true);
        setRegOtpDigits('');
        setResendCooldown(res.resendCooldownSeconds || OTP_RESEND_SECONDS);
        setOtpExpiresLeft(res.expiresInSeconds || OTP_EXPIRE_SECONDS);
        setInfoMsg(`6-digit verification code sent to ${displayDest}. Check your inbox (or Spam) — valid for 5 minutes.`);
      } catch (err) {
        if (err instanceof OtpApiError && err.code === 'OTP_COOLDOWN' && err.retryAfterSeconds) {
          setResendCooldown(err.retryAfterSeconds);
        }
        setError(mapFirebaseAuthError(err).message);
      } finally {
        setLoading(false);
        setResending(false);
      }
      return;
    }

    // Phone Signup (Real Firebase Phone Auth SMS)
    const phoneCheck = validateRealPhone(regPhone, regCountryCode);
    if (!phoneCheck.valid) {
      setError(phoneCheck.error);
      return;
    }
    if (isResend) setResending(true);
    else setLoading(true);
    try {
      await checkPhoneAccountApi({phone: phoneCheck.phone, purpose: 'signup'});
      const confirmation = await sendFirebasePhoneOtp(
        phoneCheck.phone,
        'firebase-recaptcha-container',
      );
      setRegPhoneConfirm(confirmation);
      setRegOtpTarget(phoneCheck.phone);
      setRegOtpStep(true);
      setRegOtpDigits('');
      setResendCooldown(OTP_RESEND_SECONDS);
      setOtpExpiresLeft(OTP_EXPIRE_SECONDS);
      setInfoMsg(`6-digit SMS code sent to ${phoneCheck.phone}. Valid for 5 minutes.`);
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/billing-not-enabled' ||
        code === 'auth/configuration-not-found'
      ) {
        setProviderHelp('phone');
        setError(
          'Firebase Phone SMS Auth is not enabled yet. Enable Phone provider in Firebase Console, or sign up with Gmail.',
        );
      } else {
        setError(mapFirebaseAuthError(err).message);
      }
    } finally {
      setLoading(false);
      setResending(false);
    }
  }

  async function handleSignupFormSubmit(e: FormEvent) {
    e.preventDefault();
    if (!regOtpStep) {
      await sendSignupCodeInternal(false);
      return;
    }

    setError(null);
    setOtpWrongHighlight(false);

    if (otpExpiresLeft <= 0) {
      setError('Code expired (5 minutes limit). Please tap Resend Code.');
      return;
    }

    const cleanCode = regOtpDigits.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setError('Enter the 6-digit code sent to you.');
      return;
    }

    const trimmedName = regName.trim();
    setLoading(true);
    setAuthFlowHold(true);
    try {
      if (regMode === 'email') {
        // Step A: Verify 6-digit OTP on server (consumes OTP code immediately — one-time use)
        const verified = await verifyOtpCodeApi({
          challengeId: regOtpChallengeId,
          code: cleanCode,
          purpose: 'signup',
        });

        // Step B: Complete server signup & get unique Firebase Auth bridge secret
        const completed = await completeEmailSignupOtpApi({
          name: trimmedName,
          email: regOtpTarget,
          password: regPassword,
          verificationToken: verified.verificationToken,
        });

        // Step C: Create real Firebase Auth user (NO verification link sent!)
        const {user, idToken} = await createFirebaseEmailAccountAfterOtp(
          completed.firebaseEmail,
          completed.firebaseSecret,
          trimmedName,
        );
        await linkFirebaseUidApi(idToken);
        await finalizeAuthenticatedUser(user, idToken, 'email_otp', {
          nameOverride: trimmedName,
          emailOverride: regOtpTarget,
          otpAudit: verified.otpAudit,
        });
        return;
      }

      // Phone Signup Verification via Real Firebase Phone Auth
      if (!regPhoneConfirm) {
        setError('Tap Resend Code to receive a new SMS code.');
        return;
      }
      const cred = await regPhoneConfirm.confirm(cleanCode);
      const idToken = await cred.user.getIdToken(true);
      const completed = await completePhoneSignupOtpApi({
        name: trimmedName,
        phone: regOtpTarget,
        password: regPassword,
        firebaseIdToken: idToken,
      });

      // Link internal email/password bridge onto the SAME Firebase Phone UID so Phone+Password login works
      await linkPhoneAccountEmailBridge(cred.user, completed.firebaseEmail, completed.firebaseSecret);
      const freshToken = await cred.user.getIdToken(true);

      await finalizeAuthenticatedUser(cred.user, freshToken, 'phone_otp', {
        nameOverride: trimmedName,
        phoneOverride: regOtpTarget,
      });
    } catch (err) {
      const fbCode = getFirebaseErrorCode(err);
      if (fbCode === 'auth/invalid-verification-code') {
        setOtpWrongHighlight(true);
        try {
          const attempt = await reportPhoneOtpAttemptApi({
            phone: regOtpTarget,
            purpose: 'signup',
            success: false,
          });
          setError(attempt.error || 'Wrong Code');
        } catch (lockErr) {
          setError(mapFirebaseAuthError(lockErr).message);
          setRegOtpStep(false);
          setRegPhoneConfirm(null);
        }
      } else if (fbCode === 'auth/code-expired') {
        setError('Code expired (5 minutes limit). Please tap Resend Code.');
      } else {
        if (err instanceof OtpApiError && (err.code === 'WRONG_CODE' || err.code === 'OTP_LOCKED')) {
          setOtpWrongHighlight(true);
          if (err.code === 'OTP_LOCKED') {
            setRegOtpStep(false);
            setRegOtpDigits('');
          }
        }
        const mapped = mapFirebaseAuthError(err);
        setError(mapped.message);
        if (mapped.needsProviderEnable) setProviderHelp(mapped.needsProviderEnable);
      }
    } finally {
      setAuthFlowHold(false);
      setLoading(false);
    }
  }

  // =========================================================================
  // 4. FORGOT PASSWORD — 3-STEP OTP CODE FLOW (NO LINK!)
  // =========================================================================
  async function sendForgotCodeInternal(isResend: boolean) {
    setError(null);
    setProviderHelp(null);
    setInfoMsg(null);
    setOtpWrongHighlight(false);

    if (forgotChannel === 'email') {
      const trimmedEmail = forgotEmail.trim();
      if (!trimmedEmail) {
        setError('Please enter your registered Gmail or email address first.');
        return;
      }
      const emailCheck = validateRealEmail(trimmedEmail);
      if (!emailCheck.valid) {
        setError(emailCheck.error);
        return;
      }
      if (isResend) setResending(true);
      else setLoading(true);
      try {
        const res = await sendOtpCodeApi({
          channel: 'email',
          contact: emailCheck.email,
          purpose: 'forgot',
        });
        const displayDest = res.maskedDestination || res.destination || emailCheck.email;
        setForgotChallengeId(res.challengeId);
        setForgotTarget(emailCheck.email);
        setForgotStep('verify');
        setForgotOtpDigits('');
        setResendCooldown(res.resendCooldownSeconds || OTP_RESEND_SECONDS);
        setOtpExpiresLeft(res.expiresInSeconds || OTP_EXPIRE_SECONDS);
        setInfoMsg(`6-digit reset code sent to ${displayDest}. Check your inbox (or Spam) — valid for 5 minutes.`);
      } catch (err) {
        if (err instanceof OtpApiError && err.code === 'OTP_COOLDOWN' && err.retryAfterSeconds) {
          setResendCooldown(err.retryAfterSeconds);
        }
        setError(mapFirebaseAuthError(err).message);
      } finally {
        setLoading(false);
        setResending(false);
      }
      return;
    }

    // Phone Forgot Password (Real Firebase Phone Auth SMS)
    const phoneCheck = validateRealPhone(forgotPhone, forgotCountryCode);
    if (!phoneCheck.valid) {
      setError(phoneCheck.error);
      return;
    }
    if (isResend) setResending(true);
    else setLoading(true);
    try {
      await checkPhoneAccountApi({phone: phoneCheck.phone, purpose: 'forgot'});
      const confirmation = await sendFirebasePhoneOtp(
        phoneCheck.phone,
        'firebase-recaptcha-container',
      );
      setForgotPhoneConfirm(confirmation);
      setForgotTarget(phoneCheck.phone);
      setForgotStep('verify');
      setForgotOtpDigits('');
      setResendCooldown(OTP_RESEND_SECONDS);
      setOtpExpiresLeft(OTP_EXPIRE_SECONDS);
      setInfoMsg(`6-digit SMS reset code sent to ${phoneCheck.phone}. Valid for 5 minutes.`);
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/billing-not-enabled' ||
        code === 'auth/configuration-not-found'
      ) {
        setProviderHelp('phone');
        setError(
          'Firebase Phone SMS Auth is not enabled yet. Enable Phone provider in Firebase Console, or use Gmail.',
        );
      } else {
        setError(mapFirebaseAuthError(err).message);
      }
    } finally {
      setLoading(false);
      setResending(false);
    }
  }

  async function handleForgotVerifyCode(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setOtpWrongHighlight(false);

    if (otpExpiresLeft <= 0) {
      setError('Code expired (5 minutes limit). Please tap Resend Code.');
      return;
    }

    const cleanCode = forgotOtpDigits.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setError('Enter the 6-digit code to continue.');
      return;
    }

    setLoading(true);
    try {
      if (forgotChannel === 'email') {
        const res = await verifyOtpCodeApi({
          challengeId: forgotChallengeId,
          code: cleanCode,
          purpose: 'forgot',
        });
        setForgotVerificationToken(res.verificationToken);
        setForgotStep('new-password');
        setInfoMsg('Code verified! Enter your new password below.');
        return;
      }

      if (!forgotPhoneConfirm) {
        setError('Tap Resend Code to get a new SMS code.');
        return;
      }
      // Hold auto-login while Phone Auth confirms identity for password reset
      setAuthFlowHold(true);
      try {
        const cred = await forgotPhoneConfirm.confirm(cleanCode);
        const idToken = await cred.user.getIdToken(true);
        void reportPhoneOtpAttemptApi({phone: forgotTarget, purpose: 'forgot', success: true}).catch(() => {});
        setForgotFirebaseIdToken(idToken);
        setForgotStep('new-password');
        setInfoMsg('Phone code verified! Enter your new password below.');
      } finally {
        // Sign out the temporary recovery Firebase session right after capturing verified idToken
        await signOutFirebase();
        setAuthFlowHold(false);
      }
    } catch (err) {
      const fbCode = getFirebaseErrorCode(err);
      if (fbCode === 'auth/invalid-verification-code') {
        setOtpWrongHighlight(true);
        try {
          const attempt = await reportPhoneOtpAttemptApi({
            phone: forgotTarget,
            purpose: 'forgot',
            success: false,
          });
          setError(attempt.error || 'Wrong Code');
        } catch (lockErr) {
          setError(mapFirebaseAuthError(lockErr).message);
          setForgotStep('contact');
          setForgotPhoneConfirm(null);
        }
      } else if (fbCode === 'auth/code-expired') {
        setError('Code expired (5 minutes limit). Please tap Resend Code.');
      } else {
        if (err instanceof OtpApiError && (err.code === 'WRONG_CODE' || err.code === 'OTP_LOCKED')) {
          setOtpWrongHighlight(true);
          if (err.code === 'OTP_LOCKED') {
            setForgotStep('contact');
            setForgotOtpDigits('');
          }
        }
        setError(mapFirebaseAuthError(err).message);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotChangePassword(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (forgotNewPassword.length < 6) {
      setError('New password must be at least 6 characters long.');
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setError('New Password and Confirm Password do not match.');
      return;
    }
    if (forgotChannel === 'email' && !forgotVerificationToken) {
      setError('Verify your 6-digit code first.');
      setForgotStep('contact');
      return;
    }
    if (forgotChannel === 'phone' && !forgotFirebaseIdToken) {
      setError('Verify your 6-digit SMS code first.');
      setForgotStep('contact');
      return;
    }

    setLoading(true);
    try {
      await resetPasswordWithOtpApi({
        channel: forgotChannel,
        contact: forgotTarget,
        verificationToken: forgotChannel === 'email' ? forgotVerificationToken : undefined,
        firebaseIdToken: forgotChannel === 'phone' ? forgotFirebaseIdToken : undefined,
        newPassword: forgotNewPassword,
      });

      const targetToPrefill = forgotTarget;
      setForgotStep('contact');
      setForgotOtpDigits('');
      setForgotVerificationToken('');
      setForgotFirebaseIdToken('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');

      setLoginMode('password');
      setLoginIdentifier(targetToPrefill);
      setLoginPassword('');
      setLoginSuccessMsg('Password changed successfully! Sign in with your new password.');
      onNavigateAuth('login');
    } catch (err) {
      setError(mapFirebaseAuthError(err).message);
    } finally {
      setLoading(false);
    }
  }

  // ---- GOOGLE SIGN-IN (INSTANT) ----
  async function handleGoogleAuth() {
    if (googleAuthInFlightRef.current || googleBusy) return;
    googleAuthInFlightRef.current = true;
    setError(null);
    setProviderHelp(null);
    setGoogleBusy(true);
    try {
      const {user, idToken} = await signInWithGooglePopup();
      if (!user.emailVerified) {
        setError('Your Google account must have a verified email address.');
        return;
      }
      void syncFirebaseAccountApi(idToken, regName.trim() || user.displayName || undefined);
      await finalizeAuthenticatedUser(user, idToken, 'google', {
        nameOverride: regName.trim() || undefined,
      });
    } catch (err) {
      const mapped = mapFirebaseAuthError(err);
      setError(mapped.message);
    } finally {
      googleAuthInFlightRef.current = false;
      setGoogleBusy(false);
    }
  }

  function handleSelectSavedAccount(acc: VaultAccountRecord) {
    setError(null);
    setLoginSuccessMsg(null);
    if (acc.email) {
      setLoginIdentifier(acc.email);
      setLoginCodeEmail(acc.email);
    } else if (acc.phone) {
      setLoginIdentifier(acc.phone);
    }
    if (acc.authMethod === 'google') {
      void handleGoogleAuth();
      return;
    }
    setLoginMode('password');
    window.setTimeout(() => {
      document.getElementById('login-password')?.focus();
    }, 40);
  }

  async function handleRemoveSavedAccount(e: MouseEvent, vaultId: string) {
    e.stopPropagation();
    await removeVaultAccount(vaultId).catch(() => {});
    setSavedAccounts((prev) => prev.filter((item) => item.id !== vaultId));
  }

  const regStrength = computePasswordStrength(regPassword);
  const forgotStrength = computePasswordStrength(forgotNewPassword);

  const selectedRegCountry =
    COUNTRY_CODES.find((c) => c.code === regCountryCode) || COUNTRY_CODES[0];
  const selectedForgotCountry =
    COUNTRY_CODES.find((c) => c.code === forgotCountryCode) || COUNTRY_CODES[0];
  const selectedLoginCountry =
    COUNTRY_CODES.find((c) => c.code === loginCodeCountry) || COUNTRY_CODES[0];

  return (
    <div className="min-h-screen bg-[#F4F6F9] dark:bg-[#0E1014] text-[#0F172A] dark:text-[#F1F5F9] flex flex-col">
      <div id="firebase-recaptcha-container" className="hidden" />

      {/* Minimal clean entry top bar */}
      <header className="w-full border-b border-[#E5E8EE] dark:border-[#252A34] bg-white/90 dark:bg-[#16191F]/90 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onNavigateAuth('login')}
            className="text-2xl font-display font-extrabold tracking-tight text-[#1877F2] dark:text-[#3B82F6] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Verve
          </button>

          <nav className="hidden sm:flex items-center gap-6 text-sm font-medium text-[#4B5563] dark:text-[#9CA3AF]">
            <button
              type="button"
              onClick={() => onNavigateAuth('login')}
              className={`hover:text-[#111827] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                authView === 'login' ? 'text-[#1877F2] dark:text-[#3B82F6] font-semibold' : ''
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onNavigateAuth('register')}
              className={`hover:text-[#111827] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                authView === 'register' ? 'text-[#1877F2] dark:text-[#3B82F6] font-semibold' : ''
              }`}
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={() => onNavigateAuth('forgot-password')}
              className={`hover:text-[#111827] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                authView === 'forgot-password' || authView === 'reset-password'
                  ? 'text-[#1877F2] dark:text-[#3B82F6] font-semibold'
                  : ''
              }`}
            >
              Password Recovery
            </button>
            <button
              type="button"
              onClick={() => setContactModalOpen(true)}
              className="hover:text-[#111827] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Contact Us
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setContactModalOpen(true)}
              className="sm:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#1877F2] dark:text-[#60A5FA] hover:bg-[#F0F2F5] dark:hover:bg-[#2E3035] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Mail className="w-4 h-4" />
              <span>Contact</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium text-[#374151] dark:text-[#D1D5DB] hover:bg-[#F0F2F5] dark:hover:bg-[#2E3035] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main 2-column entry stage */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-14 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          {/* Left brand showcase */}
          <section className="lg:col-span-7 flex flex-col justify-between gap-6">
            <div className="space-y-4 max-w-xl">
              <h1
                className="text-3xl sm:text-4xl lg:text-5xl font-display font-bold tracking-tight text-[#111827] dark:text-white leading-[1.12]"
                style={{textWrap: 'balance'}}
              >
                Stay close to the people and moments that matter.
              </h1>
              <p className="text-base sm:text-lg text-[#4B5563] dark:text-[#9CA3AF] leading-relaxed">
                Verified accounts protected with 6-digit OTP codes. Share photos, videos, real-time messages, and Messenger-style audio &amp; video calls.
              </p>
            </div>

            <div className="relative w-full aspect-[16/9] rounded-2xl overflow-hidden border border-[#E4E6EB] dark:border-[#2E3035] bg-[#1E293B]">
              <CoverImage
                src={PRESET_COVERS[0].url}
                alt="Pacific coastline overlooking minimalist architecture"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent p-5 sm:p-6">
                <p className="text-white text-sm sm:text-base font-medium">
                  Permanent profiles, posts, friends, real-time chat, and live audio &amp; video calling.
                </p>
                <p className="text-white/75 text-xs sm:text-sm mt-1">
                  Your account stays signed in across refreshes and never loses your data.
                </p>
              </div>
            </div>
          </section>

          {/* Right auth card */}
          <section className="lg:col-span-5 flex items-center">
            <div className="w-full bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-6 sm:p-8 shadow-[0_8px_28px_rgba(15,23,42,0.06)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.35)]">
              {/* Switcher between Sign In and Create Account */}
              {(authView === 'login' || authView === 'register') && (
                <div
                  role="tablist"
                  aria-label="Authentication mode"
                  className="grid grid-cols-2 gap-1 p-1 mb-6 rounded-xl bg-[#F0F2F5] dark:bg-[#121316]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authView === 'login'}
                    onClick={() => onNavigateAuth('login')}
                    className={`py-2.5 px-4 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      authView === 'login'
                        ? 'bg-white dark:bg-[#2A2D32] text-[#111827] dark:text-white shadow-xs'
                        : 'text-[#65676B] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authView === 'register'}
                    onClick={() => onNavigateAuth('register')}
                    className={`py-2.5 px-4 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      authView === 'register'
                        ? 'bg-white dark:bg-[#2A2D32] text-[#111827] dark:text-white shadow-xs'
                        : 'text-[#65676B] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white'
                    }`}
                  >
                    Create Account
                  </button>
                </div>
              )}

              {/* Success / Info banner */}
              {(loginSuccessMsg || infoMsg) && (
                <div className="mb-4 flex items-start gap-2.5 p-3.5 rounded-xl bg-[#ECFDF5] dark:bg-[#0F2E22] border border-[#A7F3D0] dark:border-[#166534] text-[#065F46] dark:text-[#A7F3D0] text-xs leading-relaxed">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#16A34A] dark:text-[#4ADE80]" />
                  <span>{loginSuccessMsg || infoMsg}</span>
                </div>
              )}

              {/* Error banner */}
              {error && (
                <div
                  role="alert"
                  className="mb-4 flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FEF2F2] dark:bg-[#3B181A] border border-[#FECACA] dark:border-[#7F1D1D] text-[#B91C1C] dark:text-[#FCA5A5] text-sm"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-2 flex-1">
                    <p>{error}</p>
                    {providerHelp && (
                      <a
                        href={FIREBASE_CONSOLE_AUTH_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold underline text-[#B91C1C] dark:text-[#FCA5A5]"
                      >
                        <span>
                          Open Firebase Sign-in Providers ({providerHelp === 'email' ? 'Email/Password' : 'Phone'})
                        </span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              )}

              {/* ============================================================
                  VIEW 1: SIGN IN (Password OR Login with 6-digit Code)
                 ============================================================ */}
              {authView === 'login' && (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-xl font-display font-bold text-[#111827] dark:text-white">
                      {loginMode === 'code' ? 'Login with Code' : 'Welcome back'}
                    </h2>
                    <p className="text-sm text-[#65676B] dark:text-[#9CA3AF] mt-1">
                      {loginMode === 'code'
                        ? 'Get a 6-digit one-time code on your Gmail or phone number to sign in.'
                        : 'Sign in with your Gmail / phone number and password, or use a 6-digit code.'}
                    </p>
                  </div>

                  {savedAccounts.length > 0 && loginMode === 'password' && (
                    <div className="space-y-2 pb-1">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#65676B] dark:text-[#9CA3AF]">
                        Recent accounts ({savedAccounts.length})
                      </p>
                      <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                        {savedAccounts.map((acc) => (
                          <div
                            key={acc.id}
                            onClick={() => handleSelectSavedAccount(acc)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleSelectSavedAccount(acc);
                              }
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-[#F8F9FA] dark:bg-[#121316] hover:bg-[#EFF6FF] dark:hover:bg-[#1E2430] border border-[#E5E8EE] dark:border-[#252A34] flex items-center justify-between gap-2.5 transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar src={acc.avatar_url} name={acc.name} size="sm" />
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-[#111827] dark:text-white truncate">
                                  {acc.name}
                                </p>
                                <p className="text-xs text-[#65676B] dark:text-[#9CA3AF] truncate">
                                  {acc.email || acc.phone || 'Verified account'}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              title="Remove from list"
                              aria-label={`Remove ${acc.name}`}
                              onClick={(e) => handleRemoveSavedAccount(e, acc.id)}
                              className="p-1 rounded-full text-[#94A3B8] hover:text-[#DC2626] hover:bg-[#FEE2E2] dark:hover:bg-[#3B181A] transition-colors cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {pending2fa ? (
                    <form onSubmit={handleVerifyLogin2fa} className="space-y-4">
                      <div className="p-3.5 rounded-xl bg-[#ECFDF5] dark:bg-[#052E16]/50 border border-[#A7F3D0] dark:border-[#166534] flex items-start gap-2.5">
                        <ShieldCheck className="w-5 h-5 text-[#16A34A] dark:text-[#4ADE80] shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <p className="text-sm font-semibold text-[#065F46] dark:text-[#A7F3D0]">
                            Two-Factor Verification Required
                          </p>
                          <p className="text-xs text-[#047857] dark:text-[#86EFAC]">
                            Confirm your identity with your 2FA method or a backup recovery code.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {pending2fa.methods.map((method) => (
                          <button
                            key={method}
                            type="button"
                            onClick={() => {
                              setError(null);
                              setTwoFaCodeInput('');
                              setPending2fa((prev) =>
                                prev ? {...prev, activeMode: method} : null,
                              );
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                              pending2fa.activeMode === method
                                ? 'bg-[#16A34A] text-white'
                                : 'bg-[#F1F5F9] dark:bg-[#232732] text-[#334155] dark:text-[#CBD5E1]'
                            }`}
                          >
                            {method === 'authenticator'
                              ? 'Authenticator App'
                              : method === 'sms'
                                ? 'SMS OTP'
                                : 'Email OTP'}
                          </button>
                        ))}
                        {pending2fa.hasRecoveryCodes && (
                          <button
                            type="button"
                            onClick={() => {
                              setError(null);
                              setTwoFaCodeInput('');
                              setPending2fa((prev) =>
                                prev ? {...prev, activeMode: 'recovery'} : null,
                              );
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                              pending2fa.activeMode === 'recovery'
                                ? 'bg-[#0F172A] dark:bg-[#2563EB] text-white'
                                : 'bg-[#F1F5F9] dark:bg-[#232732] text-[#334155] dark:text-[#CBD5E1]'
                            }`}
                          >
                            Recovery Code
                          </button>
                        )}
                      </div>

                      {(pending2fa.activeMode === 'email' || pending2fa.activeMode === 'sms') && (
                        <div className="flex items-center justify-between gap-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
                          <span>
                            {pending2fa.activeMode === 'email'
                              ? `Destination: ${pending2fa.maskedEmail || 'Registered email'}`
                              : `Destination: ${pending2fa.maskedPhone || 'Registered phone'}`}
                          </span>
                          <button
                            type="button"
                            disabled={twoFaSending}
                            onClick={() =>
                              handleSendLogin2faCode(
                                pending2fa.activeMode === 'sms' ? 'sms' : 'email',
                              )
                            }
                            className="font-semibold text-[#1877F2] dark:text-[#60A5FA] hover:underline disabled:opacity-50 cursor-pointer"
                          >
                            {twoFaSending ? 'Sending...' : 'Send / Resend Code'}
                          </button>
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor="login-2fa-code"
                          className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB] mb-1.5"
                        >
                          {pending2fa.activeMode === 'recovery'
                            ? 'Backup Recovery Code (e.g. ABCD-EFGH)'
                            : pending2fa.activeMode === 'authenticator'
                              ? '6-Digit Authenticator Code'
                              : pending2fa.activeMode === 'sms'
                                ? '6-Digit SMS Code'
                                : '6-Digit Email Code'}
                        </label>
                        <input
                          id="login-2fa-code"
                          type="text"
                          autoFocus
                          required
                          value={twoFaCodeInput}
                          onChange={(e) => setTwoFaCodeInput(e.target.value)}
                          placeholder={
                            pending2fa.activeMode === 'recovery' ? 'XXXX-XXXX' : '123456'
                          }
                          className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm font-mono tracking-widest text-center text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#16A34A]"
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPending2fa(null);
                            setTwoFaCodeInput('');
                            setError(null);
                            setInfoMsg(null);
                          }}
                          className="h-11 px-4 rounded-xl bg-[#F1F5F9] dark:bg-[#232732] hover:bg-[#E2E8F0] dark:hover:bg-[#2D3342] text-sm font-semibold text-[#0F172A] dark:text-white cursor-pointer"
                        >
                          Back
                        </button>
                        <button
                          type="submit"
                          disabled={loading}
                          className="flex-1 h-11 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
                        >
                          {loading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <ShieldCheck className="w-4 h-4" />
                          )}
                          <span>{loading ? 'Verifying...' : 'Verify & Sign In'}</span>
                        </button>
                      </div>
                    </form>
                  ) : loginMode === 'password' ? (
                    <form onSubmit={handlePasswordLogin} className="space-y-4">
                      <div>
                        <label
                          htmlFor="login-identifier"
                          className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB] mb-1.5"
                        >
                          Gmail / Phone Number
                        </label>
                        <input
                          id="login-identifier"
                          type="text"
                          required
                          autoComplete="username"
                          value={loginIdentifier}
                          onChange={(e) => setLoginIdentifier(e.target.value)}
                          placeholder="name@gmail.com or +8801712345678"
                          className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label
                            htmlFor="login-password"
                            className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB]"
                          >
                            Password
                          </label>
                          <button
                            type="button"
                            onClick={() => onNavigateAuth('forgot-password')}
                            className="text-xs font-semibold text-[#1877F2] dark:text-[#60A5FA] hover:underline cursor-pointer"
                          >
                            Forgot password?
                          </button>
                        </div>
                        <div className="relative">
                          <input
                            id="login-password"
                            type={showLoginPassword ? 'text' : 'password'}
                            required
                            autoComplete="current-password"
                            value={loginPassword}
                            onChange={(e) => setLoginPassword(e.target.value)}
                            placeholder="Enter your password"
                            className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowLoginPassword((v) => !v)}
                            aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#64748B] dark:text-[#94A3B8] cursor-pointer"
                          >
                            {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={loading || googleBusy}
                        className="w-full h-11 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        {loading ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ArrowRight className="w-4 h-4" />
                        )}
                        <span>{loading ? 'Signing in...' : 'Sign In'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={loading || googleBusy}
                        onClick={() => {
                          setError(null);
                          setInfoMsg(null);
                          setLoginSuccessMsg(null);
                          setLoginMode('code');
                          setLoginCodeSent(false);
                          setLoginOtpDigits('');
                          if (loginIdentifier.includes('@')) {
                            setLoginCodeChannel('email');
                            setLoginCodeEmail(loginIdentifier);
                          }
                        }}
                        className="w-full h-11 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342] text-[#0F172A] dark:text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        <ShieldCheck className="w-4 h-4 text-[#1877F2] dark:text-[#60A5FA]" />
                        <span>Login with Code</span>
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleLoginWithCodeSubmit} className="space-y-4">
                      {!loginCodeSent ? (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#4B5563] dark:text-[#9CA3AF]">
                              Send 6-digit code to:
                            </span>
                            <div className="inline-flex rounded-lg bg-[#F0F2F5] dark:bg-[#121316] p-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setLoginCodeChannel('email');
                                  setError(null);
                                }}
                                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                                  loginCodeChannel === 'email'
                                    ? 'bg-white dark:bg-[#2A2D32] text-[#0F172A] dark:text-white shadow-xs'
                                    : 'text-[#64748B] dark:text-[#94A3B8]'
                                }`}
                              >
                                <Mail className="w-3.5 h-3.5" />
                                <span>Gmail</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setLoginCodeChannel('phone');
                                  setError(null);
                                }}
                                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                                  loginCodeChannel === 'phone'
                                    ? 'bg-white dark:bg-[#2A2D32] text-[#0F172A] dark:text-white shadow-xs'
                                    : 'text-[#64748B] dark:text-[#94A3B8]'
                                }`}
                              >
                                <Phone className="w-3.5 h-3.5" />
                                <span>Phone</span>
                              </button>
                            </div>
                          </div>

                          {loginCodeChannel === 'email' ? (
                            <div>
                              <label
                                htmlFor="login-code-email"
                                className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB] mb-1.5"
                              >
                                Registered Gmail / Email
                              </label>
                              <input
                                id="login-code-email"
                                type="email"
                                required
                                value={loginCodeEmail}
                                onChange={(e) => setLoginCodeEmail(e.target.value)}
                                placeholder="name@gmail.com"
                                className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                              />
                            </div>
                          ) : (
                            <div>
                              <label
                                htmlFor="login-code-phone"
                                className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB] mb-1.5"
                              >
                                Registered Phone Number
                              </label>
                              <div className="flex items-center gap-2">
                                <select
                                  value={loginCodeCountry}
                                  onChange={(e) => setLoginCodeCountry(e.target.value)}
                                  className="h-11 px-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-xs font-semibold text-[#0F172A] dark:text-white"
                                >
                                  {COUNTRY_CODES.map((c) => (
                                    <option key={c.code} value={c.code}>
                                      {c.label}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  id="login-code-phone"
                                  type="tel"
                                  required
                                  value={loginCodePhone}
                                  onChange={(e) => setLoginCodePhone(e.target.value)}
                                  placeholder={selectedLoginCountry.placeholder}
                                  className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                                />
                              </div>
                            </div>
                          )}

                          <button
                            type="submit"
                            disabled={loading}
                            className="w-full h-11 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
                          >
                            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                            <span>{loading ? 'Sending Code...' : 'Send Code'}</span>
                          </button>
                        </>
                      ) : (
                        <div className="space-y-4">
                          <div className="flex items-center justify-between text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                            <span>
                              Code sent to{' '}
                              <strong className="text-[#0F172A] dark:text-white">{loginCodeTarget}</strong>
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 font-mono font-semibold ${
                                otpExpiresLeft <= 0
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-[#1877F2] dark:text-[#60A5FA]'
                              }`}
                            >
                              <Clock className="w-3.5 h-3.5" />
                              {otpExpiresLeft > 0 ? formatTimerMMSS(otpExpiresLeft) : 'Expired'}
                            </span>
                          </div>

                          <OtpCodeInput
                            value={loginOtpDigits}
                            onChange={(val) => {
                              setLoginOtpDigits(val);
                              setOtpWrongHighlight(false);
                            }}
                            disabled={loading}
                            hasError={otpWrongHighlight}
                            idPrefix="login-otp"
                          />

                          <button
                            type="submit"
                            disabled={loading || loginOtpDigits.length < 6 || otpExpiresLeft <= 0}
                            className="w-full h-11 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
                          >
                            {loading ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <ShieldCheck className="w-4 h-4" />
                            )}
                            <span>{loading ? 'Verifying...' : 'Verify'}</span>
                          </button>

                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <button
                              type="button"
                              disabled={resendCooldown > 0 || resending}
                              onClick={() => void sendLoginCodeInternal(true)}
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1877F2] dark:text-[#60A5FA] disabled:text-[#94A3B8] hover:underline cursor-pointer disabled:cursor-not-allowed"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                              <span>
                                {resending
                                  ? 'Resending...'
                                  : resendCooldown > 0
                                    ? `Resend Code - ${resendCooldown}s`
                                    : 'Resend Code'}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setLoginCodeSent(false);
                                setLoginOtpDigits('');
                                setError(null);
                                setInfoMsg(null);
                              }}
                              className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                            >
                              Change contact
                            </button>
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setLoginMode('password');
                          setLoginCodeSent(false);
                          setLoginOtpDigits('');
                          setError(null);
                          setInfoMsg(null);
                        }}
                        className="w-full py-1.5 text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                      >
                        Use Password instead
                      </button>
                    </form>
                  )}

                  <div className="relative py-1">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-[#E5E8EE] dark:border-[#252A34]" />
                    </div>
                    <div className="relative flex justify-center text-xs">
                      <span className="px-2.5 bg-white dark:bg-[#16191F] text-[#64748B] dark:text-[#94A3B8]">
                        or
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={loading || googleBusy}
                    onClick={handleGoogleAuth}
                    className="w-full h-11 rounded-xl bg-white dark:bg-[#1E222A] hover:bg-[#F8FAFC] dark:hover:bg-[#262B35] border border-[#CBD5E1] dark:border-[#334155] text-sm font-semibold text-[#0F172A] dark:text-white flex items-center justify-center gap-2.5 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {googleBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <GoogleMark />}
                    <span>{googleBusy ? 'Connecting Google...' : 'Continue with Google'}</span>
                  </button>

                  <p className="text-center text-xs text-[#64748B] dark:text-[#94A3B8] pt-1">
                    New to Verve?{' '}
                    <button
                      type="button"
                      onClick={() => onNavigateAuth('register')}
                      className="font-semibold text-[#1877F2] dark:text-[#60A5FA] hover:underline cursor-pointer"
                    >
                      Create a verified account
                    </button>
                  </p>
                </div>
              )}

              {/* ============================================================
                  VIEW 2: CREATE ACCOUNT — 6-DIGIT OTP CODE SYSTEM (NO LINKS)
                 ============================================================ */}
              {authView === 'register' && (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-xl font-display font-bold text-[#111827] dark:text-white">
                      {regOtpStep ? 'Enter 6-digit Code' : 'Create verified account'}
                    </h2>
                    <p className="text-sm text-[#65676B] dark:text-[#9CA3AF] mt-1">
                      {regOtpStep
                        ? `Enter the 6-digit code sent to ${regOtpTarget} to open your account.`
                        : 'Enter your name, Gmail or phone number, and password to get a 6-digit verification code.'}
                    </p>
                  </div>

                  {!regOtpStep ? (
                    <form onSubmit={handleSignupFormSubmit} className="space-y-3.5">
                      {/* Email vs Phone mode toggle */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#4B5563] dark:text-[#9CA3AF]">
                          Verify with:
                        </span>
                        <div className="inline-flex rounded-lg bg-[#F0F2F5] dark:bg-[#121316] p-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setRegMode('email');
                              setError(null);
                              setProviderHelp(null);
                            }}
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                              regMode === 'email'
                                ? 'bg-white dark:bg-[#2A2D32] text-[#0F172A] dark:text-white shadow-xs'
                                : 'text-[#64748B] dark:text-[#94A3B8]'
                            }`}
                          >
                            <Mail className="w-3.5 h-3.5" />
                            <span>Gmail / Email</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRegMode('phone');
                              setError(null);
                              setProviderHelp(null);
                            }}
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                              regMode === 'phone'
                                ? 'bg-white dark:bg-[#2A2D32] text-[#0F172A] dark:text-white shadow-xs'
                                : 'text-[#64748B] dark:text-[#94A3B8]'
                            }`}
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>Phone SMS</span>
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="reg-name"
                          className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB] mb-1.5"
                        >
                          Full Name
                        </label>
                        <input
                          id="reg-name"
                          type="text"
                          required
                          minLength={2}
                          maxLength={60}
                          value={regName}
                          onChange={(e) => setRegName(e.target.value)}
                          placeholder="Your full name"
                          className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                        />
                      </div>

                      {regMode === 'email' ? (
                        <div>
                          <label
                            htmlFor="reg-email"
                            className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB] mb-1.5"
                          >
                            Real Gmail / Email
                          </label>
                          <input
                            id="reg-email"
                            type="email"
                            required
                            autoComplete="email"
                            value={regEmail}
                            onChange={(e) => setRegEmail(e.target.value)}
                            placeholder="name@gmail.com"
                            className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                          />
                        </div>
                      ) : (
                        <div>
                          <label
                            htmlFor="reg-phone"
                            className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB] mb-1.5"
                          >
                            Real Phone Number
                          </label>
                          <div className="flex items-center gap-2">
                            <select
                              value={regCountryCode}
                              onChange={(e) => setRegCountryCode(e.target.value)}
                              className="h-11 px-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-xs font-semibold text-[#0F172A] dark:text-white"
                            >
                              {COUNTRY_CODES.map((c) => (
                                <option key={c.code} value={c.code}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                            <input
                              id="reg-phone"
                              type="tel"
                              required
                              value={regPhone}
                              onChange={(e) => setRegPhone(e.target.value)}
                              placeholder={selectedRegCountry.placeholder}
                              className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                            />
                          </div>
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor="reg-password"
                          className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB] mb-1.5"
                        >
                          Password
                        </label>
                        <div className="relative">
                          <input
                            id="reg-password"
                            type={showRegPassword ? 'text' : 'password'}
                            required
                            minLength={6}
                            autoComplete="new-password"
                            value={regPassword}
                            onChange={(e) => setRegPassword(e.target.value)}
                            placeholder="Create a password (min 6 chars)"
                            className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowRegPassword((v) => !v)}
                            aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#64748B] dark:text-[#94A3B8] cursor-pointer"
                          >
                            {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                        {regPassword && (
                          <div className="grid grid-cols-4 gap-1.5 mt-2">
                            {[1, 2, 3, 4].map((step) => (
                              <div
                                key={step}
                                className={`h-1 rounded-full transition-colors ${
                                  regStrength >= step
                                    ? regStrength <= 1
                                      ? 'bg-red-500'
                                      : regStrength === 2
                                        ? 'bg-amber-500'
                                        : 'bg-emerald-500'
                                    : 'bg-[#E5E8EE] dark:bg-[#252A34]'
                                }`}
                              />
                            ))}
                          </div>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={loading || googleBusy}
                        className="w-full h-11 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        {loading ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-4 h-4" />
                        )}
                        <span>{loading ? 'Sending 6-Digit Code...' : 'Send Code'}</span>
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleSignupFormSubmit} className="space-y-4">
                      <div className="flex items-center justify-between text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                        <span className="font-medium">6-digit OTP Code</span>
                        <span
                          className={`inline-flex items-center gap-1 font-mono font-semibold ${
                            otpExpiresLeft <= 0
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-[#1877F2] dark:text-[#60A5FA]'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          {otpExpiresLeft > 0 ? `Expires in ${formatTimerMMSS(otpExpiresLeft)}` : 'Expired'}
                        </span>
                      </div>

                      <OtpCodeInput
                        value={regOtpDigits}
                        onChange={(val) => {
                          setRegOtpDigits(val);
                          setOtpWrongHighlight(false);
                        }}
                        disabled={loading}
                        hasError={otpWrongHighlight}
                        idPrefix="signup-otp"
                      />

                      <button
                        type="submit"
                        disabled={loading || regOtpDigits.length < 6 || otpExpiresLeft <= 0}
                        className="w-full h-11 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        {loading ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-4 h-4" />
                        )}
                        <span>{loading ? 'Verifying & Creating Account...' : 'Verify'}</span>
                      </button>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          disabled={resendCooldown > 0 || resending}
                          onClick={() => void sendSignupCodeInternal(true)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1877F2] dark:text-[#60A5FA] disabled:text-[#94A3B8] hover:underline cursor-pointer disabled:cursor-not-allowed"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                          <span>
                            {resending
                              ? 'Resending...'
                              : resendCooldown > 0
                                ? `Resend Code - ${resendCooldown}s`
                                : 'Resend Code'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setRegOtpStep(false);
                            setRegOtpDigits('');
                            setError(null);
                            setInfoMsg(null);
                          }}
                          className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                        >
                          Edit details
                        </button>
                      </div>
                    </form>
                  )}

                  {!regOtpStep && (
                    <>
                      <div className="relative py-1">
                        <div className="absolute inset-0 flex items-center">
                          <div className="w-full border-t border-[#E5E8EE] dark:border-[#252A34]" />
                        </div>
                        <div className="relative flex justify-center text-xs">
                          <span className="px-2.5 bg-white dark:bg-[#16191F] text-[#64748B] dark:text-[#94A3B8]">
                            or verify instantly
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={loading || googleBusy}
                        onClick={handleGoogleAuth}
                        className="w-full h-11 rounded-xl bg-white dark:bg-[#1E222A] hover:bg-[#F8FAFC] dark:hover:bg-[#262B35] border border-[#CBD5E1] dark:border-[#334155] text-sm font-semibold text-[#0F172A] dark:text-white flex items-center justify-center gap-2.5 disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        {googleBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <GoogleMark />}
                        <span>
                          {googleBusy ? 'Verifying with Google...' : 'Continue with Google'}
                        </span>
                      </button>

                      <p className="text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                        Already have an account?{' '}
                        <button
                          type="button"
                          onClick={() => onNavigateAuth('login')}
                          className="font-semibold text-[#1877F2] dark:text-[#60A5FA] hover:underline cursor-pointer"
                        >
                          Sign In
                        </button>
                      </p>
                    </>
                  )}
                </div>
              )}

              {/* ============================================================
                  VIEW 3: FORGOT PASSWORD — 3-STEP OTP CODE FLOW (NO LINKS)
                 ============================================================ */}
              {(authView === 'forgot-password' || authView === 'reset-password') && (
                <div className="space-y-4">
                  <button
                    type="button"
                    onClick={() => onNavigateAuth('login')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to Sign In</span>
                  </button>

                  <div>
                    <div className="w-11 h-11 rounded-xl bg-[#EFF6FF] dark:bg-[#1E3A8A]/30 text-[#1877F2] dark:text-[#60A5FA] flex items-center justify-center mb-3">
                      <KeyRound className="w-5 h-5" />
                    </div>
                    <h2 className="text-xl font-display font-bold text-[#111827] dark:text-white">
                      {forgotStep === 'contact'
                        ? 'Forgot Password?'
                        : forgotStep === 'verify'
                          ? 'Enter 6-digit Code'
                          : 'Set New Password'}
                    </h2>
                    <p className="text-sm text-[#65676B] dark:text-[#9CA3AF] mt-1">
                      {forgotStep === 'contact'
                        ? 'Enter your registered Gmail or phone number to receive a 6-digit reset code.'
                        : forgotStep === 'verify'
                          ? `Enter the 6-digit code sent to ${forgotTarget} to unlock password reset.`
                          : 'Create a strong new password for your account.'}
                    </p>
                  </div>

                  {/* Step 1: Enter Gmail or Phone Number */}
                  {forgotStep === 'contact' && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void sendForgotCodeInternal(false);
                      }}
                      className="space-y-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#4B5563] dark:text-[#9CA3AF]">
                          Receive code via:
                        </span>
                        <div className="inline-flex rounded-lg bg-[#F0F2F5] dark:bg-[#121316] p-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setForgotChannel('email');
                              setError(null);
                            }}
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                              forgotChannel === 'email'
                                ? 'bg-white dark:bg-[#2A2D32] text-[#0F172A] dark:text-white shadow-xs'
                                : 'text-[#64748B] dark:text-[#94A3B8]'
                            }`}
                          >
                            <Mail className="w-3.5 h-3.5" />
                            <span>Gmail / Email</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setForgotChannel('phone');
                              setError(null);
                            }}
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                              forgotChannel === 'phone'
                                ? 'bg-white dark:bg-[#2A2D32] text-[#0F172A] dark:text-white shadow-xs'
                                : 'text-[#64748B] dark:text-[#94A3B8]'
                            }`}
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>Phone SMS</span>
                          </button>
                        </div>
                      </div>

                      {forgotChannel === 'email' ? (
                        <div>
                          <label
                            htmlFor="forgot-email"
                            className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB] mb-1.5"
                          >
                            Registered Gmail / Email
                          </label>
                          <input
                            id="forgot-email"
                            type="email"
                            required
                            value={forgotEmail}
                            onChange={(e) => setForgotEmail(e.target.value)}
                            placeholder="name@gmail.com"
                            className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                          />
                        </div>
                      ) : (
                        <div>
                          <label
                            htmlFor="forgot-phone"
                            className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB] mb-1.5"
                          >
                            Registered Phone Number
                          </label>
                          <div className="flex items-center gap-2">
                            <select
                              value={forgotCountryCode}
                              onChange={(e) => setForgotCountryCode(e.target.value)}
                              className="h-11 px-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-xs font-semibold text-[#0F172A] dark:text-white"
                            >
                              {COUNTRY_CODES.map((c) => (
                                <option key={c.code} value={c.code}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                            <input
                              id="forgot-phone"
                              type="tel"
                              required
                              value={forgotPhone}
                              onChange={(e) => setForgotPhone(e.target.value)}
                              placeholder={selectedForgotCountry.placeholder}
                              className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                            />
                          </div>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full h-11 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span>{loading ? 'Sending 6-Digit Code...' : 'Send Code'}</span>
                      </button>
                    </form>
                  )}

                  {/* Step 2: Enter 6-digit OTP Code */}
                  {forgotStep === 'verify' && (
                    <form onSubmit={handleForgotVerifyCode} className="space-y-4">
                      <div className="flex items-center justify-between text-xs text-[#4B5563] dark:text-[#9CA3AF]">
                        <span className="font-medium">6-digit Reset Code</span>
                        <span
                          className={`inline-flex items-center gap-1 font-mono font-semibold ${
                            otpExpiresLeft <= 0
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-[#1877F2] dark:text-[#60A5FA]'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          {otpExpiresLeft > 0 ? `Expires in ${formatTimerMMSS(otpExpiresLeft)}` : 'Expired'}
                        </span>
                      </div>

                      <OtpCodeInput
                        value={forgotOtpDigits}
                        onChange={(val) => {
                          setForgotOtpDigits(val);
                          setOtpWrongHighlight(false);
                        }}
                        disabled={loading}
                        hasError={otpWrongHighlight}
                        idPrefix="forgot-otp"
                      />

                      <button
                        type="submit"
                        disabled={loading || forgotOtpDigits.length < 6 || otpExpiresLeft <= 0}
                        className="w-full h-11 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        {loading ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-4 h-4" />
                        )}
                        <span>{loading ? 'Verifying Code...' : 'Verify'}</span>
                      </button>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          disabled={resendCooldown > 0 || resending}
                          onClick={() => void sendForgotCodeInternal(true)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1877F2] dark:text-[#60A5FA] disabled:text-[#94A3B8] hover:underline cursor-pointer disabled:cursor-not-allowed"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                          <span>
                            {resending
                              ? 'Resending...'
                              : resendCooldown > 0
                                ? `Resend Code - ${resendCooldown}s`
                                : 'Resend Code'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setForgotStep('contact');
                            setForgotOtpDigits('');
                            setError(null);
                            setInfoMsg(null);
                          }}
                          className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                        >
                          Change contact
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Step 3: Set New Password + Confirm Password (ONLY after OTP verified) */}
                  {forgotStep === 'new-password' && (
                    <form onSubmit={handleForgotChangePassword} className="space-y-4">
                      <div>
                        <label
                          htmlFor="forgot-new-password"
                          className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB] mb-1.5"
                        >
                          New Password
                        </label>
                        <div className="relative">
                          <input
                            id="forgot-new-password"
                            type={showForgotNewPassword ? 'text' : 'password'}
                            required
                            minLength={6}
                            autoComplete="new-password"
                            value={forgotNewPassword}
                            onChange={(e) => setForgotNewPassword(e.target.value)}
                            placeholder="Enter new password (min 6 chars)"
                            className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowForgotNewPassword((v) => !v)}
                            aria-label={showForgotNewPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#64748B] dark:text-[#94A3B8] cursor-pointer"
                          >
                            {showForgotNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                        {forgotNewPassword && (
                          <div className="grid grid-cols-4 gap-1.5 mt-2">
                            {[1, 2, 3, 4].map((step) => (
                              <div
                                key={step}
                                className={`h-1 rounded-full transition-colors ${
                                  forgotStrength >= step
                                    ? forgotStrength <= 1
                                      ? 'bg-red-500'
                                      : forgotStrength === 2
                                        ? 'bg-amber-500'
                                        : 'bg-emerald-500'
                                    : 'bg-[#E5E8EE] dark:bg-[#252A34]'
                                }`}
                              />
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="forgot-confirm-password"
                          className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB] mb-1.5"
                        >
                          Confirm Password
                        </label>
                        <div className="relative">
                          <input
                            id="forgot-confirm-password"
                            type={showForgotConfirmPassword ? 'text' : 'password'}
                            required
                            minLength={6}
                            autoComplete="new-password"
                            value={forgotConfirmPassword}
                            onChange={(e) => setForgotConfirmPassword(e.target.value)}
                            placeholder="Re-enter your new password"
                            className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#2D3342] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowForgotConfirmPassword((v) => !v)}
                            aria-label={showForgotConfirmPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#64748B] dark:text-[#94A3B8] cursor-pointer"
                          >
                            {showForgotConfirmPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full h-11 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                        <span>{loading ? 'Changing Password...' : 'Change Password'}</span>
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      </main>

      {contactModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setContactModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-6 shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setContactModalOpen(false)}
              aria-label="Close contact form"
              className="absolute right-4 top-4 w-8 h-8 rounded-full flex items-center justify-center text-[#64748B] hover:bg-[#F0F2F5] dark:hover:bg-[#232732] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <ContactFormCard />
          </div>
        </div>
      )}
    </div>
  );
}
