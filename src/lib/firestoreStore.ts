import type {User as FirebaseUser} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  AppLanguage,
  BlockedUserItem,
  ChatMessage,
  ChatMessageType,
  CommentItem,
  ContactPrivacyLevel,
  ConversationSummary,
  FirestoreUserSettings,
  LoginActivityItem,
  NetworkData,
  NotificationItem,
  PostItem,
  PostPrivacyLevel,
  PostReportReason,
  PresenceRecord,
  ProfilePrivacyLevel,
  ProfileReportReason,
  ReactionType,
  SocialPageDoc,
  SupportReportCategory,
  SupportReportItem,
  UserProfile,
} from '../types';
import {
  db,
  deleteFirebaseAuthUser,
  handleFirestoreError,
  isFirebaseUserVerified,
  loadUserProfileFromFirestore,
  OperationType,
  syncUserProfileToFirestore,
  type FirebaseAuthMethod,
} from './firebase';
import {deleteFirebaseStorageUrlIfApplicable} from './mediaUpload';

/**
 * Deterministic positive 31-bit integer ID from any Firebase UID or Firestore document ID.
 * Keeps existing numeric route/UI props 100% compatible with Firestore string UIDs.
 */
export function uidToNumericId(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 2000000000 + 1;
}

function makeDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : `${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function canonicalPairId(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}_${uidB}` : `${uidB}_${uidA}`;
}

function tsToIso(value: unknown): string {
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as {toDate: () => Date}).toDate === 'function') {
    return (value as {toDate: () => Date}).toDate().toISOString();
  }
  if (typeof value === 'string' && value) return value;
  return new Date().toISOString();
}

function clamp(str: string | null | undefined, max: number): string {
  return String(str || '').trim().slice(0, max);
}

/**
 * Compress an uploaded photo into a compact JPEG data URL guaranteed well under Firestore's
 * 1MB document limit so profile photos, cover photos, and post images live PERMANENTLY in Firestore
 * and never disappear after server restarts or redeploys.
 */
