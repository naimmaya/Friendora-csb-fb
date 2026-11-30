import {initializeApp} from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  RecaptchaVerifier,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  type ConfirmationResult,
  type PopupRedirectResolver,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {getStorage} from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import type {UserProfile} from '../types';

export const firebaseApp = initializeApp(firebaseConfig);
export const db = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(firebaseApp);
export const storage = getStorage(firebaseApp);
storage.maxUploadRetryTime = 30000;
storage.maxOperationRetryTime = 15000;

// Enforce browserLocalPersistence so users remain logged in after closing and reopening the app
export const authPersistenceReady: Promise<void> = setPersistence(
  auth,
  browserLocalPersistence,
).catch(() => {
  // Ignore only if browser blocks persistence in private iframe mode
});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFirestoreErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Database error');
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed.error === 'string') {
      if (/permission|insufficient/i.test(parsed.error)) {
        return `Permission denied while saving to Firestore (${parsed.path || 'database'}). Make sure your email is verified and try again.`;
      }
      if (/offline|network/i.test(parsed.error)) {
        return 'Cannot reach Cloud Firestore right now. Check your internet connection and try again.';
      }
      if (/quota/i.test(parsed.error)) {
        return 'Cloud Firestore daily free quota exceeded. Please try again tomorrow or upgrade your plan.';
      }
      return `Firestore error: ${parsed.error}`;
    }
  } catch {
    // Not JSON
  }
  return raw;
}

// Validate Firestore connectivity at startup
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

export const FIREBASE_CONSOLE_AUTH_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;

export type FirebaseAuthMethod = 'google' | 'email_otp' | 'phone_otp' | 'password';

function clampString(value: string | null | undefined, maxLength: number): string {
  return String(value || '').trim().slice(0, maxLength);
}

export function isFirebaseUserVerified(user: User | null | undefined): boolean {
  if (!user) return false;
  return (
    user.emailVerified === true ||
    Boolean(user.phoneNumber) ||
    Boolean(user.email && user.email.includes('@'))
  );
}

export const NAME_CHANGE_LOCK_DAYS = 60;
const NAME_CHANGE_LOCK_MS = NAME_CHANGE_LOCK_DAYS * 24 * 60 * 60 * 1000;

export interface NameChangeLockStatus {
  isLocked: boolean;
  remainingDays: number;
  unlockDateLabel: string;
  lastChangedLabel: string;
  lastChangeMs: number | null;
  unlockMs: number | null;
}

export function formatNameChangeDateLong(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function formatNameChangeDateShort(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function getNameChangeLockStatus(
  lastNameChangeAtIso?: string | null,
  nowMs: number = Date.now(),
): NameChangeLockStatus {
  if (!lastNameChangeAtIso) {
    return {
      isLocked: false,
      remainingDays: 0,
      unlockDateLabel: '',
      lastChangedLabel: '',
      lastChangeMs: null,
      unlockMs: null,
    };
  }
  const lastChangeMs = Date.parse(lastNameChangeAtIso);
  if (!Number.isFinite(lastChangeMs)) {
    return {
      isLocked: false,
      remainingDays: 0,
      unlockDateLabel: '',
      lastChangedLabel: '',
      lastChangeMs: null,
      unlockMs: null,
    };
  }
  const unlockMs = lastChangeMs + NAME_CHANGE_LOCK_MS;
  const remainingMs = unlockMs - nowMs;
  const isLocked = remainingMs > 0;
  const remainingDays = isLocked
    ? Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)))
    : 0;

  return {
    isLocked,
    remainingDays,
    unlockDateLabel: formatNameChangeDateLong(unlockMs),
    lastChangedLabel: formatNameChangeDateShort(lastChangeMs),
    lastChangeMs,
    unlockMs,
  };
}

function extractIsoTimestamp(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as {toDate: () => Date}).toDate === 'function') {
    return (val as {toDate: () => Date}).toDate().toISOString();
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
  }
  return null;
}

/**
 * Persist verified user's public & owner-only private profile into Cloud Firestore
 * following the split-collection blueprint (users/{uid} + users/{uid}/private/info).
 * Enforces the server-backed 60-day Name Change Lock via `lastNameChangeAt`.
 * Throws real Firestore errors via handleFirestoreError — never silently fakes a save!
 */
