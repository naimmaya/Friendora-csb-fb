import {useRef} from 'react';
import type {ClipboardEvent, KeyboardEvent} from 'react';

interface OtpCodeInputProps {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  hasError?: boolean;
  autoFocus?: boolean;
  idPrefix?: string;
}

export function OtpCodeInput({
  value,
  onChange,
  disabled = false,
  hasError = false,
  autoFocus = true,
  idPrefix = 'otp-box',
}: OtpCodeInputProps) {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({length: 6}, (_, idx) => value[idx] || '');

  function commitDigits(nextDigits: string[]) {
    const joined = nextDigits.join('').replace(/\D/g, '').slice(0, 6);
    onChange(joined);
  }

  function handleChange(index: number, raw: string) {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...digits];
      next[index] = '';
      commitDigits(next);
      return;
    }

    // Handle autofill or multi-digit paste inside a single box
    if (cleaned.length > 1) {
      const next = [...digits];
      for (let i = 0; i < cleaned.length && index + i < 6; i++) {
        next[index + i] = cleaned[i];
      }
      commitDigits(next);
      const nextFocus = Math.min(5, index + cleaned.length);
      inputRefs.current[nextFocus]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = cleaned[0];
    commitDigits(next);
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleKeyDown(index: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        const next = [...digits];
        next[index] = '';
        commitDigits(next);
      } else if (index > 0) {
        const next = [...digits];
        next[index - 1] = '';
        commitDigits(next);
        inputRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
      return;
    }
    if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    onChange(pasted);
    const focusIdx = Math.min(5, pasted.length);
    inputRefs.current[focusIdx]?.focus();
  }

  return (
    <div
      className="grid grid-cols-6 gap-2 sm:gap-2.5"
      role="group"
      aria-label="6-digit verification code"
    >
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(el) => {
            inputRefs.current[index] = el;
          }}
          id={`${idPrefix}-${index}`}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          autoFocus={autoFocus && index === 0}
          maxLength={6}
          disabled={disabled}
          value={digit}
          aria-label={`Digit ${index + 1} of 6`}
          onChange={(e) => handleChange(index, e.target.value)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onPaste={handlePaste}
          onFocus={(e) => e.currentTarget.select()}
          className={`w-full h-12 sm:h-13 text-center text-lg sm:text-xl font-bold font-mono rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border transition-all focus:outline-none focus:ring-2 disabled:opacity-50 ${
            hasError
              ? 'border-red-400 dark:border-red-500 text-red-600 dark:text-red-400 focus:ring-red-500'
              : digit
                ? 'border-[#1877F2] dark:border-[#3B82F6] text-[#0F172A] dark:text-white focus:ring-[#1877F2]'
                : 'border-[#CBD5E1] dark:border-[#2D3342] text-[#0F172A] dark:text-white focus:ring-[#1877F2]'
          }`}
        />
      ))}
    </div>
  );
}