export async function compressImageForFirestore(
  file: File,
  kind: 'avatar' | 'cover' | 'post',
): Promise<string> {
  const isImage =
    file.type.startsWith('image/') ||
    /\.(jpg|jpeg|png|webp|gif|avif|bmp|heic|heif)$/i.test(file.name);
  if (!isImage) {
    throw new Error('Please choose a photo file (JPG, PNG, WEBP, or GIF).');
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('Photo must be smaller than 20 MB.');
  }

  const maxDim = kind === 'avatar' ? 320 : kind === 'cover' ? 1000 : 1080;
  const maxChars = kind === 'avatar' ? 90000 : kind === 'cover' ? 240000 : 380000;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image file.'));
      el.src = objectUrl;
    });

    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width > maxDim || height > maxDim) {
      const ratio = Math.min(maxDim / width, maxDim / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image compression is not supported in this browser.');

    let quality = kind === 'avatar' ? 0.82 : 0.8;
    let dataUrl = '';
    for (let attempt = 0; attempt < 5; attempt++) {
      canvas.width = width;
      canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= maxChars) return dataUrl;
      quality = Math.max(0.45, quality - 0.12);
      width = Math.max(200, Math.round(width * 0.82));
      height = Math.max(200, Math.round(height * 0.82));
    }

    if (dataUrl.length > maxChars) {
      throw new Error('Image is too large even after compression. Please pick a smaller photo.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function mapPublicUserDoc(uid: string, data: Record<string, unknown>): UserProfile {
  const isSuspended = data.isSuspended === true || data.status === 'suspended';
  const profilePrivacy: ProfilePrivacyLevel =
    data.profilePrivacy === 'friends' || data.profilePrivacy === 'private'
      ? data.profilePrivacy
      : 'public';
  const postPrivacy: PostPrivacyLevel =
    data.postPrivacy === 'friends' || data.postPrivacy === 'only_me'
      ? data.postPrivacy
      : 'public';
  const messagePrivacy: ContactPrivacyLevel =
    data.messagePrivacy === 'friends' || data.messagePrivacy === 'nobody'
      ? data.messagePrivacy
      : 'everyone';
  const callPrivacy: ContactPrivacyLevel =
    data.callPrivacy === 'friends' || data.callPrivacy === 'nobody'
      ? data.callPrivacy
      : 'everyone';

  return {
    id: uidToNumericId(uid),
    uid,
    name: typeof data.name === 'string' && data.name.trim() ? data.name : 'Verve Member',
    username: typeof data.username === 'string' ? data.username : '',
    email: null,
    phone: null,
    bio: typeof data.bio === 'string' ? data.bio : '',
    location: typeof data.location === 'string' ? data.location : '',
    work: typeof data.work === 'string' ? data.work : '',
    avatar_url: typeof data.avatarUrl === 'string' ? data.avatarUrl : '',
    cover_url: typeof data.coverUrl === 'string' ? data.coverUrl : '',
    created_at: tsToIso(data.createdAt),
    status: isSuspended ? 'suspended' : 'active',
    is_suspended: isSuspended,
    report_count: typeof data.reportCount === 'number' ? data.reportCount : 0,
    last_name_change_at: data.lastNameChangeAt ? tsToIso(data.lastNameChangeAt) : null,
    profile_privacy: profilePrivacy,
    post_privacy: postPrivacy,
    message_privacy: messagePrivacy,
    call_privacy: callPrivacy,
  };
}

/**
 * Auto-fetch the signed-in user's permanent profile from Cloud Firestore.
 * If this is a brand-new verified account, writes the initial profile to Firestore FIRST.
 */
export async function ensureAndLoadUserProfile(
  fbUser: FirebaseUser,
  initialOverrides?: Partial<UserProfile> & {authMethod?: FirebaseAuthMethod},
): Promise<UserProfile> {
  if (!isFirebaseUserVerified(fbUser)) {
    throw new Error('Your email address must be verified before entering the app.');
  }

  const existing = await loadUserProfileFromFirestore(fbUser);
  const authMethod: FirebaseAuthMethod =
    initialOverrides?.authMethod ||
    (fbUser.phoneNumber
      ? 'phone_otp'
      : fbUser.providerData?.some((p) => p.providerId === 'google.com')
        ? 'google'
        : 'email_otp');

  const visibleFbEmail =
    fbUser.email && !fbUser.email.endsWith('@verve-auth.app') ? fbUser.email : null;

  if (!existing) {
    const resolvedName =
      clamp(initialOverrides?.name || fbUser.displayName || visibleFbEmail?.split('@')[0] || 'Verve Member', 60) ||
      'Verve Member';
    const validName = resolvedName.length >= 2 ? resolvedName : 'Verve Member';
    const initialProfile: UserProfile = {
      id: uidToNumericId(fbUser.uid),
      uid: fbUser.uid,
      name: validName,
      email: visibleFbEmail || initialOverrides?.email || null,
      phone: fbUser.phoneNumber || initialOverrides?.phone || null,
      bio: clamp(initialOverrides?.bio, 320),
      location: clamp(initialOverrides?.location, 80),
      work: clamp(initialOverrides?.work, 100),
      avatar_url: clamp(initialOverrides?.avatar_url || fbUser.photoURL, 450000),
      cover_url: clamp(initialOverrides?.cover_url, 450000),
      date_of_birth: clamp(initialOverrides?.date_of_birth, 20),
      created_at: new Date().toISOString(),
    };
    await syncUserProfileToFirestore(fbUser, initialProfile, authMethod);
    return initialProfile;
  }

  const loaded: UserProfile = {
    id: uidToNumericId(fbUser.uid),
    uid: fbUser.uid,
    name: existing.name || fbUser.displayName || 'Verve Member',
    username: existing.username || '',
    email:
      (existing.email && !existing.email.endsWith('@verve-auth.app') ? existing.email : null) ||
      visibleFbEmail ||
      null,
    phone: existing.phone || fbUser.phoneNumber || null,
    bio: existing.bio || '',
    location: existing.location || '',
    work: existing.work || '',
    avatar_url: existing.avatar_url ?? fbUser.photoURL ?? '',
    cover_url: existing.cover_url || '',
    date_of_birth: existing.date_of_birth || '',
    created_at: existing.created_at || new Date().toISOString(),
    status: existing.is_suspended || existing.status === 'suspended' ? 'suspended' : 'active',
    is_suspended: Boolean(existing.is_suspended || existing.status === 'suspended'),
    report_count: existing.report_count ?? 0,
    last_name_change_at: existing.last_name_change_at ?? null,
    profile_privacy: existing.profile_privacy || 'public',
    post_privacy: existing.post_privacy || 'public',
    message_privacy: existing.message_privacy || 'everyone',
    call_privacy: existing.call_privacy || 'everyone',
  };

  // Ensure legacy docs created before `visibility: 'public'` are upgraded silently (skip if suspended)
  if (!loaded.is_suspended) {
    try {
      const pubSnap = await getDoc(doc(db, 'users', fbUser.uid));
      if (pubSnap.exists() && pubSnap.data()?.visibility !== 'public') {
        await syncUserProfileToFirestore(fbUser, loaded, authMethod);
      }
    } catch {
      // Non-fatal
    }
  }

  return loaded;
}

/**
 * Save profile changes (name, bio, work, location, avatar, cover) to Cloud Firestore FIRST.
 * Throws real Firestore error on failure — never fakes success.
 */
export async function saveUserProfilePermanent(
  fbUser: FirebaseUser,
  updates: {
    name: string;
    username?: string;
    bio: string;
    work: string;
    location: string;
    avatar_url: string;
    cover_url: string;
    email?: string | null;
    phone?: string | null;
    date_of_birth?: string;
  },
): Promise<UserProfile> {
  const cleanName = clamp(updates.name, 60);
  if (cleanName.length < 2) {
    throw new Error('Display name must be at least 2 characters.');
  }
  const cleanUsername =
    updates.username !== undefined
      ? updates.username.trim().replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '').slice(0, 32)
      : undefined;

  const authMethod: FirebaseAuthMethod = fbUser.phoneNumber
    ? 'phone_otp'
    : fbUser.providerData?.some((p) => p.providerId === 'google.com')
      ? 'google'
      : 'email_otp';

  // 1. Write to Cloud Firestore FIRST (throws real error if Firestore rejects!)
  const syncResult = await syncUserProfileToFirestore(
    fbUser,
    {
      name: cleanName,
      username: cleanUsername,
      bio: clamp(updates.bio, 320),
      work: clamp(updates.work, 100),
      location: clamp(updates.location, 80),
      avatar_url: clamp(updates.avatar_url, 450000),
      cover_url: clamp(updates.cover_url, 450000),
      email: updates.email ?? fbUser.email ?? null,
      phone: updates.phone ?? fbUser.phoneNumber ?? null,
      date_of_birth: updates.date_of_birth,
    },
    authMethod,
  );

  // 2. Also update authorName/authorAvatar/authorWork on the user's own Firestore posts so feed stays in sync
  try {
    const myPostsSnap = await getDocs(
      query(collection(db, 'posts'), where('authorUid', '==', fbUser.uid)),
    );
    if (!myPostsSnap.empty) {
      const batch = writeBatch(db);
      myPostsSnap.docs.forEach((d) => {
        batch.update(d.ref, {
          authorName: cleanName,
          authorAvatar: clamp(updates.avatar_url, 450000),
          authorWork: clamp(updates.work, 100),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }
  } catch {
    // Non-fatal; profile itself is already saved in Firestore
  }

  return {
    id: uidToNumericId(fbUser.uid),
    uid: fbUser.uid,
    name: cleanName,
    username: cleanUsername,
    email: updates.email ?? fbUser.email ?? null,
    phone: updates.phone ?? fbUser.phoneNumber ?? null,
    bio: clamp(updates.bio, 320),
    work: clamp(updates.work, 100),
    location: clamp(updates.location, 80),
    avatar_url: clamp(updates.avatar_url, 450000),
    cover_url: clamp(updates.cover_url, 450000),
    date_of_birth: updates.date_of_birth || '',
    created_at: fbUser.metadata?.creationTime || new Date().toISOString(),
    last_name_change_at: syncResult.lastNameChangeAtIso,
  };
}

/**
 * Subscribe to all verified public user profiles in Firestore (zero mock/demo data).
 */
export function subscribePublicUsers(
  onUpdate: (users: UserProfile[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'users'), where('visibility', '==', 'public'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => mapPublicUserDoc(d.id, d.data() as Record<string, unknown>));
      onUpdate(list);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'users');
      } catch {
        // Logged via handleFirestoreError
      }
    },
  );
}

export interface PostReactionEntry {
  userUid: string;
  userId: number;
  userName: string;
  userAvatar: string;
  reactionType: ReactionType;
  updatedAt: string;
}

const VALID_REACTIONS = new Set<ReactionType>([
  'like',
  'love',
  'care',
  'haha',
  'wow',
  'sad',
  'angry',
]);

function normalizeReactionType(value: unknown): ReactionType | null {
  if (typeof value !== 'string') return null;
  return VALID_REACTIONS.has(value as ReactionType) ? (value as ReactionType) : null;
}

const reactorProfileCache = new Map<string, {name: string; avatar: string}>();

async function hydratePostEngagement(
  postDocId: string,
  postNumericId: number,
  currentUid: string,
): Promise<{
  likes_count: number;
  liked_by_me: boolean;
  my_reaction: ReactionType | null;
  reaction_counts: Partial<Record<ReactionType, number>>;
  comments: CommentItem[];
  comments_count: number;
}> {
  const [likesSnap, legacyReactSnap, commSnap] = await Promise.all([
    getDocs(query(collection(db, 'posts', postDocId, 'likes'), where('postId', '==', postDocId))),
    getDocs(
      query(collection(db, 'posts', postDocId, 'reactions'), where('postId', '==', postDocId)),
    ).catch(() => null),
    getDocs(query(collection(db, 'posts', postDocId, 'comments'), where('postId', '==', postDocId))),
  ]);

  const byUser = new Map<string, ReactionType>();
  if (legacyReactSnap) {
    for (const d of legacyReactSnap.docs) {
      const r = normalizeReactionType(d.data()?.reaction);
      if (r) byUser.set(d.id, r);
    }
  }
  for (const d of likesSnap.docs) {
    const r = normalizeReactionType(d.data()?.reactionType ?? d.data()?.reaction);
    if (r) byUser.set(d.id, r);
  }

  const reaction_counts: Partial<Record<ReactionType, number>> = {};
  let my_reaction: ReactionType | null = null;
  for (const [uid, r] of byUser.entries()) {
    reaction_counts[r] = (reaction_counts[r] || 0) + 1;
    if (uid === currentUid) my_reaction = r;
  }

  const comments: CommentItem[] = commSnap.docs
    .map((d) => {
      const data = d.data();
      const authorUid = String(data.authorUid || '');
      const parentCommentId =
        typeof data.parentCommentId === 'string' && data.parentCommentId.trim()
          ? data.parentCommentId.trim()
          : null;
      const replyToName =
        typeof data.replyToName === 'string' && data.replyToName.trim()
          ? data.replyToName.trim()
          : null;
      return {
        id: uidToNumericId(d.id),
        docId: d.id,
        post_id: postNumericId,
        user_id: uidToNumericId(authorUid),
        author_uid: authorUid,
        content: String(data.content || ''),
        parent_comment_id: parentCommentId,
        reply_to_name: replyToName,
        created_at: tsToIso(data.createdAt),
        author_name: String(data.authorName || 'Member'),
        author_avatar: String(data.authorAvatar || ''),
      };
    })
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

  return {
    likes_count: byUser.size,
    liked_by_me: my_reaction !== null,
    my_reaction,
    reaction_counts,
    comments,
    comments_count: comments.length,
  };
}

/**
 * Real-time subscription to all permanent posts in Cloud Firestore (with reactions & comments).
 * Combines public/friends posts + the signed-in user's own posts (including "only_me" private posts).
 */
export function subscribePostsPermanent(
  currentUid: string,
  onUpdate: (posts: PostItem[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const publicQ = query(collection(db, 'posts'), where('visibility', '==', 'public'));
  const ownQ = query(collection(db, 'posts'), where('authorUid', '==', currentUid));

  let publicDocs = new Map<string, Record<string, unknown>>();
  let ownDocs = new Map<string, Record<string, unknown>>();
  let disposed = false;
  let seq = 0;

  async function hydrateAndEmit() {
    const runSeq = ++seq;
    const merged = new Map<string, Record<string, unknown>>();
    for (const [id, data] of publicDocs.entries()) merged.set(id, data);
    for (const [id, data] of ownDocs.entries()) merged.set(id, data);

    try {
      const hydrated = await Promise.all(
        Array.from(merged.entries()).map(async ([docId, data]) => {
          const postNumericId = uidToNumericId(docId);
          const authorUid = String(data.authorUid || '');
          let engagement = {
            likes_count: 0,
            liked_by_me: false,
            my_reaction: null as ReactionType | null,
            reaction_counts: {} as Partial<Record<ReactionType, number>>,
            comments: [] as CommentItem[],
            comments_count: 0,
          };
          try {
            engagement = await hydratePostEngagement(docId, postNumericId, currentUid);
          } catch {
            // Keep base post visible even if subcollection read fails transiently
          }

          const rawVideoField =
            typeof data.videoUrl === 'string' && data.videoUrl.trim() ? data.videoUrl.trim() : null;
          const rawImageField =
            typeof data.imageUrl === 'string' && data.imageUrl.trim() ? data.imageUrl.trim() : null;
          const looksLikeVideo = (url: string | null): boolean => {
            if (!url) return false;
            const lower = url.toLowerCase();
            if (lower.startsWith('data:video/') || lower.startsWith('fsvideo://')) return true;
            if (/\/uploads\/(?:.+\/)?vid_/.test(lower)) return true;
            const noQuery = lower.split('?')[0].split('#')[0];
            return (
              /\.(mp4|webm|mov|m4v|ogv|ogg|3gp|mkv)$/i.test(noQuery) ||
              lower.includes('%2fvideo.mp4') ||
              lower.includes('/video.mp4')
            );
          };
          const legacyVideoInImage = !rawVideoField && looksLikeVideo(rawImageField);
          const rawVideoUrl = rawVideoField || (legacyVideoInImage ? rawImageField : null);
          const rawImageUrl = legacyVideoInImage ? null : rawImageField;
          const rawVideoThumb =
            typeof data.videoThumbnail === 'string' && data.videoThumbnail.trim()
              ? data.videoThumbnail.trim()
              : rawVideoUrl
                ? rawImageUrl
                : null;
          const resolvedMediaType: 'text' | 'image' | 'video' =
            data.mediaType === 'video' || Boolean(rawVideoUrl)
              ? 'video'
              : data.mediaType === 'image' || Boolean(rawImageUrl)
                ? 'image'
                : 'text';
          const resolvedPostPrivacy: PostPrivacyLevel =
            data.postPrivacy === 'only_me' || data.visibility === 'only_me'
              ? 'only_me'
              : data.postPrivacy === 'friends'
                ? 'friends'
                : 'public';

          return {
            id: postNumericId,
            docId,
            user_id: uidToNumericId(authorUid),
            author_uid: authorUid,
            content: String(data.content || ''),
            image_url: rawImageUrl,
            video_url: rawVideoUrl,
            media_type: resolvedMediaType,
            video_thumbnail: rawVideoThumb,
            duration: typeof data.duration === 'number' && data.duration > 0 ? data.duration : 0,
            comments_disabled: Boolean(data.commentsDisabled),
            edited: Boolean(data.edited),
            post_privacy: resolvedPostPrivacy,
            page_id: typeof data.pageId === 'string' && data.pageId ? data.pageId : null,
            page_name: typeof data.pageName === 'string' && data.pageName ? data.pageName : null,
            page_avatar: typeof data.pageAvatar === 'string' && data.pageAvatar ? data.pageAvatar : null,
            page_category: typeof data.pageCategory === 'string' && data.pageCategory ? data.pageCategory : null,
            created_at: tsToIso(data.createdAt),
            author_name: String(data.authorName || 'Member'),
            author_avatar: String(data.authorAvatar || ''),
            author_work: typeof data.authorWork === 'string' ? data.authorWork : '',
            ...engagement,
          } satisfies PostItem;
        }),
      );

      if (disposed || runSeq !== seq) return;
      hydrated.sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      );
      onUpdate(hydrated);
    } catch (err) {
      if (onError) onError(err);
    }
  }

  const unsubPublic = onSnapshot(
    publicQ,
    (snap) => {
      const next = new Map<string, Record<string, unknown>>();
      for (const d of snap.docs) {
        next.set(d.id, d.data() as Record<string, unknown>);
      }
      publicDocs = next;
      void hydrateAndEmit();
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'posts');
      } catch {
        // Logged via handleFirestoreError
      }
    },
  );

  const unsubOwn = onSnapshot(
    ownQ,
    (snap) => {
      const next = new Map<string, Record<string, unknown>>();
      for (const d of snap.docs) {
        next.set(d.id, d.data() as Record<string, unknown>);
      }
      ownDocs = next;
      void hydrateAndEmit();
    },
    () => {
      // Non-fatal fallback
    },
  );

  return () => {
    disposed = true;
    unsubPublic();
    unsubOwn();
  };
}

export function generatePostDocId(): string {
  return makeDocId('post');
}

/**
 * Create a new post in Cloud Firestore FIRST (after media upload completes).
 * Throws real Firestore error if write fails or if a video post has an empty videoUrl.
 */
export async function createPostPermanent(
  author: UserProfile,
  payload: {
    postId?: string;
    content: string;
    imageUrl?: string | null;
    videoUrl?: string | null;
    videoThumbnail?: string | null;
    duration?: number;
    mediaType?: 'text' | 'image' | 'video';
    postPrivacy?: PostPrivacyLevel;
    page?: SocialPageDoc | null;
  },
): Promise<PostItem> {
  if (!author.uid) {
    throw new Error('You must be signed in with a verified account to post.');
  }
  const cleanContent = clamp(payload.content, 2000);
  const cleanImage = clamp(payload.imageUrl, 550000);
  const cleanVideo = clamp(payload.videoUrl, 2048);
  const cleanThumbnail = clamp(payload.videoThumbnail ?? (cleanVideo ? cleanImage : ''), 550000);
  const cleanDuration =
    typeof payload.duration === 'number' && Number.isFinite(payload.duration)
      ? Math.max(0, Math.min(3600, Math.round(payload.duration)))
      : 0;

  if (payload.mediaType === 'video' && !cleanVideo) {
    throw new Error('Video upload did not finish. Please try uploading again.');
  }
  if (!cleanContent && !cleanImage && !cleanVideo) {
    throw new Error('Write something or attach a photo/video before posting.');
  }

  const resolvedMediaType: 'text' | 'image' | 'video' =
    payload.mediaType || (cleanVideo ? 'video' : cleanImage ? 'image' : 'text');

  const page = payload.page || null;
  const resolvedPostPrivacy: PostPrivacyLevel = page
    ? 'public'
    : payload.postPrivacy === 'friends' || payload.postPrivacy === 'only_me'
      ? payload.postPrivacy
      : 'public';
  const visibility: 'public' | 'only_me' = resolvedPostPrivacy === 'only_me' ? 'only_me' : 'public';

  const postId = payload.postId && /^[a-zA-Z0-9_-]{1,128}$/.test(payload.postId)
    ? payload.postId
    : makeDocId('post');
  const postRef = doc(db, 'posts', postId);
  try {
    await setDoc(postRef, {
      id: postId,
      authorUid: author.uid,
      authorName: clamp(author.name, 60) || 'Verve Member',
      authorAvatar: clamp(author.avatar_url, 450000),
      authorWork: clamp(author.work, 100),
      content: cleanContent,
      imageUrl: cleanImage,
      videoUrl: cleanVideo,
      mediaType: resolvedMediaType,
      videoThumbnail: cleanThumbnail,
      duration: cleanDuration,
      commentsDisabled: false,
      edited: false,
      postPrivacy: resolvedPostPrivacy,
      pageId: page ? clamp(page.pageId, 128) : '',
      pageName: page ? clamp(page.pageName, 80) : '',
      pageAvatar: page ? clamp(page.pagePhoto, 450000) : '',
      pageCategory: page ? clamp(page.category, 40) : '',
      visibility,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `posts/${postId}`);
  }

  return {
    id: uidToNumericId(postId),
    docId: postId,
    user_id: author.id,
    author_uid: author.uid,
    content: cleanContent,
    image_url: cleanImage || null,
    video_url: cleanVideo || null,
    media_type: resolvedMediaType,
    video_thumbnail: cleanThumbnail || null,
    duration: cleanDuration,
    comments_disabled: false,
    edited: false,
    post_privacy: resolvedPostPrivacy,
    page_id: page ? page.pageId : null,
    page_name: page ? page.pageName : null,
    page_avatar: page ? page.pagePhoto : null,
    page_category: page ? page.category : null,
    created_at: new Date().toISOString(),
    author_name: author.name,
    author_avatar: author.avatar_url,
    author_work: author.work,
    likes_count: 0,
    liked_by_me: false,
    my_reaction: null,
    reaction_counts: {},
    comments_count: 0,
    comments: [],
  };
}

export async function updatePostPermanent(
  postDocId: string,
  updates: {
    content: string;
    imageUrl?: string | null;
    videoUrl?: string | null;
  },
): Promise<void> {
  const cleanContent = clamp(updates.content, 2000);
  const cleanImage = clamp(updates.imageUrl, 550000);
  const cleanVideo = clamp(updates.videoUrl, 2048);
  if (!cleanContent && !cleanImage && !cleanVideo) {
    throw new Error('Post cannot be empty.');
  }
  const nextMediaType: 'text' | 'image' | 'video' = cleanVideo
    ? 'video'
    : cleanImage
      ? 'image'
      : 'text';
  try {
    const updatePayload: Record<string, unknown> = {
      content: cleanContent,
      imageUrl: cleanImage,
      videoUrl: cleanVideo,
      mediaType: nextMediaType,
      edited: true,
      updatedAt: serverTimestamp(),
    };
    if (!cleanVideo) {
      updatePayload.videoThumbnail = '';
    }
    await updateDoc(doc(db, 'posts', postDocId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${postDocId}`);
  }
}

export async function setPostCommentsDisabledPermanent(
  postDocId: string,
  commentsDisabled: boolean,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'posts', postDocId), {
      commentsDisabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `posts/${postDocId}`);
  }
}

export async function deletePostPermanent(
  postDocId: string,
  mediaUrls?: {imageUrl?: string | null; videoUrl?: string | null},
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'posts', postDocId));
    // Clean up Firebase Storage media if stored there
    if (mediaUrls?.imageUrl) {
      await deleteFirebaseStorageUrlIfApplicable(mediaUrls.imageUrl);
    }
    if (mediaUrls?.videoUrl) {
      await deleteFirebaseStorageUrlIfApplicable(mediaUrls.videoUrl);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `posts/${postDocId}`);
  }
}

/**
 * Subscribe to the signed-in user's saved posts in Cloud Firestore (`saved` collection).
 */
export function subscribeSavedPostsPermanent(
  currentUid: string,
  onUpdate: (savedPostIds: Set<string>) => void,
): Unsubscribe {
  const q = query(collection(db, 'saved'), where('userUid', '==', currentUid));
  return onSnapshot(
    q,
    (snap) => {
      const ids = new Set<string>();
      for (const d of snap.docs) {
        const pid = d.data()?.postId;
        if (typeof pid === 'string' && pid) ids.add(pid);
      }
      onUpdate(ids);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'saved');
      } catch {
        // Logged
      }
    },
  );
}

export async function toggleSavePostPermanent(
  currentUid: string,
  postDocId: string,
): Promise<boolean> {
  const savedId = `${currentUid}_${postDocId}`.slice(0, 128);
  const ref = doc(db, 'saved', savedId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await deleteDoc(ref);
      return false;
    }
    await setDoc(ref, {
      id: savedId,
      userUid: currentUid,
      postId: postDocId,
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `saved/${savedId}`);
  }
}

/**
 * Subscribe to the signed-in user's hidden posts (`hiddenPosts` collection).
 */
export function subscribeHiddenPostsPermanent(
  currentUid: string,
  onUpdate: (hiddenPostIds: Set<string>) => void,
): Unsubscribe {
  const q = query(collection(db, 'hiddenPosts'), where('userUid', '==', currentUid));
  return onSnapshot(
    q,
    (snap) => {
      const ids = new Set<string>();
      for (const d of snap.docs) {
        const pid = d.data()?.postId;
        if (typeof pid === 'string' && pid) ids.add(pid);
      }
      onUpdate(ids);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'hiddenPosts');
      } catch {
        // Logged
      }
    },
  );
}

export async function hidePostPermanent(currentUid: string, postDocId: string): Promise<void> {
  const hiddenId = `${currentUid}_${postDocId}`.slice(0, 128);
  const ref = doc(db, 'hiddenPosts', hiddenId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) return;
    await setDoc(ref, {
      id: hiddenId,
      userUid: currentUid,
      postId: postDocId,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `hiddenPosts/${hiddenId}`);
  }
}

export async function unhidePostPermanent(currentUid: string, postDocId: string): Promise<void> {
  const hiddenId = `${currentUid}_${postDocId}`.slice(0, 128);
  try {
    await deleteDoc(doc(db, 'hiddenPosts', hiddenId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `hiddenPosts/${hiddenId}`);
  }
}

export async function reportPostPermanent(params: {
  reporterUid: string;
  postDocId: string;
  targetAuthorUid: string;
  reason: PostReportReason;
  details?: string;
}): Promise<void> {
  const reportId = makeDocId('rpt');
  try {
    await setDoc(doc(db, 'reports', reportId), {
      id: reportId,
      reporterUid: params.reporterUid,
      postId: params.postDocId,
      targetAuthorUid: params.targetAuthorUid,
      reason: params.reason,
      details: clamp(params.details, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reports/${reportId}`);
  }
}

/**
 * Real-time onSnapshot subscription to a post's reactions (posts/{postId}/likes + legacy reactions).
 * Powers instant Like/Wow count updates and the Facebook-style "People who reacted" popup.
 */
export function subscribePostReactionsPermanent(
  postDocId: string,
  currentUid: string,
  onUpdate: (data: {
    items: PostReactionEntry[];
    likes_count: number;
    liked_by_me: boolean;
    my_reaction: ReactionType | null;
    reaction_counts: Partial<Record<ReactionType, number>>;
  }) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  let latestLikes = new Map<string, PostReactionEntry>();
  let latestLegacy = new Map<string, PostReactionEntry>();
  let disposed = false;

  async function emitMerged() {
    if (disposed) return;
    const merged = new Map<string, PostReactionEntry>();
    for (const [uid, entry] of latestLegacy.entries()) {
      merged.set(uid, entry);
    }
    for (const [uid, entry] of latestLikes.entries()) {
      merged.set(uid, entry);
    }

    // Hydrate any legacy reaction entries that didn't store userName/userAvatar directly
    const missingUids = Array.from(merged.values())
      .filter((e) => !e.userName || e.userName === 'Member')
      .map((e) => e.userUid)
      .filter((uid) => !reactorProfileCache.has(uid));

    if (missingUids.length > 0) {
      await Promise.all(
        missingUids.slice(0, 30).map(async (uid) => {
          try {
            const snap = await getDoc(doc(db, 'users', uid));
            if (snap.exists()) {
              const d = snap.data();
              reactorProfileCache.set(uid, {
                name: String(d.name || 'Member'),
                avatar: typeof d.avatarUrl === 'string' ? d.avatarUrl : '',
              });
            }
          } catch {
            // Keep default label
          }
        }),
      );
    }

    if (disposed) return;

    const reaction_counts: Partial<Record<ReactionType, number>> = {};
    let my_reaction: ReactionType | null = null;
    const items: PostReactionEntry[] = [];

    for (const entry of merged.values()) {
      const cached = reactorProfileCache.get(entry.userUid);
      const resolved: PostReactionEntry = {
        ...entry,
        userName:
          entry.userName && entry.userName !== 'Member'
            ? entry.userName
            : cached?.name || entry.userName || 'Member',
        userAvatar: entry.userAvatar || cached?.avatar || '',
      };
      items.push(resolved);
      reaction_counts[resolved.reactionType] = (reaction_counts[resolved.reactionType] || 0) + 1;
      if (resolved.userUid === currentUid) {
        my_reaction = resolved.reactionType;
      }
    }

    items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

    onUpdate({
      items,
      likes_count: items.length,
      liked_by_me: my_reaction !== null,
      my_reaction,
      reaction_counts,
    });
  }

  const likesQ = query(collection(db, 'posts', postDocId, 'likes'), where('postId', '==', postDocId));
  const legacyQ = query(
    collection(db, 'posts', postDocId, 'reactions'),
    where('postId', '==', postDocId),
  );

  const unsubLikes = onSnapshot(
    likesQ,
    (snap) => {
      const next = new Map<string, PostReactionEntry>();
      for (const d of snap.docs) {
        const data = d.data();
        const r = normalizeReactionType(data.reactionType ?? data.reaction);
        if (!r) continue;
        const uid = String(data.userUid || d.id);
        const userName = String(data.userName || 'Member');
        const userAvatar = typeof data.userAvatar === 'string' ? data.userAvatar : '';
        if (userName && userName !== 'Member') {
          reactorProfileCache.set(uid, {name: userName, avatar: userAvatar});
        }
        next.set(uid, {
          userUid: uid,
          userId: uidToNumericId(uid),
          userName,
          userAvatar,
          reactionType: r,
          updatedAt: tsToIso(data.updatedAt || data.createdAt),
        });
      }
      latestLikes = next;
      void emitMerged();
    },
    (error) => {
      if (onError) onError(error);
    },
  );

  const unsubLegacy = onSnapshot(
    legacyQ,
    (snap) => {
      const next = new Map<string, PostReactionEntry>();
      for (const d of snap.docs) {
        const data = d.data();
        const r = normalizeReactionType(data.reaction);
        if (!r) continue;
        const uid = String(data.userUid || d.id);
        next.set(uid, {
          userUid: uid,
          userId: uidToNumericId(uid),
          userName: 'Member',
          userAvatar: '',
          reactionType: r,
          updatedAt: tsToIso(data.updatedAt || data.createdAt),
        });
      }
      latestLegacy = next;
      void emitMerged();
    },
    () => {
      // Legacy subcollection optional
    },
  );

  return () => {
    disposed = true;
    unsubLikes();
    unsubLegacy();
  };
}

export async function toggleReactionPermanent(
  postDocId: string,
  actor: UserProfile,
  postAuthorUid: string | undefined,
  reaction: ReactionType = 'like',
): Promise<{
  liked: boolean;
  my_reaction: ReactionType | null;
  likes_count: number;
  reaction_counts: Partial<Record<ReactionType, number>>;
}> {
  if (!actor.uid) throw new Error('Not authenticated.');
  const likePath = `posts/${postDocId}/likes/${actor.uid}`;
  const likeRef = doc(db, 'posts', postDocId, 'likes', actor.uid);
  const legacyRef = doc(db, 'posts', postDocId, 'reactions', actor.uid);
  const safeName = clamp(actor.name, 60) || 'Member';
  const safeAvatar = clamp(actor.avatar_url, 450000);

  try {
    const [existingLike, existingLegacy] = await Promise.all([
      getDoc(likeRef),
      getDoc(legacyRef).catch(() => null),
    ]);

    const currentType = existingLike.exists()
      ? normalizeReactionType(existingLike.data()?.reactionType ?? existingLike.data()?.reaction)
      : existingLegacy?.exists()
        ? normalizeReactionType(existingLegacy.data()?.reaction)
        : null;

    if (currentType === reaction) {
      // Toggle off: remove reaction cleanly from likes (and legacy reactions if present)
      if (existingLike.exists()) await deleteDoc(likeRef);
      if (existingLegacy?.exists()) await deleteDoc(legacyRef).catch(() => {});
    } else if (existingLike.exists()) {
      // Switch reaction type in place (e.g. Like -> Wow)
      await updateDoc(likeRef, {
        reactionType: reaction,
        userName: safeName,
        userAvatar: safeAvatar,
        updatedAt: serverTimestamp(),
      });
      if (existingLegacy?.exists()) await deleteDoc(legacyRef).catch(() => {});
    } else {
      // Create new reaction at posts/{postId}/likes/{userId}
      await setDoc(likeRef, {
        postId: postDocId,
        userUid: actor.uid,
        userName: safeName,
        userAvatar: safeAvatar,
        reactionType: reaction,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (existingLegacy?.exists()) await deleteDoc(legacyRef).catch(() => {});
      if (!existingLegacy?.exists() && postAuthorUid && postAuthorUid !== actor.uid) {
        createNotificationPermanent({
          recipientUid: postAuthorUid,
          actor,
          type: 'like',
          message: `${actor.name} reacted (${reaction}) to your post.`,
        }).catch(() => {});
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, likePath);
  }

  const [likesSnap, legacySnap] = await Promise.all([
    getDocs(query(collection(db, 'posts', postDocId, 'likes'), where('postId', '==', postDocId))),
    getDocs(
      query(collection(db, 'posts', postDocId, 'reactions'), where('postId', '==', postDocId)),
    ).catch(() => null),
  ]);

  const byUser = new Map<string, ReactionType>();
  if (legacySnap) {
    for (const d of legacySnap.docs) {
      const r = normalizeReactionType(d.data()?.reaction);
      if (r) byUser.set(d.id, r);
    }
  }
  for (const d of likesSnap.docs) {
    const r = normalizeReactionType(d.data()?.reactionType ?? d.data()?.reaction);
    if (r) byUser.set(d.id, r);
  }

  const reaction_counts: Partial<Record<ReactionType, number>> = {};
  let my_reaction: ReactionType | null = null;
  for (const [uid, r] of byUser.entries()) {
    reaction_counts[r] = (reaction_counts[r] || 0) + 1;
    if (uid === actor.uid) my_reaction = r;
  }

  return {
    liked: my_reaction !== null,
    my_reaction,
    likes_count: byUser.size,
    reaction_counts,
  };
}

export async function addCommentPermanent(
  postDocId: string,
  postNumericId: number,
  actor: UserProfile,
  postAuthorUid: string | undefined,
  content: string,
  replyTarget?: {
    parentCommentId: string;
    replyToName: string;
    replyToAuthorUid?: string;
  },
): Promise<CommentItem> {
  if (!actor.uid) throw new Error('Not authenticated.');
  const clean = clamp(content, 1000);
  if (!clean) throw new Error('Comment cannot be empty.');
  const parentCommentId = replyTarget?.parentCommentId
    ? clamp(replyTarget.parentCommentId, 128)
    : '';
  const replyToName = parentCommentId ? clamp(replyTarget?.replyToName, 60) : '';
  const commentId = makeDocId('cmt');
  const commentPath = `posts/${postDocId}/comments/${commentId}`;
  try {
    await setDoc(doc(db, 'posts', postDocId, 'comments', commentId), {
      id: commentId,
      postId: postDocId,
      authorUid: actor.uid,
      authorName: clamp(actor.name, 60) || 'Member',
      authorAvatar: clamp(actor.avatar_url, 450000),
      content: clean,
      parentCommentId,
      replyToName,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, commentPath);
  }

  // Notify the comment author being replied to
  if (parentCommentId && replyTarget?.replyToAuthorUid && replyTarget.replyToAuthorUid !== actor.uid) {
    createNotificationPermanent({
      recipientUid: replyTarget.replyToAuthorUid,
      actor,
      type: 'comment',
      message: `${actor.name} replied to your comment: "${clean.slice(0, 60)}"`,
    }).catch(() => {});
  }

  // Also notify the post author if they aren't the actor (and weren't already notified as reply target)
  if (
    postAuthorUid &&
    postAuthorUid !== actor.uid &&
    postAuthorUid !== replyTarget?.replyToAuthorUid
  ) {
    createNotificationPermanent({
      recipientUid: postAuthorUid,
      actor,
      type: 'comment',
      message: parentCommentId
        ? `${actor.name} replied to a comment on your post: "${clean.slice(0, 60)}"`
        : `${actor.name} commented on your post: "${clean.slice(0, 60)}"`,
    }).catch(() => {});
  }

  return {
    id: uidToNumericId(commentId),
    docId: commentId,
    post_id: postNumericId,
    user_id: actor.id,
    author_uid: actor.uid,
    content: clean,
    parent_comment_id: parentCommentId || null,
    reply_to_name: replyToName || null,
    created_at: new Date().toISOString(),
    author_name: actor.name,
    author_avatar: actor.avatar_url,
  };
}

export async function deleteCommentPermanent(
  postDocId: string,
  commentDocId: string,
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'posts', postDocId, 'comments', commentDocId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `posts/${postDocId}/comments/${commentDocId}`);
  }
}

/**
 * Subscribe to permanent friendships & follows in Cloud Firestore.
 */
export function subscribeNetworkPermanent(
  currentUid: string,
  allUsers: UserProfile[],
  onUpdate: (network: NetworkData) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  let latestFriendDocs: Array<{id: string; data: Record<string, unknown>}> = [];
  let latestFollowDocs: Array<{id: string; data: Record<string, unknown>}> = [];

  const recompute = () => {
    const userByUid = new Map<string, UserProfile>();
    for (const u of allUsers) {
      if (u.uid) userByUid.set(u.uid, u);
    }

    const friends: UserProfile[] = [];
    const incomingRequests: (UserProfile & {request_id: number; requested_at: string})[] = [];
    const outgoingRequests: (UserProfile & {request_id: number; requested_at: string})[] = [];
    const connectedUids = new Set<string>([currentUid]);

    for (const f of latestFriendDocs) {
      const reqUid = String(f.data.requesterUid || '');
      const addrUid = String(f.data.addresseeUid || '');
      const status = String(f.data.status || '');
      const peerUid = reqUid === currentUid ? addrUid : reqUid;
      const peer = userByUid.get(peerUid);
      if (!peer) continue;

      if (status === 'accepted') {
        connectedUids.add(peerUid);
        friends.push({...peer, friendship_status: 'friends'});
      } else if (status === 'pending') {
        connectedUids.add(peerUid);
        const requestedAt = tsToIso(f.data.createdAt);
        if (addrUid === currentUid) {
          incomingRequests.push({
            ...peer,
            friendship_status: 'incoming_pending',
            request_id: uidToNumericId(f.id),
            requested_at: requestedAt,
          });
        } else if (reqUid === currentUid) {
          outgoingRequests.push({
            ...peer,
            friendship_status: 'outgoing_pending',
            request_id: uidToNumericId(f.id),
            requested_at: requestedAt,
          });
        }
      }
    }

    const followingIds: number[] = [];
    for (const fl of latestFollowDocs) {
      if (fl.data.followerUid === currentUid && typeof fl.data.followingUid === 'string') {
        followingIds.push(uidToNumericId(fl.data.followingUid));
      }
    }

    const suggestions = allUsers.filter((u) => u.uid && !connectedUids.has(u.uid));

    onUpdate({
      friends,
      incomingRequests,
      outgoingRequests,
      suggestions,
      followingIds,
    });
  };

  const unsubFriends = onSnapshot(
    query(collection(db, 'friendships'), where('participantUids', 'array-contains', currentUid)),
    (snap) => {
      latestFriendDocs = snap.docs.map((d) => ({id: d.id, data: d.data() as Record<string, unknown>}));
      recompute();
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'friendships');
      } catch {
        // Logged
      }
    },
  );

  const unsubFollows = onSnapshot(
    query(collection(db, 'follows'), where('followerUid', '==', currentUid)),
    (snap) => {
      latestFollowDocs = snap.docs.map((d) => ({id: d.id, data: d.data() as Record<string, unknown>}));
      recompute();
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'follows');
      } catch {
        // Logged
      }
    },
  );

  recompute();

  return () => {
    unsubFriends();
    unsubFollows();
  };
}

export async function sendFriendRequestPermanent(
  myUser: UserProfile,
  targetUser: UserProfile,
): Promise<void> {
  if (!myUser.uid || !targetUser.uid) throw new Error('Invalid user account.');
  const fid = canonicalPairId(myUser.uid, targetUser.uid);
  const ref = doc(db, 'friendships', fid);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      if (existing.data()?.status === 'declined') {
        await deleteDoc(ref);
      } else {
        return;
      }
    }
    const pair = [myUser.uid, targetUser.uid].sort();
    await setDoc(ref, {
      id: fid,
      requesterUid: myUser.uid,
      addresseeUid: targetUser.uid,
      participantUids: pair,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `friendships/${fid}`);
  }

  createNotificationPermanent({
    recipientUid: targetUser.uid,
    actor: myUser,
    type: 'friend_request',
    message: `${myUser.name} sent you a friend request.`,
  }).catch(() => {});
}