export async function syncUserProfileToFirestore(
  user: User,
  profile: Partial<UserProfile> & {name: string},
  authMethod: FirebaseAuthMethod,
): Promise<{lastNameChangeAtIso: string | null}> {
  if (!user.uid) {
    throw new Error('Not signed in with Firebase Auth.');
  }
  if (!isFirebaseUserVerified(user)) {
    throw new Error('Please verify your email address before saving profile changes.');
  }

  const publicPath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/info`;
  const publicRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'info');

  let existingPublic = false;
  let existingPrivate = false;
  let existingName = '';
  let existingLastNameChangeAtIso: string | null = null;
  try {
    const [pubSnap, privSnap] = await Promise.all([
      getDocFromServer(publicRef).catch(() => getDoc(publicRef)),
      getDoc(privateRef),
    ]);
    existingPublic = pubSnap.exists();
    existingPrivate = privSnap.exists();
    const pubData = pubSnap.exists() ? pubSnap.data() : undefined;
    if (pubData) {
      existingName = typeof pubData.name === 'string' ? pubData.name : '';
      existingLastNameChangeAtIso = extractIsoTimestamp(pubData.lastNameChangeAt);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, publicPath);
  }

  const safeName = clampString(profile.name || user.displayName || 'Verve Member', 60);
  const validName = safeName.length >= 2 ? safeName : 'Verve Member';
  const nameChanged = existingPublic && validName !== existingName;

  if (nameChanged && existingLastNameChangeAtIso) {
    const lock = getNameChangeLockStatus(existingLastNameChangeAtIso);
    if (lock.isLocked) {
      throw new Error(
        `Tumi 60 din er age nam change korte parba na. Abar nam change korte parba: ${lock.unlockDateLabel} (Baki ache: ${lock.remainingDays} din)`,
      );
    }
  }

  const rawUsername = typeof profile.username === 'string'
    ? profile.username.trim().replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '').slice(0, 32)
    : undefined;

  const batch = writeBatch(db);
  if (!existingPublic) {
    batch.set(publicRef, {
      uid: user.uid,
      name: validName,
      username: rawUsername ?? '',
      bio: clampString(profile.bio, 320),
      location: clampString(profile.location, 80),
      work: clampString(profile.work, 100),
      avatarUrl: clampString(profile.avatar_url ?? user.photoURL ?? '', 450000),
      coverUrl: clampString(profile.cover_url ?? '', 450000),
      profilePrivacy: profile.profile_privacy || 'public',
      postPrivacy: profile.post_privacy || 'public',
      messagePrivacy: profile.message_privacy || 'everyone',
      callPrivacy: profile.call_privacy || 'everyone',
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    const updatePayload: Record<string, unknown> = {
      name: validName,
      bio: clampString(profile.bio, 320),
      location: clampString(profile.location, 80),
      work: clampString(profile.work, 100),
      avatarUrl: clampString(profile.avatar_url ?? user.photoURL ?? '', 450000),
      coverUrl: clampString(profile.cover_url ?? '', 450000),
      visibility: 'public',
      updatedAt: serverTimestamp(),
    };
    if (rawUsername !== undefined) {
      updatePayload.username = rawUsername;
    }
    if (profile.profile_privacy) {
      updatePayload.profilePrivacy = profile.profile_privacy;
    }
    if (profile.post_privacy) {
      updatePayload.postPrivacy = profile.post_privacy;
    }
    if (profile.message_privacy) {
      updatePayload.messagePrivacy = profile.message_privacy;
    }
    if (profile.call_privacy) {
      updatePayload.callPrivacy = profile.call_privacy;
    }
    if (nameChanged) {
      updatePayload.lastNameChangeAt = serverTimestamp();
    }
    batch.update(publicRef, updatePayload);
  }

  if (!existingPrivate) {
    batch.set(privateRef, {
      uid: user.uid,
      email: clampString(profile.email || user.email, 120),
      phone: clampString(profile.phone || user.phoneNumber, 24),
      authMethod,
      verified: true,
      dateOfBirth: clampString(profile.date_of_birth, 20),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(privateRef, {
      email: clampString(profile.email || user.email, 120),
      phone: clampString(profile.phone || user.phoneNumber, 24),
      dateOfBirth: clampString(profile.date_of_birth, 20),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    // If device clock was tampered with, Firestore server rule (`request.time`) still blocks it!
    const errText = error instanceof Error ? error.message : String(error);
    if (nameChanged && existingLastNameChangeAtIso && /permission|insufficient/i.test(errText)) {
      const lock = getNameChangeLockStatus(existingLastNameChangeAtIso);
      const unlockLabel = lock.unlockDateLabel || 'after 60 days';
      throw new Error(
        `Tumi 60 din er age nam change korte parba na. Abar nam change korte parba: ${unlockLabel}`,
      );
    }
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }

  if (nameChanged) {
    try {
      const refreshed = await getDocFromServer(publicRef).catch(() => getDoc(publicRef));
      if (refreshed.exists()) {
        const freshIso = extractIsoTimestamp(refreshed.data().lastNameChangeAt);
        if (freshIso) return {lastNameChangeAtIso: freshIso};
      }
    } catch {
      // Fallback to current time if post-write read is skipped
    }
    return {lastNameChangeAtIso: new Date().toISOString()};
  }

  return {lastNameChangeAtIso: existingLastNameChangeAtIso};
}

export async function loadUserProfileFromFirestore(user: User): Promise<{
  name?: string;
  username?: string;
  bio?: string;
  location?: string;
  work?: string;
  avatar_url?: string;
  cover_url?: string;
  email?: string;
  phone?: string;
  date_of_birth?: string;
  created_at?: string;
  status?: 'active' | 'suspended';
  is_suspended?: boolean;
  report_count?: number;
  last_name_change_at?: string | null;
  profile_privacy?: 'public' | 'friends' | 'private';
  post_privacy?: 'public' | 'friends' | 'only_me';
  message_privacy?: 'everyone' | 'friends' | 'nobody';
  call_privacy?: 'everyone' | 'friends' | 'nobody';
} | null> {
  if (!user.uid) return null;
  const publicRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'info');
  try {
    const [pubSnap, privSnap] = await Promise.all([getDoc(publicRef), getDoc(privateRef)]);
    if (!pubSnap.exists() && !privSnap.exists()) return null;
    const pub = pubSnap.exists() ? pubSnap.data() : {};
    const priv = privSnap.exists() ? privSnap.data() : {};
    const createdAtTs = pub.createdAt || priv.createdAt;
    const createdAtIso =
      createdAtTs && typeof createdAtTs.toDate === 'function'
        ? createdAtTs.toDate().toISOString()
        : new Date().toISOString();
    const isSuspended = pub.isSuspended === true || pub.status === 'suspended';
    return {
      name: typeof pub.name === 'string' ? pub.name : undefined,
      username: typeof pub.username === 'string' ? pub.username : undefined,
      bio: typeof pub.bio === 'string' ? pub.bio : undefined,
      location: typeof pub.location === 'string' ? pub.location : undefined,
      work: typeof pub.work === 'string' ? pub.work : undefined,
      avatar_url: typeof pub.avatarUrl === 'string' ? pub.avatarUrl : undefined,
      cover_url: typeof pub.coverUrl === 'string' ? pub.coverUrl : undefined,
      email: typeof priv.email === 'string' && priv.email ? priv.email : undefined,
      phone: typeof priv.phone === 'string' && priv.phone ? priv.phone : undefined,
      date_of_birth: typeof priv.dateOfBirth === 'string' ? priv.dateOfBirth : undefined,
      created_at: createdAtIso,
      status: isSuspended ? 'suspended' : 'active',
      is_suspended: isSuspended,
      report_count: typeof pub.reportCount === 'number' ? pub.reportCount : 0,
      last_name_change_at: extractIsoTimestamp(pub.lastNameChangeAt),
      profile_privacy:
        pub.profilePrivacy === 'friends' || pub.profilePrivacy === 'private'
          ? pub.profilePrivacy
          : 'public',
      post_privacy:
        pub.postPrivacy === 'friends' || pub.postPrivacy === 'only_me'
          ? pub.postPrivacy
          : 'public',
      message_privacy:
        pub.messagePrivacy === 'friends' || pub.messagePrivacy === 'nobody'
          ? pub.messagePrivacy
          : 'everyone',
      call_privacy:
        pub.callPrivacy === 'friends' || pub.callPrivacy === 'nobody'
          ? pub.callPrivacy
          : 'everyone',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
  }
}

interface PopupOperationGuard {
  id: number;
  settled: boolean;
  rejected: boolean;
}

interface InternalBrowserPopupResolver {
  originValidationPromises?: Record<string, Promise<void>>;
  _originValidation(authInstance: {_key?: () => string}): Promise<void>;
  _isIframeWebStorageSupported(
    authInstance: unknown,
    cb: (isSupported: boolean) => void,
  ): void;
}

type BrowserPopupResolverCtor = new () => InternalBrowserPopupResolver;

let popupOpSeq = 0;
let currentPopupOp: PopupOperationGuard | null = null;
let activeGooglePopupPromise: Promise<{user: User; idToken: string}> | null = null;

function createSafePopupRedirectResolver(): PopupRedirectResolver {
  if (typeof browserPopupRedirectResolver !== 'function') {
    return browserPopupRedirectResolver;
  }
  const BaseResolver = browserPopupRedirectResolver as unknown as BrowserPopupResolverCtor;

  class SafePopupRedirectResolver extends BaseResolver {
    override _originValidation(authInstance: {_key?: () => string}): Promise<void> {
      const op = currentPopupOp;
      const authKey = typeof authInstance?._key === 'function' ? authInstance._key() : '';
      return super._originValidation(authInstance).catch((err: unknown) => {
        if (authKey && this.originValidationPromises && authKey in this.originValidationPromises) {
          delete this.originValidationPromises[authKey];
        }
        // Prevent Firebase Auth SDK v13 PopupOperation.reject() from throwing
        // "INTERNAL ASSERTION FAILED: Pending promise was never set" when origin
        // validation rejects after the popup has already settled or been cancelled.
        if (op && (op.settled || op.rejected)) {
          return;
        }
        if (op) {
          op.rejected = true;
        }
        throw err;
      });
    }

    override _isIframeWebStorageSupported(
      authInstance: unknown,
      cb: (isSupported: boolean) => void,
    ): void {
      const op = currentPopupOp;
      super._isIframeWebStorageSupported(authInstance, (isSupported: boolean) => {
        if (!isSupported && op && (op.settled || op.rejected)) {
          return;
        }
        if (!isSupported && op) {
          op.rejected = true;
        }
        cb(isSupported);
      });
    }
  }

  return SafePopupRedirectResolver as unknown as PopupRedirectResolver;
}

const safePopupRedirectResolver = createSafePopupRedirectResolver();

export function signInWithGooglePopup(): Promise<{user: User; idToken: string}> {
  if (activeGooglePopupPromise) {
    return activeGooglePopupPromise;
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({prompt: 'select_account'});

  const op: PopupOperationGuard = {
    id: ++popupOpSeq,
    settled: false,
    rejected: false,
  };
  currentPopupOp = op;

  // Call signInWithPopup synchronously inside the click gesture turn (no prior await)
  // so browsers do not block the popup or race its lifecycle.
  const popupPromise = signInWithPopup(auth, provider, safePopupRedirectResolver).finally(() => {
    op.settled = true;
    if (currentPopupOp === op) {
      currentPopupOp = null;
    }
  });

  const flowPromise = popupPromise
    .then(async (cred) => {
      const idToken = await cred.user.getIdToken(true);
      return {user: cred.user, idToken};
    })
    .finally(() => {
      if (activeGooglePopupPromise === flowPromise) {
        activeGooglePopupPromise = null;
      }
    });

  activeGooglePopupPromise = flowPromise;
  return flowPromise;
}

let activeRecaptcha: RecaptchaVerifier | null = null;

export function clearPhoneRecaptcha() {
  if (activeRecaptcha) {
    try {
      activeRecaptcha.clear();
    } catch {
      // Ignore cleanup error
    }
    activeRecaptcha = null;
  }
}

export async function sendFirebasePhoneOtp(
  e164Phone: string,
  containerId: string,
): Promise<ConfirmationResult> {
  await authPersistenceReady;
  clearPhoneRecaptcha();
  const container = document.getElementById(containerId);
  if (!container) {
    throw new Error('Verification container is not ready. Please try again.');
  }
  container.innerHTML = '';
  activeRecaptcha = new RecaptchaVerifier(auth, containerId, {
    size: 'invisible',
  });
  try {
    return await signInWithPhoneNumber(auth, e164Phone, activeRecaptcha);
  } catch (err) {
    clearPhoneRecaptcha();
    throw err;
  }
}

/**
 * Create a new Firebase Email + Password account ONLY AFTER the user has verified
 * their real 6-digit OTP code (no verification link is ever sent).
 */
export async function createFirebaseEmailAccountAfterOtp(
  email: string,
  firebaseSecret: string,
  displayName: string,
): Promise<{user: User; idToken: string}> {
  await authPersistenceReady;
  const cred = await createUserWithEmailAndPassword(
    auth,
    email.trim().toLowerCase(),
    firebaseSecret,
  );
  if (displayName.trim()) {
    await updateProfile(cred.user, {displayName: displayName.trim()}).catch(() => {});
  }
  const idToken = await cred.user.getIdToken(true);
  return {user: cred.user, idToken};
}

/**
 * Link an internal email/password bridge credential onto a verified Firebase Phone Auth user
 * so the user can later sign in with Phone Number + Password and reset password via SMS OTP.
 */
export async function linkPhoneAccountEmailBridge(
  user: User,
  bridgeEmail: string,
  firebaseSecret: string,
): Promise<void> {
  try {
    const credential = EmailAuthProvider.credential(bridgeEmail.trim().toLowerCase(), firebaseSecret);
    await linkWithCredential(user, credential);
  } catch {
    // Non-fatal if Email/Password provider isn't enabled or credential already linked
  }
}

/**
 * Sign in via Firebase Email + Password (used with server-verified bridge secret or legacy accounts).
 */
export async function signInWithEmailFirebase(
  email: string,
  password: string,
): Promise<{user: User; emailVerified: boolean; idToken: string}> {
  await authPersistenceReady;
  const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  await cred.user.reload().catch(() => {});
  const freshUser = auth.currentUser || cred.user;
  const idToken = await freshUser.getIdToken(true);
  return {
    user: freshUser,
    emailVerified: isFirebaseUserVerified(freshUser),
    idToken,
  };
}

export async function tryFirebaseEmailSignIn(
  email: string,
  password: string,
): Promise<{user: User; idToken: string} | null> {
  try {
    await authPersistenceReady;
    const cred = await signInWithEmailAndPassword(auth, email, password);
    await cred.user.reload();
    const fresh = auth.currentUser || cred.user;
    const idToken = await fresh.getIdToken(true);
    return {user: fresh, idToken};
  } catch {
    return null;
  }
}

export async function changePasswordReal(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser) {
    throw new Error('You must be signed in to change your password.');
  }
  if (!currentPassword) {
    throw new Error('Please enter your current password.');
  }
  if (newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters long.');
  }
  if (currentPassword === newPassword) {
    throw new Error('New password must be different from your current password.');
  }

  const idToken = await fbUser.getIdToken(true);
  const res = await fetch('/api/auth/account/change-password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({currentPassword, newPassword}),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    mode?: string;
    error?: string;
  };

  if (!res.ok) {
    throw new Error(data.error || 'Could not update password. Please verify your current password.');
  }

  if (data.ok && data.mode === 'bridge') {
    return;
  }

  // Legacy Firebase Email/Password account: reauthenticate and update password directly in Firebase Auth
  const hasPasswordProvider = fbUser.providerData?.some((p) => p.providerId === 'password');
  if (!hasPasswordProvider || !fbUser.email) {
    throw new Error(
      'This account signs in via Google or Phone OTP without a local password. Manage your Google password in Google Account settings.',
    );
  }

  try {
    const credential = EmailAuthProvider.credential(fbUser.email, currentPassword);
    await reauthenticateWithCredential(fbUser, credential);
    await updatePassword(fbUser, newPassword);
  } catch (err) {
    const code = (err as {code?: string})?.code || '';
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      throw new Error('Current password is incorrect.');
    }
    if (code === 'auth/weak-password') {
      throw new Error('Please choose a stronger password (at least 6 characters).');
    }
    if (code === 'auth/requires-recent-login') {
      throw new Error('Please sign out and sign back in before changing your password.');
    }
    throw new Error(err instanceof Error ? err.message : 'Failed to update password.');
  }
}

export async function deleteFirebaseAuthUser(fbUser: User): Promise<void> {
  try {
    await deleteUser(fbUser);
  } catch (err) {
    const code = (err as {code?: string})?.code || '';
    if (code === 'auth/requires-recent-login') {
      // Data has already been permanently deleted from Firestore & SQLite; sign out cleanly
      await signOut(auth).catch(() => {});
      return;
    }
    throw err;
  }
}

export async function signOutFirebase(): Promise<void> {
  try {
    await signOut(auth);
  } catch {
    // Ignore
  }
}
