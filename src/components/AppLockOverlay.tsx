import {useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {
  AlertCircle,
  Delete,
  Fingerprint,
  Loader2,
  Lock,
  LogOut,
  ScanFace,
  ShieldCheck,
} from 'lucide-react';
import {
  verifyAppLockPinApi,
  verifyWebAuthnBiometricUnlock,
} from '../lib/securityCenterApi';
import type {BiometricCredentialItem, UserProfile} from '../types';
import {Avatar} from './MediaImage';

interface AppLockOverlayProps {
  currentUser: UserProfile;
  hasPin: boolean;
  biometricEnabled: boolean;
  biometrics: BiometricCredentialItem[];
  onUnlocked: () => void;
  onSignOut: () => void;
}

export function AppLockOverlay({
  currentUser,
  hasPin,
  biometricEnabled,
  biometrics,
  onUnlocked,
  onSignOut,
}: AppLockOverlayProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [verifyingPin, setVerifyingPin] = useState(false);
  const [verifyingBio, setVerifyingBio] = useState(false);

  const canUseBiometric = biometricEnabled && biometrics.length > 0;
  const hasFaceId = biometrics.some((b) => b.deviceType === 'face_id');

  async function handleBiometricUnlock() {
    if (!canUseBiometric || verifyingBio) return;
    setError(null);
    setVerifyingBio(true);
    try {
      const ok = await verifyWebAuthnBiometricUnlock(biometrics.map((b) => b.credentialId));
      if (ok) {
        onUnlocked();
      } else {
        setError('Biometric verification did not complete. Try again or enter your PIN.');
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Biometric prompt was cancelled. Use your PIN to unlock.',
      );
    } finally {
      setVerifyingBio(false);
    }
  }

  async function submitPin(pinValue: string) {
    if (!pinValue || verifyingPin) return;
    setError(null);
    setVerifyingPin(true);
    try {
      const res = await verifyAppLockPinApi(pinValue);
      if (res.verified) {
        onUnlocked();
      } else {
        setError('Incorrect PIN. Please try again.');
        setPin('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect PIN. Please try again.');
      setPin('');
    } finally {
      setVerifyingPin(false);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    void submitPin(pin);
  }

  function handleDigitPress(digit: string) {
    if (pin.length >= 6 || verifyingPin) return;
    setError(null);
    const next = `${pin}${digit}`;
    setPin(next);
  }

  function handleBackspace() {
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  }

  // Support keyboard PIN entry
  useEffect(() => {
    if (!hasPin) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key >= '0' && e.key <= '9') {
        setError(null);
        setPin((prev) => (prev.length < 6 ? `${prev}${e.key}` : prev));
      } else if (e.key === 'Backspace') {
        setError(null);
        setPin((prev) => prev.slice(0, -1));
      } else if (e.key === 'Enter') {
        setPin((prev) => {
          if (prev.length >= 4) void submitPin(prev);
          return prev;
        });
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasPin]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="App Security Lock"
      className="fixed inset-0 z-[100] bg-[#0B0F17]/95 backdrop-blur-xl flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md bg-white dark:bg-[#141821] border border-[#E5E8EE] dark:border-[#262C3A] rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
        {/* Header with Green Bank Shield */}
        <div className="text-center space-y-3">
          <div className="relative w-16 h-16 mx-auto">
            <Avatar src={currentUser.avatar_url} name={currentUser.name} size="lg" />
            <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#16A34A] text-white flex items-center justify-center ring-2 ring-white dark:ring-[#141821]">
              <Lock className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#16A34A] dark:text-[#4ADE80]">
              <ShieldCheck className="w-4 h-4" />
              <span>Bank-Level App Lock Active</span>
            </div>
            <h1 className="text-xl font-display font-bold text-[#0F172A] dark:text-white">
              Unlock {currentUser.name}
            </h1>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Verify your identity with {canUseBiometric && hasPin ? 'Biometrics or PIN' : canUseBiometric ? 'Biometrics' : 'your Security PIN'} to continue.
            </p>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FEF2F2] dark:bg-[#3B181A] border border-[#FECACA] dark:border-[#7F1D1D] text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Biometric Trigger Button */}
        {canUseBiometric && (
          <button
            type="button"
            disabled={verifyingBio || verifyingPin}
            onClick={handleBiometricUnlock}
            className="w-full h-12 rounded-2xl bg-[#16A34A] hover:bg-[#15803D] text-white font-display font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {verifyingBio ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : hasFaceId ? (
              <ScanFace className="w-5 h-5" />
            ) : (
              <Fingerprint className="w-5 h-5" />
            )}
            <span>
              {verifyingBio
                ? 'Verifying Biometrics...'
                : hasFaceId
                  ? 'Unlock with Face ID / Fingerprint'
                  : 'Unlock with Fingerprint / Biometrics'}
            </span>
          </button>
        )}

        {/* PIN Entry Keypad */}
        {hasPin && (
          <form onSubmit={handleFormSubmit} className="space-y-4">
            <div className="flex items-center justify-center gap-2.5 py-2">
              {[0, 1, 2, 3, 4, 5].map((idx) => {
                const filled = idx < pin.length;
                return (
                  <div
                    key={idx}
                    className={`w-10 h-11 rounded-xl border flex items-center justify-center font-mono text-lg font-bold transition-colors ${
                      filled
                        ? 'border-[#16A34A] bg-[#16A34A]/10 text-[#0F172A] dark:text-white'
                        : 'border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0E1118]'
                    }`}
                  >
                    {filled ? '•' : ''}
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={verifyingPin}
                  onClick={() => handleDigitPress(d)}
                  className="h-12 rounded-xl bg-[#F4F6F9] dark:bg-[#1E2330] hover:bg-[#E5E8EE] dark:hover:bg-[#272E3F] text-base font-mono font-semibold text-[#0F172A] dark:text-white transition-colors cursor-pointer"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                disabled={verifyingPin}
                onClick={handleBackspace}
                aria-label="Delete digit"
                className="h-12 rounded-xl bg-[#F4F6F9] dark:bg-[#1E2330] hover:bg-[#E5E8EE] dark:hover:bg-[#272E3F] text-[#475569] dark:text-[#CBD5E1] flex items-center justify-center transition-colors cursor-pointer"
              >
                <Delete className="w-5 h-5" />
              </button>
              <button
                type="button"
                disabled={verifyingPin}
                onClick={() => handleDigitPress('0')}
                className="h-12 rounded-xl bg-[#F4F6F9] dark:bg-[#1E2330] hover:bg-[#E5E8EE] dark:hover:bg-[#272E3F] text-base font-mono font-semibold text-[#0F172A] dark:text-white transition-colors cursor-pointer"
              >
                0
              </button>
              <button
                type="submit"
                disabled={pin.length < 4 || verifyingPin}
                className="h-12 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-45 text-white text-sm font-semibold flex items-center justify-center transition-colors cursor-pointer"
              >
                {verifyingPin ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Unlock'}
              </button>
            </div>
          </form>
        )}

        <div className="pt-3 border-t border-[#E5E8EE] dark:border-[#262C3A] flex items-center justify-between text-xs">
          <span className="text-[#64748B] dark:text-[#94A3B8]">
            Protected by Verve Security
          </span>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 font-semibold text-[#DC2626] dark:text-[#F87171] hover:underline cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </div>
  );
}