export async function respondFriendRequestPermanent(
  myUser: UserProfile,
  requesterUser: UserProfile,
  action: 'accept' | 'decline',
): Promise<void> {
  if (!myUser.uid || !requesterUser.uid) throw new Error('Invalid user account.');
  const fid = canonicalPairId(myUser.uid, requesterUser.uid);
  const ref = doc(db, 'friendships', fid);
  try {
    await updateDoc(ref, {
      status: action === 'accept' ? 'accepted' : 'declined',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `friendships/${fid}`);
  }

  if (action === 'accept') {
    createNotificationPermanent({
      recipientUid: requesterUser.uid,
      actor: myUser,
      type: 'friend_accepted',
      message: `${myUser.name} accepted your friend request.`,
    }).catch(() => {});
  }
}

export async function removeFriendshipPermanent(myUid: string, targetUid: string): Promise<void> {
  const fid = canonicalPairId(myUid, targetUid);
  try {
    await deleteDoc(doc(db, 'friendships', fid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `friendships/${fid}`);
  }
}

export async function toggleFollowPermanent(
  myUser: UserProfile,
  targetUser: UserProfile,
): Promise<boolean> {
  if (!myUser.uid || !targetUser.uid) throw new Error('Invalid user account.');
  const fid = `${myUser.uid}_${targetUser.uid}`;
  const ref = doc(db, 'follows', fid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await deleteDoc(ref);
      return false;
    }
    await setDoc(ref, {
      id: fid,
      followerUid: myUser.uid,
      followingUid: targetUser.uid,
      createdAt: serverTimestamp(),
    });
    createNotificationPermanent({
      recipientUid: targetUser.uid,
      actor: myUser,
      type: 'follow',
      message: `${myUser.name} started following you.`,
    }).catch(() => {});
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `follows/${fid}`);
  }
}

