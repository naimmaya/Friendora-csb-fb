import emailjsNpm from '@emailjs/browser';

// Scoped public EmailJS browser configuration
const EMAILJS_SERVICE_ID = 'service_d8o5rbd';
const EMAILJS_TEMPLATE_ID = 'template_jt517m9';
const EMAILJS_PUBLIC_KEY = 'PVJOydmtMjlNNNdgm';

interface BrowserEmailJsSdk {
  init: (options: string | {publicKey: string}) => void;
  send: (
    serviceID: string,
    templateID: string,
    templateParams?: Record<string, unknown>,
    options?: string | {publicKey?: string},
  ) => Promise<{status: number; text: string}>;
}

declare global {
  interface Window {
    emailjs?: BrowserEmailJsSdk;
  }
}

let initializedSdk: BrowserEmailJsSdk | null = null;

function getEmailJsSdk(): BrowserEmailJsSdk {
  const sdk: BrowserEmailJsSdk =
    typeof window !== 'undefined' && window.emailjs && typeof window.emailjs.send === 'function'
      ? window.emailjs
      : (emailjsNpm as unknown as BrowserEmailJsSdk);

  if (initializedSdk !== sdk) {
    sdk.init({publicKey: EMAILJS_PUBLIC_KEY});
    initializedSdk = sdk;
  }
  return sdk;
}

export async function sendEmailJsOtp(params: {
  userEmail: string;
  otpCode: string;
}): Promise<void> {
  const userEmail = params.userEmail.trim();
  const otpCode = params.otpCode.trim();

  if (!userEmail || !userEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  if (!/^\d{6}$/.test(otpCode)) {
    throw new Error('Invalid 6-digit OTP code.');
  }

  const sdk = getEmailJsSdk();
  const maxAttempts = 2;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await sdk.send(
        EMAILJS_SERVICE_ID,
        EMAILJS_TEMPLATE_ID,
        {
          to_email: userEmail,
          passcode: otpCode,
          email: userEmail,
        },
        {publicKey: EMAILJS_PUBLIC_KEY},
      );
      return;
    } catch (err) {
      const status =
        err && typeof err === 'object' && 'status' in err
          ? (err as {status?: unknown}).status
          : undefined;
      const text =
        err && typeof err === 'object' && 'text' in err && typeof (err as {text?: unknown}).text === 'string'
          ? (err as {text: string}).text
          : undefined;
      const detail = text || (err instanceof Error ? err.message : 'EmailJS request failed');
      const isNetworkFailure =
        status === undefined && /failed to fetch|networkerror|load failed|network/i.test(detail);

      if (isNetworkFailure && attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        continue;
      }

      console.warn('[EmailJS OTP]', {status, text: detail});

      if (isNetworkFailure) {
        throw new Error(
          'Could not reach EmailJS right now (network blocked or offline). Check your internet connection or disable ad-blockers blocking api.emailjs.com, then try again.',
        );
      }
      if (status === 404) {
        throw new Error(
          `EmailJS 404 (${detail}). Please copy-paste your exact Service ID, Template ID, and Public Key from EmailJS Dashboard (watch for look-alike characters like O/0 and I/l/1).`,
        );
      }
      if (text) {
        throw new Error(`EmailJS could not send OTP (${status ?? 'error'}): ${text}`);
      }
      throw new Error(detail);
    }
  }
}