function formatMessagePreview(msg: ChatMessage): string {
  if (msg.content && msg.content.trim()) return msg.content;
  switch (msg.message_type) {
    case 'image':
      return 'Photo';
    case 'video':
      return 'Video';
    case 'voice':
      return 'Voice message';
    case 'document':
      return msg.media_name ? `Document: ${msg.media_name}` : 'Document';
    case 'location':
      return msg.location_label ? `Location: ${msg.location_label}` : 'Shared location';
    default:
      return msg.content || '';
  }
}

/**
 * Subscribe to real-time messages (text, media, voice, document, location & call logs) in Cloud Firestore.
 */
export function subscribeMessagesPermanent(
  currentUid: string,
  allUsers: UserProfile[],
  onUpdate: (data: {
    messagesByPeer: Record<number, ChatMessage[]>;
    conversations: ConversationSummary[];
  }) => void,
): Unsubscribe {
  const q = query(collection(db, 'messages'), where('participantUids', 'array-contains', currentUid));
  return onSnapshot(
    q,
    (snap) => {
      const userByUid = new Map<string, UserProfile>();
      for (const u of allUsers) {
        if (u.uid && u.uid !== currentUid) userByUid.set(u.uid, u);
      }

      const byPeer: Record<number, ChatMessage[]> = {};
      const unreadByPeer = new Map<number, number>();
      const lastByPeer = new Map<number, ChatMessage>();

      const allowedTypes = new Set<ChatMessageType>([
        'text',
        'call',
        'image',
        'video',
        'voice',
        'document',
        'location',
      ]);

      const allMsgs: ChatMessage[] = snap.docs
        .map((d) => {
          const data = d.data();
          const senderUid = String(data.senderUid || '');
          const receiverUid = String(data.receiverUid || '');
          const rawType = String(data.messageType || 'text') as ChatMessageType;
          const messageType: ChatMessageType = allowedTypes.has(rawType) ? rawType : 'text';
          return {
            id: uidToNumericId(d.id),
            docId: d.id,
            sender_id: uidToNumericId(senderUid),
            receiver_id: uidToNumericId(receiverUid),
            sender_uid: senderUid,
            receiver_uid: receiverUid,
            content: String(data.content || ''),
            message_type: messageType,
            media_url: typeof data.mediaUrl === 'string' ? data.mediaUrl : '',
            media_name: typeof data.mediaName === 'string' ? data.mediaName : '',
            media_size: typeof data.mediaSize === 'number' ? data.mediaSize : 0,
            voice_duration_sec: typeof data.voiceDurationSec === 'number' ? data.voiceDurationSec : 0,
            location_lat: typeof data.locationLat === 'number' ? data.locationLat : 0,
            location_lng: typeof data.locationLng === 'number' ? data.locationLng : 0,
            location_label: typeof data.locationLabel === 'string' ? data.locationLabel : '',
            call_type: (data.callType || '') as '' | 'audio' | 'video',
            call_status: (data.callStatus || '') as '' | 'completed' | 'missed' | 'declined',
            call_duration_sec: typeof data.callDurationSec === 'number' ? data.callDurationSec : 0,
            read: Boolean(data.read),
            created_at: tsToIso(data.createdAt),
          };
        })
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

      for (const msg of allMsgs) {
        const peerUid = msg.sender_uid === currentUid ? msg.receiver_uid! : msg.sender_uid!;
        const peerNumId = uidToNumericId(peerUid);
        if (!byPeer[peerNumId]) byPeer[peerNumId] = [];
        byPeer[peerNumId].push(msg);
        lastByPeer.set(peerNumId, msg);
        if (msg.receiver_uid === currentUid && !msg.read) {
          unreadByPeer.set(peerNumId, (unreadByPeer.get(peerNumId) || 0) + 1);
        }
      }

      const conversations: ConversationSummary[] = Array.from(userByUid.values())
        .map((u) => {
          const last = lastByPeer.get(u.id);
          return {
            user: u,
            last_message: last ? formatMessagePreview(last) : null,
            last_message_at: last?.created_at || null,
            last_sender_id: last?.sender_id || null,
            unread_count: unreadByPeer.get(u.id) || 0,
          };
        })
        .sort((a, b) => {
          const ta = a.last_message_at ? new Date(a.last_message_at).getTime() : 0;
          const tb = b.last_message_at ? new Date(b.last_message_at).getTime() : 0;
          return tb - ta;
        });

      onUpdate({messagesByPeer: byPeer, conversations});
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'messages');
      } catch {
        // Logged
      }
    },
  );
}

export interface RichMessageAttachment {
  messageType: ChatMessageType;
  mediaUrl?: string;
  mediaName?: string;
  mediaSize?: number;
  voiceDurationSec?: number;
  locationLat?: number;
  locationLng?: number;
  locationLabel?: string;
}

export async function sendMessagePermanent(
  senderUid: string,
  receiverUid: string,
  content: string,
  callMeta?: {
    callType: 'audio' | 'video';
    callStatus: 'completed' | 'missed' | 'declined';
    callDurationSec: number;
  },
  attachment?: RichMessageAttachment,
): Promise<ChatMessage> {
  const clean = clamp(content, 2000);
  const msgType: ChatMessageType = callMeta
    ? 'call'
    : attachment?.messageType || 'text';
  const mediaUrl = clamp(attachment?.mediaUrl, 650000);
  const mediaName = clamp(attachment?.mediaName, 180);
  const mediaSize = Math.max(0, Math.min(104857600, Math.round(attachment?.mediaSize || 0)));
  const voiceDurationSec = Math.max(0, Math.min(3600, Math.round(attachment?.voiceDurationSec || 0)));
  const locationLat = typeof attachment?.locationLat === 'number' ? attachment.locationLat : 0;
  const locationLng = typeof attachment?.locationLng === 'number' ? attachment.locationLng : 0;
  const locationLabel = clamp(attachment?.locationLabel, 200);

  if (!clean && !mediaUrl && msgType !== 'location') {
    throw new Error('Message cannot be empty.');
  }

  const msgId = makeDocId('msg');
  const pair = [senderUid, receiverUid].sort();
  try {
    await Promise.race([
      setDoc(doc(db, 'messages', msgId), {
        id: msgId,
        senderUid,
        receiverUid,
        participantUids: pair,
        content: clean,
        messageType: msgType,
        mediaUrl,
        mediaName,
        mediaSize,
        voiceDurationSec,
        locationLat,
        locationLng,
        locationLabel,
        callType: callMeta ? callMeta.callType : '',
        callStatus: callMeta ? callMeta.callStatus : '',
        callDurationSec: callMeta ? Math.max(0, Math.round(callMeta.callDurationSec)) : 0,
        read: false,
        createdAt: serverTimestamp(),
      }),
      new Promise<never>((_, reject) => {
        window.setTimeout(() => {
          reject(
            new Error(
              'Message timed out (Firestore write limit or slow network). Tap Retry to send.',
            ),
          );
        }, 12000);
      }),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `messages/${msgId}`);
  }

  return {
    id: uidToNumericId(msgId),
    docId: msgId,
    sender_id: uidToNumericId(senderUid),
    receiver_id: uidToNumericId(receiverUid),
    sender_uid: senderUid,
    receiver_uid: receiverUid,
    content: clean,
    message_type: msgType,
    media_url: mediaUrl,
    media_name: mediaName,
    media_size: mediaSize,
    voice_duration_sec: voiceDurationSec,
    location_lat: locationLat,
    location_lng: locationLng,
    location_label: locationLabel,
    call_type: callMeta?.callType || '',
    call_status: callMeta?.callStatus || '',
    call_duration_sec: callMeta?.callDurationSec || 0,
    read: false,
    created_at: new Date().toISOString(),
  };
}

export async function deleteMessagePermanent(
  messageDocId: string,
  mediaUrl?: string | null,
): Promise<void> {
  if (!messageDocId) return;
  try {
    await deleteDoc(doc(db, 'messages', messageDocId));
    if (mediaUrl) {
      await deleteFirebaseStorageUrlIfApplicable(mediaUrl);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `messages/${messageDocId}`);
  }
}

let quotaExhaustedUntilMs = 0;

function isQuotaError(err: unknown): boolean {
  const code = (err as {code?: string} | null)?.code || '';
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    code === 'resource-exhausted' ||
    msg.toLowerCase().includes('quota limit exceeded') ||
    msg.toLowerCase().includes('resource-exhausted')
  );
}

function recordQuotaBackoff(err: unknown): void {
  if (isQuotaError(err)) {
    // Pause non-essential background writes for 5 minutes to avoid overloading Firestore backoff queue
    quotaExhaustedUntilMs = Date.now() + 5 * 60 * 1000;
  }
}

/**
 * Real-time Online Presence (`presence/{uid}`)
 * Uses updateDoc first (0 extra getDoc reads) and backs off automatically on quota exhaustion.
 */
export async function updatePresencePermanent(uid: string, online: boolean): Promise<void> {
  if (!uid || Date.now() < quotaExhaustedUntilMs) return;
  const ref = doc(db, 'presence', uid);
  try {
    await updateDoc(ref, {
      online,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    const code = (err as {code?: string} | null)?.code || '';
    if (code === 'not-found') {
      try {
        await setDoc(ref, {
          uid,
          online,
          visibility: 'public',
          lastSeen: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (createErr) {
        recordQuotaBackoff(createErr);
      }
      return;
    }
    recordQuotaBackoff(err);
  }
}

export function subscribePresencePermanent(
  onUpdate: (presenceByUid: Record<string, PresenceRecord>) => void,
): Unsubscribe {
  const q = query(collection(db, 'presence'), where('visibility', '==', 'public'));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, PresenceRecord> = {};
      for (const d of snap.docs) {
        const data = d.data();
        map[d.id] = {
          uid: d.id,
          online: Boolean(data.online),
          lastSeen: tsToIso(data.lastSeen),
        };
      }
      onUpdate(map);
    },
    () => {
      // Non-fatal
    },
  );
}

const lastTypingWriteByPair = new Map<string, {isTyping: boolean; atMs: number}>();

/**
 * Real-time 1-on-1 Typing Indicators (`typingStates/{pairId}_{userUid}`)
 * Throttled so typing a sentence sends at most 1 write every 6 seconds instead of 1 write per keystroke.
 */
export async function setTypingStatePermanent(
  myUid: string,
  targetUid: string,
  isTyping: boolean,
): Promise<void> {
  if (!myUid || !targetUid || myUid === targetUid) return;
  if (Date.now() < quotaExhaustedUntilMs) return;

  const pairId = canonicalPairId(myUid, targetUid);
  const stateId = `${pairId}_${myUid}`.slice(0, 128);
  const now = Date.now();
  const prev = lastTypingWriteByPair.get(stateId);

  // Skip redundant writes: if already typing within 6s, or already not-typing, do not write again
  if (isTyping && prev?.isTyping && now - prev.atMs < 6000) return;
  if (!isTyping && (!prev || !prev.isTyping)) return;

  lastTypingWriteByPair.set(stateId, {isTyping, atMs: now});
  const ref = doc(db, 'typingStates', stateId);
  try {
    await updateDoc(ref, {
      isTyping,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    const code = (err as {code?: string} | null)?.code || '';
    if (code === 'not-found') {
      try {
        const pair = [myUid, targetUid].sort();
        await setDoc(ref, {
          id: stateId,
          pairId,
          userUid: myUid,
          targetUid,
          participantUids: pair,
          isTyping,
          updatedAt: serverTimestamp(),
        });
      } catch (createErr) {
        recordQuotaBackoff(createErr);
      }
      return;
    }
    recordQuotaBackoff(err);
  }
}

export function subscribeTypingStatesPermanent(
  myUid: string,
  onUpdate: (typingByPeerUid: Record<string, boolean>) => void,
): Unsubscribe {
  const q = query(collection(db, 'typingStates'), where('participantUids', 'array-contains', myUid));
  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const map: Record<string, boolean> = {};
      for (const d of snap.docs) {
        const data = d.data();
        if (data.targetUid === myUid && data.userUid && data.isTyping) {
          const updatedMs = new Date(tsToIso(data.updatedAt)).getTime();
          if (now - updatedMs < 15000) {
            map[String(data.userUid)] = true;
          }
        }
      }
      onUpdate(map);
    },
    () => {
      // Non-fatal
    },
  );
}

const inflightReadMessageIds = new Set<string>();

export async function markMessagesReadPermanent(messageDocIds: string[]): Promise<void> {
  if (messageDocIds.length === 0 || Date.now() < quotaExhaustedUntilMs) return;
  const freshIds = messageDocIds.filter((id) => !inflightReadMessageIds.has(id));
  if (freshIds.length === 0) return;
  freshIds.forEach((id) => inflightReadMessageIds.add(id));
  try {
    const batch = writeBatch(db);
    freshIds.forEach((docId) => {
      batch.update(doc(db, 'messages', docId), {read: true});
    });
    await batch.commit();
  } catch (err) {
    recordQuotaBackoff(err);
  } finally {
    // Release after brief cooldown so transient errors don't spin in a tight loop
    window.setTimeout(() => {
      freshIds.forEach((id) => inflightReadMessageIds.delete(id));
    }, 10000);
  }
}

export async function createNotificationPermanent(params: {
  recipientUid: string;
  actor: UserProfile;
  type: 'like' | 'comment' | 'friend_request' | 'friend_accepted' | 'follow' | 'message' | 'call';
  message: string;
}): Promise<void> {
  if (!params.actor.uid || params.recipientUid === params.actor.uid) return;
  const notifId = makeDocId('ntf');
  try {
    await setDoc(doc(db, 'notifications', notifId), {
      id: notifId,
      recipientUid: params.recipientUid,
      actorUid: params.actor.uid,
      actorName: clamp(params.actor.name, 60),
      actorAvatar: clamp(params.actor.avatar_url, 450000),
      type: params.type,
      message: clamp(params.message, 240),
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Notifications are best-effort side-effects
  }
}

export function subscribeNotificationsPermanent(
  currentUid: string,
  onUpdate: (notifications: NotificationItem[]) => void,
): Unsubscribe {
  const q = query(collection(db, 'notifications'), where('recipientUid', '==', currentUid));
  return onSnapshot(
    q,
    (snap) => {
      const list: NotificationItem[] = snap.docs
        .map((d) => {
          const data = d.data();
          const actorUid = typeof data.actorUid === 'string' ? data.actorUid : null;
          return {
            id: uidToNumericId(d.id),
            docId: d.id,
            user_id: uidToNumericId(currentUid),
            actor_id: actorUid ? uidToNumericId(actorUid) : null,
            actor_uid: actorUid,
            actor_name: typeof data.actorName === 'string' ? data.actorName : null,
            actor_avatar: typeof data.actorAvatar === 'string' ? data.actorAvatar : null,
            type: (data.type || 'welcome') as NotificationItem['type'],
            entity_id: null,
            message: String(data.message || ''),
            read: Boolean(data.read),
            created_at: tsToIso(data.createdAt),
          };
        })
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'notifications');
      } catch {
        // Logged
      }
    },
  );
}

export async function markNotificationReadPermanent(docId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', docId), {read: true});
  } catch {
    // Non-fatal
  }
}

export async function markAllNotificationsReadPermanent(docIds: string[]): Promise<void> {
  if (docIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    docIds.forEach((docId) => {
      batch.update(doc(db, 'notifications', docId), {read: true});
    });
    await batch.commit();
  } catch {
    // Non-fatal
  }
}

export const PROFILE_SUSPEND_REPORT_THRESHOLD = 10;

/**
 * Subscribe directly to the signed-in user's own `users/{uid}` doc in real time
 * so auto-suspension or Admin un-suspension takes effect instantly.
 */
export function subscribeOwnUserStatusPermanent(
  uid: string,
  onUpdate: (patch: {
    status: 'active' | 'suspended';
    is_suspended: boolean;
    report_count: number;
  }) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      const isSuspended = data.isSuspended === true || data.status === 'suspended';
      onUpdate({
        status: isSuspended ? 'suspended' : 'active',
        is_suspended: isSuspended,
        report_count: typeof data.reportCount === 'number' ? data.reportCount : 0,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, `users/${uid}`);
      } catch {
        // Logged
      }
    },
  );
}

export function makeProfileReportDocId(reportedUserId: string, reporterUserId: string): string {
  return `prof_${reportedUserId}_${reporterUserId}`;
}

export async function hasReportedProfilePermanent(
  reportedUserId: string,
  reporterUserId: string,
): Promise<boolean> {
  if (!reportedUserId || !reporterUserId || reportedUserId === reporterUserId) return false;
  const reportId = makeProfileReportDocId(reportedUserId, reporterUserId);
  try {
    const snap = await getDoc(doc(db, 'reports', reportId));
    return snap.exists();
  } catch {
    return false;
  }
}

/**
 * Submit a real Firestore profile report (`reports/{reportId}`) and atomically increment
 * the unique reporter list on `users/{reportedUserId}`. When 10 distinct users report
 * the same profile, `users/{reportedUserId}` is automatically updated to
 * `status = "suspended"` and `isSuspended = true`.
 */
export async function submitProfileReportPermanent(params: {
  reportedUserId: string;
  reporterUserId: string;
  reason: ProfileReportReason;
  details?: string;
}): Promise<{reportCount: number; suspended: boolean}> {
  const {reportedUserId, reporterUserId, reason} = params;
  if (!reportedUserId || !reporterUserId) {
    throw new Error('Missing account information.');
  }
  if (reportedUserId === reporterUserId) {
    throw new Error('You cannot report your own profile.');
  }

  const reportId = makeProfileReportDocId(reportedUserId, reporterUserId);
  const reportRef = doc(db, 'reports', reportId);
  const userRef = doc(db, 'users', reportedUserId);

  try {
    const [existingReport, targetSnap] = await Promise.all([
      getDoc(reportRef),
      getDoc(userRef),
    ]);

    if (existingReport.exists()) {
      throw new Error('You have already reported this profile.');
    }
    if (!targetSnap.exists()) {
      throw new Error('This profile could not be found.');
    }

    const targetData = targetSnap.data() || {};
    const existingReporters: string[] = Array.isArray(targetData.reportedByUids)
      ? targetData.reportedByUids.filter((u): u is string => typeof u === 'string' && u.length > 0)
      : [];

    if (existingReporters.includes(reporterUserId)) {
      throw new Error('You have already reported this profile.');
    }

    const nextReporters = [...existingReporters, reporterUserId];
    const nextCount = nextReporters.length;
    const shouldSuspend = nextCount >= PROFILE_SUSPEND_REPORT_THRESHOLD;

    const batch = writeBatch(db);
    batch.set(reportRef, {
      id: reportId,
      reportType: 'profile',
      reportedUserId,
      reporterUserId,
      reason,
      details: clamp(params.details, 500),
      status: 'pending',
      time: serverTimestamp(),
    });
    batch.update(userRef, {
      reportedByUids: nextReporters,
      reportCount: nextCount,
      isSuspended: shouldSuspend,
      status: shouldSuspend ? 'suspended' : 'active',
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return {reportCount: nextCount, suspended: shouldSuspend};
  } catch (error) {
    if (error instanceof Error && /already reported|own profile|could not be found/i.test(error.message)) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `reports/${reportId}`);
  }
}

/**
 * Subscribe in real time to the list of people the current user has blocked (`blocks` collection).
 */
export function subscribeMyBlocksPermanent(
  currentUid: string,
  onUpdate: (items: BlockedUserItem[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'blocks'), where('blockerUid', '==', currentUid));
  return onSnapshot(
    q,
    (snap) => {
      const list: BlockedUserItem[] = snap.docs
        .map((d) => {
          const data = d.data();
          const blockedUid = String(data.blockedUid || '');
          return {
            id: d.id,
            blockerUid: String(data.blockerUid || currentUid),
            blockedUid,
            blockedUserId: uidToNumericId(blockedUid),
            blockedName: String(data.blockedName || 'Verve Member'),
            blockedAvatar: typeof data.blockedAvatar === 'string' ? data.blockedAvatar : '',
            createdAt: tsToIso(data.createdAt),
          };
        })
        .filter((item) => Boolean(item.blockedUid))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onUpdate(list);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'blocks');
      } catch {
        // Logged
      }
    },
  );
}

/**
 * Subscribe in real time to UIDs of users who have blocked the current user,
 * so their profile and posts immediately appear unavailable.
 */
export function subscribeBlockedByOthersPermanent(
  currentUid: string,
  onUpdate: (blockerUids: Set<string>) => void,
): Unsubscribe {
  const q = query(collection(db, 'blocks'), where('blockedUid', '==', currentUid));
  return onSnapshot(
    q,
    (snap) => {
      const uids = new Set<string>();
      for (const d of snap.docs) {
        const blockerUid = d.data()?.blockerUid;
        if (typeof blockerUid === 'string' && blockerUid) {
          uids.add(blockerUid);
        }
      }
      onUpdate(uids);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'blocks');
      } catch {
        // Logged
      }
    },
  );
}

/**
 * Block a user in Cloud Firestore (`blocks/{blockerUid}_{blockedUid}`) and clean up
 * any existing friendship or follow relationship between the two accounts.
 */
export async function blockUserPermanent(
  currentUser: UserProfile,
  targetUser: UserProfile,
): Promise<void> {
  if (!currentUser.uid || !targetUser.uid) {
    throw new Error('Cannot block this account right now.');
  }
  if (currentUser.uid === targetUser.uid) {
    throw new Error('You cannot block yourself.');
  }

  const blockId = `${currentUser.uid}_${targetUser.uid}`;
  const blockRef = doc(db, 'blocks', blockId);

  try {
    await setDoc(blockRef, {
      id: blockId,
      blockerUid: currentUser.uid,
      blockedUid: targetUser.uid,
      blockedName: clamp(targetUser.name, 60) || 'Verve Member',
      blockedAvatar: clamp(targetUser.avatar_url, 450000),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `blocks/${blockId}`);
  }

  // Best-effort cleanup of existing friendship or follow
  try {
    const pairId = canonicalPairId(currentUser.uid, targetUser.uid);
    const friendSnap = await getDoc(doc(db, 'friendships', pairId));
    if (friendSnap.exists()) {
      await deleteDoc(doc(db, 'friendships', pairId));
    }
  } catch {
    // Non-fatal
  }

  try {
    const followId = `${currentUser.uid}_${targetUser.uid}`;
    const followSnap = await getDoc(doc(db, 'follows', followId));
    if (followSnap.exists()) {
      await deleteDoc(doc(db, 'follows', followId));
    }
  } catch {
    // Non-fatal
  }
}

export async function unblockUserPermanent(
  currentUid: string,
  blockedUid: string,
): Promise<void> {
  if (!currentUid || !blockedUid) return;
  const blockId = `${currentUid}_${blockedUid}`;
  try {
    await deleteDoc(doc(db, 'blocks', blockId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `blocks/${blockId}`);
  }
}

// =============================================================================
// REAL FIRESTORE SETTINGS, LOGIN ACTIVITY, SUPPORT REPORTS & ACCOUNT DELETION
// =============================================================================

export const DEFAULT_USER_SETTINGS: FirestoreUserSettings = {
  profilePrivacy: 'public',
  postPrivacy: 'public',
  messagePrivacy: 'everyone',
  callPrivacy: 'everyone',
  showOnlineStatus: true,
  notifyLike: true,
  notifyComment: true,
  notifyFollow: true,
  notifyMessage: true,
  notifyCall: true,
  theme: 'light',
  language: 'en',
};

function parseSettingsDoc(data: Record<string, unknown> | undefined): FirestoreUserSettings {
  if (!data) {
    let savedTheme: 'light' | 'dark' = 'light';
    let savedLang: AppLanguage = 'en';
    try {
      if (localStorage.getItem('verve_theme') === 'dark') savedTheme = 'dark';
      if (localStorage.getItem('verve_language') === 'bn') savedLang = 'bn';
    } catch {
      // Ignore
    }
    return {...DEFAULT_USER_SETTINGS, theme: savedTheme, language: savedLang};
  }
  return {
    profilePrivacy:
      data.profilePrivacy === 'friends' || data.profilePrivacy === 'private'
        ? data.profilePrivacy
        : 'public',
    postPrivacy:
      data.postPrivacy === 'friends' || data.postPrivacy === 'only_me'
        ? data.postPrivacy
        : 'public',
    messagePrivacy:
      data.messagePrivacy === 'friends' || data.messagePrivacy === 'nobody'
        ? data.messagePrivacy
        : 'everyone',
    callPrivacy:
      data.callPrivacy === 'friends' || data.callPrivacy === 'nobody'
        ? data.callPrivacy
        : 'everyone',
    showOnlineStatus: typeof data.showOnlineStatus === 'boolean' ? data.showOnlineStatus : true,
    notifyLike: typeof data.notifyLike === 'boolean' ? data.notifyLike : true,
    notifyComment: typeof data.notifyComment === 'boolean' ? data.notifyComment : true,
    notifyFollow: typeof data.notifyFollow === 'boolean' ? data.notifyFollow : true,
    notifyMessage: typeof data.notifyMessage === 'boolean' ? data.notifyMessage : true,
    notifyCall: typeof data.notifyCall === 'boolean' ? data.notifyCall : true,
    theme: data.theme === 'dark' ? 'dark' : 'light',
    language: data.language === 'bn' ? 'bn' : 'en',
    updatedAt: data.updatedAt ? tsToIso(data.updatedAt) : undefined,
  };
}

export function subscribeUserSettingsPermanent(
  uid: string,
  onUpdate: (settings: FirestoreUserSettings, existsInDb: boolean) => void,
): Unsubscribe {
  const ref = doc(db, 'users', uid, 'private', 'settings');
  return onSnapshot(
    ref,
    (snap) => {
      const parsed = parseSettingsDoc(snap.exists() ? (snap.data() as Record<string, unknown>) : undefined);
      onUpdate(parsed, snap.exists());
    },
    () => {
      onUpdate(parseSettingsDoc(undefined), false);
    },
  );
}

/**
 * Persist user settings to `users/{uid}/private/settings` AND mirror public privacy flags
 * (`profilePrivacy`, `postPrivacy`, `messagePrivacy`, `callPrivacy`) onto `users/{uid}`
 * so other users' clients enforce your privacy controls in real time.
 */
export async function saveUserSettingsPermanent(
  uid: string,
  nextSettings: FirestoreUserSettings,
): Promise<FirestoreUserSettings> {
  const settingsRef = doc(db, 'users', uid, 'private', 'settings');
  const publicRef = doc(db, 'users', uid);

  const normalized: FirestoreUserSettings = {
    profilePrivacy:
      nextSettings.profilePrivacy === 'friends' || nextSettings.profilePrivacy === 'private'
        ? nextSettings.profilePrivacy
        : 'public',
    postPrivacy:
      nextSettings.postPrivacy === 'friends' || nextSettings.postPrivacy === 'only_me'
        ? nextSettings.postPrivacy
        : 'public',
    messagePrivacy:
      nextSettings.messagePrivacy === 'friends' || nextSettings.messagePrivacy === 'nobody'
        ? nextSettings.messagePrivacy
        : 'everyone',
    callPrivacy:
      nextSettings.callPrivacy === 'friends' || nextSettings.callPrivacy === 'nobody'
        ? nextSettings.callPrivacy
        : 'everyone',
    showOnlineStatus: Boolean(nextSettings.showOnlineStatus),
    notifyLike: Boolean(nextSettings.notifyLike),
    notifyComment: Boolean(nextSettings.notifyComment),
    notifyFollow: Boolean(nextSettings.notifyFollow),
    notifyMessage: Boolean(nextSettings.notifyMessage),
    notifyCall: Boolean(nextSettings.notifyCall),
    theme: nextSettings.theme === 'dark' ? 'dark' : 'light',
    language: nextSettings.language === 'bn' ? 'bn' : 'en',
  };

  try {
    const [settingsSnap, pubSnap] = await Promise.all([getDoc(settingsRef), getDoc(publicRef)]);
    const batch = writeBatch(db);

    if (!settingsSnap.exists()) {
      batch.set(settingsRef, {
        uid,
        ...normalized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(settingsRef, {
        ...normalized,
        updatedAt: serverTimestamp(),
      });
    }

    if (pubSnap.exists()) {
      batch.update(publicRef, {
        profilePrivacy: normalized.profilePrivacy,
        postPrivacy: normalized.postPrivacy,
        messagePrivacy: normalized.messagePrivacy,
        callPrivacy: normalized.callPrivacy,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/private/settings`);
  }

  try {
    localStorage.setItem('verve_theme', normalized.theme);
    localStorage.setItem('verve_language', normalized.language);
  } catch {
    // Ignore storage errors
  }

  return {...normalized, updatedAt: new Date().toISOString()};
}

function detectClientDevice(): {deviceName: string; browser: string; os: string} {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  let os = 'Desktop';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone/i.test(ua)) os = 'iPhone (iOS)';
  else if (/iPad/i.test(ua)) os = 'iPadOS';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Web Browser';
  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/OPR\//i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua)) browser = 'Google Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Mozilla Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  return {
    deviceName: `${browser} on ${os}`.slice(0, 120),
    browser: browser.slice(0, 64),
    os: os.slice(0, 64),
  };
}

export function getCurrentDeviceSessionId(): string {
  const key = 'verve_device_session_id';
  try {
    const existing = localStorage.getItem(key);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const created = makeDocId('sess').slice(0, 48);
    localStorage.setItem(key, created);
    return created;
  } catch {
    return 'sess_browser_default';
  }
}

export async function recordLoginActivityPermanent(fbUser: FirebaseUser): Promise<string> {
  const sessionId = getCurrentDeviceSessionId();
  const uid = fbUser.uid;
  if (!uid) return sessionId;

  const authMethod: 'google' | 'email_otp' | 'phone_otp' | 'password' = fbUser.phoneNumber
    ? 'phone_otp'
    : fbUser.providerData?.some((p) => p.providerId === 'google.com')
      ? 'google'
      : 'email_otp';

  const {deviceName, browser, os} = detectClientDevice();
  const ref = doc(db, 'users', uid, 'loginActivity', sessionId);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: sessionId,
        uid,
        deviceName,
        browser,
        os,
        authMethod,
        status: 'active',
        createdAt: serverTimestamp(),
        lastActiveAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        deviceName,
        browser,
        os,
        status: 'active',
        lastActiveAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal background audit write
  }
  return sessionId;
}

export function subscribeLoginActivityPermanent(
  uid: string,
  onUpdate: (sessions: LoginActivityItem[]) => void,
): Unsubscribe {
  const q = query(collection(db, 'users', uid, 'loginActivity'), where('uid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list: LoginActivityItem[] = snap.docs
        .map((d) => {
          const data = d.data();
          const method = data.authMethod;
          const authMethod: LoginActivityItem['authMethod'] =
            method === 'google' || method === 'phone_otp' || method === 'password'
              ? method
              : 'email_otp';
          return {
            id: d.id,
            uid: String(data.uid || uid),
            deviceName: String(data.deviceName || 'Web Browser'),
            browser: String(data.browser || 'Browser'),
            os: String(data.os || 'Desktop'),
            authMethod,
            status: (data.status === 'logged_out'
              ? 'logged_out'
              : 'active') as LoginActivityItem['status'],
            createdAt: tsToIso(data.createdAt),
            lastActiveAt: tsToIso(data.lastActiveAt),
          };
        })
        .sort((a, b) => new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime());
      onUpdate(list);
    },
    () => {
      onUpdate([]);
    },
  );
}

export async function logoutLoginSessionPermanent(uid: string, sessionId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'loginActivity', sessionId), {
      status: 'logged_out',
      lastActiveAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/loginActivity/${sessionId}`);
  }
}

export async function deleteLoginSessionPermanent(uid: string, sessionId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'loginActivity', sessionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/loginActivity/${sessionId}`);
  }
}

export async function logoutAllOtherSessionsPermanent(
  uid: string,
  currentSessionId: string,
): Promise<number> {
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'loginActivity'), where('uid', '==', uid)),
    );
    const others = snap.docs.filter((d) => d.id !== currentSessionId && d.data()?.status === 'active');
    if (others.length === 0) return 0;
    const batch = writeBatch(db);
    others.forEach((d) => {
      batch.update(d.ref, {
        status: 'logged_out',
        lastActiveAt: serverTimestamp(),
      });
    });
    await batch.commit();
    return others.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/loginActivity`);
  }
}

export async function submitSupportReportPermanent(
  user: UserProfile,
  payload: {
    category: SupportReportCategory;
    subject: string;
    description: string;
  },
): Promise<SupportReportItem> {
  if (!user.uid) throw new Error('You must be signed in to submit a report.');
  const cleanSubject = clamp(payload.subject, 120);
  const cleanDesc = clamp(payload.description, 1500);
  if (cleanSubject.length < 2) {
    throw new Error('Please enter a short subject (at least 2 characters).');
  }
  if (cleanDesc.length < 5) {
    throw new Error('Please describe the problem (at least 5 characters).');
  }

  const reportId = makeDocId('sup');
  const reporterName = clamp(user.name, 60) || 'Verve Member';
  const reporterEmail = clamp(user.email || user.phone || '', 120);
  try {
    await setDoc(doc(db, 'supportReports', reportId), {
      id: reportId,
      reporterUid: user.uid,
      reporterName,
      reporterEmail,
      category: payload.category,
      subject: cleanSubject,
      description: cleanDesc,
      status: 'open',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `supportReports/${reportId}`);
  }

  return {
    id: reportId,
    reporterUid: user.uid,
    reporterName,
    reporterEmail,
    category: payload.category,
    subject: cleanSubject,
    description: cleanDesc,
    status: 'open',
    createdAt: new Date().toISOString(),
  };
}

export function subscribeMySupportReportsPermanent(
  uid: string,
  onUpdate: (reports: SupportReportItem[]) => void,
): Unsubscribe {
  const q = query(collection(db, 'supportReports'), where('reporterUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list: SupportReportItem[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            reporterUid: String(data.reporterUid || uid),
            reporterName: String(data.reporterName || 'Member'),
            reporterEmail: String(data.reporterEmail || ''),
            category: (data.category || 'other') as SupportReportCategory,
            subject: String(data.subject || ''),
            description: String(data.description || ''),
            status: (data.status === 'resolved' || data.status === 'reviewed'
              ? data.status
              : 'open') as SupportReportItem['status'],
            createdAt: tsToIso(data.createdAt),
          };
        })
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onUpdate(list);
    },
    () => {
      onUpdate([]);
    },
  );
}

/**
 * Permanently delete the signed-in user's account from SQLite backend, Cloud Firestore
 * (posts, stories, saved, hidden, blocks, supportReports, loginActivity, private info/settings,
 * presence, and public profile), and Firebase Auth.
 */
export async function deleteUserAccountDataPermanent(fbUser: FirebaseUser): Promise<void> {
  const uid = fbUser.uid;
  if (!uid) throw new Error('Not signed in.');

  // 1. Delete from SQLite auth backend (verified by Firebase ID Token)
  try {
    const idToken = await fbUser.getIdToken(true);
    await fetch('/api/auth/account/delete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({}),
    });
  } catch {
    // Continue wiping Firestore even if SQLite user did not exist
  }

  // 2. Delete user-owned Firestore documents while still authenticated
  const safeDeleteQuery = async (qRef: ReturnType<typeof query>) => {
    try {
      const snap = await getDocs(qRef);
      if (snap.empty) return;
      // Commit in chunks of 400 (well under Firestore 500 writeBatch limit)
      for (let i = 0; i < snap.docs.length; i += 400) {
        const chunk = snap.docs.slice(i, i + 400);
        const batch = writeBatch(db);
        chunk.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    } catch {
      // Best-effort per collection so one missing collection never blocks full deletion
    }
  };

  await Promise.all([
    safeDeleteQuery(query(collection(db, 'posts'), where('authorUid', '==', uid))),
    safeDeleteQuery(query(collection(db, 'stories'), where('userId', '==', uid))),
    safeDeleteQuery(query(collection(db, 'saved'), where('userUid', '==', uid))),
    safeDeleteQuery(query(collection(db, 'hiddenPosts'), where('userUid', '==', uid))),
    safeDeleteQuery(query(collection(db, 'blocks'), where('blockerUid', '==', uid))),
    safeDeleteQuery(query(collection(db, 'supportReports'), where('reporterUid', '==', uid))),
    safeDeleteQuery(query(collection(db, 'users', uid, 'loginActivity'), where('uid', '==', uid))),
  ]);

  await Promise.all([
    deleteDoc(doc(db, 'users', uid, 'private', 'settings')).catch(() => {}),
    deleteDoc(doc(db, 'users', uid, 'private', 'info')).catch(() => {}),
    deleteDoc(doc(db, 'presence', uid)).catch(() => {}),
  ]);

  // Delete public user profile doc last (after subcollections)
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }

  // 3. Delete Firebase Auth account
  await deleteFirebaseAuthUser(fbUser);
}


