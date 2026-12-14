import {useEffect, useMemo, useRef, useState} from 'react';
import type {ChangeEvent, FormEvent, MouseEvent} from 'react';
import {
  AlertCircle,
  Briefcase,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Flag,
  Loader2,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  ShieldOff,
  Upload,
  UserCheck,
  UserMinus,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import {PRESET_AVATARS, PRESET_COVERS} from '../lib/assets';
import {auth, formatFirestoreErrorMessage, getNameChangeLockStatus} from '../lib/firebase';
import {
  compressImageForFirestore,
  deletePostPermanent,
  removeFriendshipPermanent,
  respondFriendRequestPermanent,
  saveUserProfilePermanent,
  sendFriendRequestPermanent,
  toggleFollowPermanent,
  toggleReactionPermanent,
} from '../lib/firestoreStore';
import {
  fetchProfileLockStateApi,
  reportProfileScreenshotAttemptApi,
} from '../lib/securityCenterApi';
import type {
  CallType,
  CommentItem,
  NetworkData,
  PostItem,
  PostPrivacyLevel,
  ProfileLockState,
  ReactionType,
  SocialPageDoc,
  UserProfile,
} from '../types';
import {Avatar, CoverImage} from './MediaImage';
import {PostCard} from './PostCard';
import {PostComposer} from './PostComposer';
import {ProfileActionSheet} from './ProfileActionSheet';
import {useVerifiedUsers, VerifiedBadge} from './VerifiedBadge';

interface ProfileViewProps {
  profileId: number;
  currentUser: UserProfile;
  allUsers: UserProfile[];
  allPosts: PostItem[];
  pages?: SocialPageDoc[];
  network: NetworkData;
  onUserUpdated: (user: UserProfile) => void;
  onOpenProfile: (userId: number) => void;
  onOpenPage?: (pageId: string) => void;
  onOpenPagesHub?: () => void;
  onOpenChat: (user: UserProfile) => void;
  onStartCall?: (peer: UserProfile, type: CallType) => void;
  onOpenAccountsCentre?: () => void;
  onNetworkChanged: () => void;
  onPostMutated: () => void;
  onPostCreated?: (post: PostItem) => void;
  onToggleLikePost?: (postId: number, reaction?: ReactionType) => void;
  onToggleSavePost?: (postId: number) => void;
  onHidePost?: (post: PostItem) => Promise<void> | void;
  onToggleFollowAuthor?: (authorUid: string) => Promise<void> | void;
  onCommentAddedPost?: (postId: number, comment: CommentItem) => void;
  onCommentDeletedPost?: (postId: number, commentId: number) => void;
  onDeletePostItem?: (postId: number) => Promise<void> | void;
  myBlockedUids?: Set<string>;
  blockedByOthersUids?: Set<string>;
  defaultPostPrivacy?: PostPrivacyLevel;
  onOpenBlockedSettings?: () => void;
  onGoHome?: () => void;
}

export function ProfileView({
  profileId,
  currentUser,
  allUsers,
  allPosts,
  pages = [],
  network,
  onUserUpdated,
  onOpenProfile,
  onOpenPage,
  onOpenPagesHub,
  onOpenChat,
  onStartCall,
  onOpenAccountsCentre,
  onNetworkChanged,
  onPostMutated,
  onPostCreated,
  onToggleLikePost,
  onToggleSavePost,
  onHidePost,
  onToggleFollowAuthor,
  onCommentAddedPost,
  onCommentDeletedPost,
  onDeletePostItem,
  myBlockedUids,
  blockedByOthersUids,
  defaultPostPrivacy = 'public',
  onOpenBlockedSettings,
  onGoHome,
}: ProfileViewProps) {
  // Edit profile state
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editWork, setEditWork] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editAvatarUrl, setEditAvatarUrl] = useState('');
  const [editCoverUrl, setEditCoverUrl] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingNameOnly, setSavingNameOnly] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveConfirmation, setSaveConfirmation] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const avatarFileRef = useRef<HTMLInputElement>(null);
  const coverFileRef = useRef<HTMLInputElement>(null);

  const [profileTab, setProfileTab] = useState<'posts' | 'pages'>('posts');
  const [actionSheetOpen, setActionSheetOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [profileLock, setProfileLock] = useState<ProfileLockState>({
    blockProfileScreenshot: false,
    blockPhotoDownload: false,
  });
  const [screenshotShieldActive, setScreenshotShieldActive] = useState(false);
  const toastTimerRef = useRef<number | null>(null);
  const screenshotShieldTimerRef = useRef<number | null>(null);
  const isOwnProfile = profileId === currentUser.id;
  const {getBadge} = useVerifiedUsers();

  function showToast(msg: string) {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2800);
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (screenshotShieldTimerRef.current) window.clearTimeout(screenshotShieldTimerRef.current);
    };
  }, []);

  const profilePosts = useMemo(
    () => allPosts.filter((p) => p.user_id === profileId),
    [allPosts, profileId],
  );

  const profile: UserProfile | null = useMemo(() => {
    const base = isOwnProfile
      ? currentUser
      : allUsers.find((u) => u.id === profileId) || null;
    if (!base) return null;

    let friendshipStatus: UserProfile['friendship_status'] = 'none';
    if (!isOwnProfile) {
      if (network.friends.some((f) => f.id === base.id)) {
        friendshipStatus = 'friends';
      } else if (network.incomingRequests.some((r) => r.id === base.id)) {
        friendshipStatus = 'incoming_pending';
      } else if (network.outgoingRequests.some((r) => r.id === base.id)) {
        friendshipStatus = 'outgoing_pending';
      }
    }

    return {
      ...base,
      friends_count: isOwnProfile ? network.friends.length : (base.friends_count ?? 0),
      followers_count: isOwnProfile ? network.followingIds.length : (base.followers_count ?? 0),
      posts_count: profilePosts.length,
      friendship_status: friendshipStatus,
      is_following: network.followingIds.includes(base.id),
    };
  }, [isOwnProfile, currentUser, allUsers, profileId, network, profilePosts.length]);

  const profilePages = useMemo(() => {
    if (!profile?.uid) return [];
    return pages.filter(
      (p) => p.ownerId === profile.uid || p.adminIds.includes(profile.uid!),
    );
  }, [pages, profile?.uid]);

  const nameLock = useMemo(
    () => getNameChangeLockStatus(profile?.last_name_change_at),
    [profile?.last_name_change_at],
  );

  useEffect(() => {
    setIsEditing(false);
    setActionSheetOpen(false);
    setProfileTab('posts');
    setSaveConfirmation(null);
    setSaveError(null);
    setActionError(null);
  }, [profileId]);

  function openEditor(overrides?: {avatarUrl?: string; coverUrl?: string}) {
    if (!profile) return;
    setEditName(profile.name);
    setEditBio(profile.bio);
    setEditWork(profile.work);
    setEditLocation(profile.location);
    setEditAvatarUrl(overrides?.avatarUrl ?? profile.avatar_url);
    setEditCoverUrl(overrides?.coverUrl ?? profile.cover_url);
    setSaveError(null);
    setIsEditing(true);
  }

  async function handleAvatarUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSaveError(null);
    setUploadingAvatar(true);
    try {
      // Compress for permanent storage inside Cloud Firestore
      const dataUrl = await compressImageForFirestore(file, 'avatar');
      if (!isEditing) {
        openEditor({avatarUrl: dataUrl});
      } else {
        setEditAvatarUrl(dataUrl);
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to prepare avatar photo.');
    } finally {
      setUploadingAvatar(false);
      if (avatarFileRef.current) avatarFileRef.current.value = '';
    }
  }

  async function handleCoverUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSaveError(null);
    setUploadingCover(true);
    try {
      // Compress for permanent storage inside Cloud Firestore
      const dataUrl = await compressImageForFirestore(file, 'cover');
      if (!isEditing) {
        openEditor({coverUrl: dataUrl});
      } else {
        setEditCoverUrl(dataUrl);
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to prepare cover photo.');
    } finally {
      setUploadingCover(false);
      if (coverFileRef.current) coverFileRef.current.value = '';
    }
  }

  async function handleChangeNameOnly() {
    setSaveError(null);
    setSaveConfirmation(null);
    const fbUser = auth.currentUser;
    if (!fbUser) {
      setSaveError('You are not signed in to Firebase. Please sign in again.');
      return;
    }
    if (nameLock.isLocked) {
      setSaveError(
        `Tumi 60 din er age nam change korte parba na. Abar nam change korte parba: ${nameLock.unlockDateLabel} (Baki ache: ${nameLock.remainingDays} din)`,
      );
      return;
    }
    const nextName = editName.trim();
    if (nextName.length < 2) {
      setSaveError('Display name must be at least 2 characters.');
      return;
    }
    if (nextName === currentUser.name.trim()) {
      setSaveError('Enter a new name to change your current name.');
      return;
    }

    setSavingNameOnly(true);
    try {
      const saved = await saveUserProfilePermanent(fbUser, {
        name: nextName,
        bio: currentUser.bio || '',
        work: currentUser.work || '',
        location: currentUser.location || '',
        avatar_url: currentUser.avatar_url || '',
        cover_url: currentUser.cover_url || '',
        email: currentUser.email,
        phone: currentUser.phone,
        date_of_birth: currentUser.date_of_birth,
      });
      onUserUpdated(saved);
      const nextLock = getNameChangeLockStatus(saved.last_name_change_at);
      setSaveConfirmation(
        nextLock.isLocked
          ? `Name changed successfully! Next name change available on: ${nextLock.unlockDateLabel}`
          : 'Name changed successfully!',
      );
      onPostMutated();
    } catch (err) {
      setSaveError(formatFirestoreErrorMessage(err));
    } finally {
      setSavingNameOnly(false);
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setSaveError(null);
    setSaveConfirmation(null);
    const fbUser = auth.currentUser;
    if (!fbUser) {
      setSaveError('You are not signed in to Firebase. Please sign in again.');
      return;
    }

    setSavingProfile(true);
    try {
      // Keep current name locked if within 60-day lock window so bio/photo/cover still save cleanly
      const targetName = nameLock.isLocked ? currentUser.name : editName.trim();
      // Write to Cloud Firestore FIRST — NEVER fake saved if Firestore fails!
      const saved = await saveUserProfilePermanent(fbUser, {
        name: targetName,
        bio: editBio.trim(),
        work: editWork.trim(),
        location: editLocation.trim(),
        avatar_url: editAvatarUrl.trim(),
        cover_url: editCoverUrl.trim(),
        email: currentUser.email,
        phone: currentUser.phone,
        date_of_birth: currentUser.date_of_birth,
      });

      onUserUpdated(saved);
      setIsEditing(false);
      setSaveConfirmation(
        'Profile saved permanently to Cloud Firestore — your photo, cover, and bio will stay even after closing and reopening the app.',
      );
      onPostMutated();
    } catch (err) {
      setSaveError(formatFirestoreErrorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleFriendAction(action: 'request' | 'accept' | 'decline' | 'remove') {
    if (!profile || actionBusy || !currentUser.uid || !profile.uid) return;
    setActionBusy(true);
    setActionError(null);
    try {
      if (action === 'request') {
        await sendFriendRequestPermanent(currentUser, profile);
      } else if (action === 'accept' || action === 'decline') {
        await respondFriendRequestPermanent(currentUser, profile, action);
      } else {
        await removeFriendshipPermanent(currentUser.uid, profile.uid);
      }
      onNetworkChanged();
    } catch (err) {
      setActionError(formatFirestoreErrorMessage(err));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleFollowToggle() {
    if (!profile || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await toggleFollowPermanent(currentUser, profile);
      onNetworkChanged();
    } catch (err) {
      setActionError(formatFirestoreErrorMessage(err));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleToggleLike(postId: number, reaction?: ReactionType) {
    if (onToggleLikePost) {
      onToggleLikePost(postId, reaction);
      return;
    }
    const target = profilePosts.find((p) => p.id === postId);
    if (!target?.docId) return;
    try {
      await toggleReactionPermanent(target.docId, currentUser, target.author_uid, reaction || 'like');
      onPostMutated();
    } catch (err) {
      setActionError(formatFirestoreErrorMessage(err));
    }
  }

  function handleCommentAdded(postId: number, comment: CommentItem) {
    if (onCommentAddedPost) {
      onCommentAddedPost(postId, comment);
      return;
    }
    onPostMutated();
  }

  function handleCommentDeleted(postId: number, commentId: number) {
    if (onCommentDeletedPost) {
      onCommentDeletedPost(postId, commentId);
      return;
    }
    onPostMutated();
  }

  async function handleDeletePost(postId: number) {
    if (onDeletePostItem) {
      await onDeletePostItem(postId);
      return;
    }
    const target = profilePosts.find((p) => p.id === postId);
    if (!target?.docId) return;
    try {
      await deletePostPermanent(target.docId, {
        imageUrl: target.image_url,
        videoUrl: target.video_url,
      });
      onPostMutated();
    } catch (err) {
      setActionError(formatFirestoreErrorMessage(err));
    }
  }

  const profileUidForLock = profile?.uid || '';

  useEffect(() => {
    let active = true;
    if (!profileUidForLock) {
      setProfileLock({blockProfileScreenshot: false, blockPhotoDownload: false});
      return;
    }
    fetchProfileLockStateApi(profileUidForLock)
      .then((state) => {
        if (active) setProfileLock(state);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [profileUidForLock]);

  useEffect(() => {
    if (!profileLock.blockProfileScreenshot || !profileUidForLock) return;

    const triggerShield = (source: string) => {
      setScreenshotShieldActive(true);
      if (screenshotShieldTimerRef.current) {
        window.clearTimeout(screenshotShieldTimerRef.current);
      }
      screenshotShieldTimerRef.current = window.setTimeout(() => {
        setScreenshotShieldActive(false);
      }, 4500);
      if (!isOwnProfile) {
        void reportProfileScreenshotAttemptApi(profileUidForLock, source);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const isPrintScreen = e.key === 'PrintScreen';
      const isSnip =
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        (key === 's' || key === '3' || key === '4' || key === '5');
      const isPrint = (e.ctrlKey || e.metaKey) && key === 'p';
      if (isPrintScreen || isSnip || isPrint) {
        e.preventDefault();
        triggerShield(
          isPrintScreen
            ? 'PrintScreen'
            : isPrint
              ? 'Print Shortcut'
              : 'Screen Capture Shortcut',
        );
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [profileLock.blockProfileScreenshot, profileUidForLock, isOwnProfile]);

  if (!profile) {
    return (
      <div className="bg-white dark:bg-[#1C1E21] border border-[#E4E6EB] dark:border-[#2E3035] rounded-2xl p-8 text-center">
        <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">
          Profile not found yet in Cloud Firestore.
        </p>
      </div>
    );
  }

  const isProfileSuspended =
    !isOwnProfile && (profile.is_suspended === true || profile.status === 'suspended');
  const isBlockedByMe = Boolean(!isOwnProfile && profile.uid && myBlockedUids?.has(profile.uid));
  const isBlockedByThem = Boolean(
    !isOwnProfile && profile.uid && blockedByOthersUids?.has(profile.uid),
  );

  if (isProfileSuspended || isBlockedByMe || isBlockedByThem) {
    return (
      <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-8 sm:p-10 text-center space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <span className="w-14 h-14 mx-auto rounded-full bg-[#F1F5F9] dark:bg-[#232732] text-[#64748B] dark:text-[#94A3B8] flex items-center justify-center">
          <ShieldOff className="w-7 h-7" />
        </span>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h1 className="text-xl font-display font-bold text-[#0F172A] dark:text-white">
            This profile is unavailable
          </h1>
          <p className="text-sm text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
            {isProfileSuspended
              ? 'This account has been suspended and its profile content is currently unavailable.'
              : isBlockedByMe
                ? 'You have blocked this person. Their profile and posts are hidden from your account.'
                : 'This content isn’t available right now.'}
          </p>
        </div>
        <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
          {onGoHome && (
            <button
              type="button"
              onClick={onGoHome}
              className="px-4 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold cursor-pointer"
            >
              Back to Home
            </button>
          )}
          {isBlockedByMe && onOpenBlockedSettings && (
            <button
              type="button"
              onClick={onOpenBlockedSettings}
              className="px-4 h-10 rounded-xl bg-[#F1F5F9] dark:bg-[#232732] hover:bg-[#E2E8F0] dark:hover:bg-[#2E3442] text-[#0F172A] dark:text-white text-sm font-semibold cursor-pointer"
            >
              Manage Blocked People
            </button>
          )}
        </div>
      </div>
    );
  }

  const displayedCover = isEditing ? editCoverUrl : profile.cover_url;
  const displayedAvatar = isEditing ? editAvatarUrl : profile.avatar_url;

  // Enforce real Profile Privacy, Message Privacy & Call Privacy saved in Firestore
  const isFriend = profile.friendship_status === 'friends';
  const isProfileLockedByPrivacy =
    !isOwnProfile &&
    (profile.profile_privacy === 'private' ||
      (profile.profile_privacy === 'friends' && !isFriend));
  const canMessageThisUser =
    isOwnProfile ||
    profile.message_privacy === 'everyone' ||
    !profile.message_privacy ||
    (profile.message_privacy === 'friends' && isFriend);
  const canCallThisUser =
    isOwnProfile ||
    profile.call_privacy === 'everyone' ||
    !profile.call_privacy ||
    (profile.call_privacy === 'friends' && isFriend);

  const photoDownloadBlocked = profileLock.blockPhotoDownload && !isOwnProfile;

  function handleProtectedPhotoContextMenu(e: MouseEvent) {
    if (!photoDownloadBlocked) return;
    e.preventDefault();
    showToast('Profile photo download is blocked by Privacy Lock.');
  }

  return (
    <div
      className={`space-y-5 relative ${
        profileLock.blockProfileScreenshot ? 'print:hidden select-none' : ''
      }`}
    >
      {/* Active Screenshot Protection Shield Overlay */}
      {screenshotShieldActive && (
        <div
          role="alert"
          className="fixed inset-0 z-[90] bg-[#0B1220]/95 backdrop-blur-xl flex items-center justify-center p-6"
        >
          <div className="max-w-sm w-full bg-[#16191F] border border-[#7F1D1D] rounded-2xl p-6 text-center space-y-3 shadow-2xl">
            <span className="w-14 h-14 mx-auto rounded-2xl bg-[#3B181A] text-[#F87171] flex items-center justify-center">
              <ShieldOff className="w-7 h-7" />
            </span>
            <h2 className="text-lg font-display font-bold text-white">
              Screenshot Blocked
            </h2>
            <p className="text-xs text-[#CBD5E1] leading-relaxed">
              This profile is protected by Privacy Lock. Screen capture and printing are blocked, and this attempt has been logged.
            </p>
            <button
              type="button"
              onClick={() => setScreenshotShieldActive(false)}
              className="px-4 h-9 rounded-xl bg-[#252A34] hover:bg-[#334155] text-white text-xs font-semibold cursor-pointer"
            >
              Return to Profile
            </button>
          </div>
        </div>
      )}
      {/* Persistent Save Confirmation Banner */}
      {saveConfirmation && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 p-4 rounded-2xl bg-[#ECFDF5] dark:bg-[#0F2E22] border border-[#A7F3D0] dark:border-[#166534] text-[#065F46] dark:text-[#A7F3D0]"
        >
          <div className="flex items-start gap-2.5 text-sm font-medium">
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-[#16A34A] dark:text-[#4ADE80]" />
            <span>{saveConfirmation}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveConfirmation(null)}
            aria-label="Dismiss confirmation"
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-4 rounded-2xl bg-[#FEF2F2] dark:bg-[#3B181A] border border-[#FECACA] dark:border-[#7F1D1D] text-[#B91C1C] dark:text-[#FCA5A5] text-sm"
        >
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Hidden file inputs */}
      <input
        ref={avatarFileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={handleAvatarUpload}
        className="hidden"
      />
      <input
        ref={coverFileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={handleCoverUpload}
        className="hidden"
      />

      {/* Profile Header Card */}
      <section className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {/* Cover Banner */}
        <div
          onContextMenu={handleProtectedPhotoContextMenu}
          onDragStart={(e) => photoDownloadBlocked && e.preventDefault()}
          className={`relative h-48 sm:h-64 bg-[#1E293B] overflow-hidden ${
            photoDownloadBlocked ? 'select-none' : ''
          }`}
        >
          <CoverImage src={displayedCover} alt={`${profile.name}'s cover photo`} />
          {photoDownloadBlocked && (
            <div
              aria-hidden="true"
              className="absolute inset-0 z-10 bg-transparent"
              onContextMenu={handleProtectedPhotoContextMenu}
            />
          )}
          <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/55 to-transparent pointer-events-none" />

          {(profileLock.blockPhotoDownload || profileLock.blockProfileScreenshot) && (
            <div className="absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#052E16]/85 border border-[#16A34A]/50 text-[#86EFAC] text-[11px] font-semibold backdrop-blur-xs">
              <ShieldCheck className="w-3.5 h-3.5 text-[#4ADE80]" />
              <span>
                {profileLock.blockProfileScreenshot && profileLock.blockPhotoDownload
                  ? 'Privacy Lock: Screenshot & Photo Guard'
                  : profileLock.blockProfileScreenshot
                    ? 'Screenshot Guard Active'
                    : 'Photo Download Guard Active'}
              </span>
            </div>
          )}

          {isOwnProfile && (
            <button
              type="button"
              onClick={() => (isEditing ? coverFileRef.current?.click() : openEditor())}
              disabled={uploadingCover}
              className="absolute bottom-3.5 right-3.5 z-20 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-black/70 hover:bg-black/85 text-white text-xs sm:text-sm font-medium backdrop-blur-xs transition-colors cursor-pointer"
            >
              {uploadingCover ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Camera className="w-4 h-4" />
              )}
              <span>{uploadingCover ? 'Preparing...' : 'Edit Cover Photo'}</span>
            </button>
          )}
        </div>

        {/* Avatar + Identity + Actions */}
        <div className="px-5 sm:px-7 pb-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-12 sm:-mt-14 relative z-10">
            <div className="flex flex-col sm:flex-row sm:items-end gap-4">
              <div
                onContextMenu={handleProtectedPhotoContextMenu}
                onDragStart={(e) => photoDownloadBlocked && e.preventDefault()}
                className={`relative inline-block w-fit ${photoDownloadBlocked ? 'select-none' : ''}`}
              >
                <div className="rounded-full p-1 bg-white dark:bg-[#1C1E21] relative">
                  <Avatar src={displayedAvatar} name={profile.name} size="xl" />
                  {photoDownloadBlocked && (
                    <div
                      aria-hidden="true"
                      onContextMenu={handleProtectedPhotoContextMenu}
                      className="absolute inset-0 rounded-full bg-transparent z-10"
                    />
                  )}
                </div>
                {profileLock.blockPhotoDownload && !isOwnProfile && (
                  <span
                    title="Profile Picture Guard: downloading is disabled"
                    className="absolute bottom-1.5 right-1.5 z-20 w-8 h-8 rounded-full bg-[#16A34A] text-white flex items-center justify-center shadow-sm ring-2 ring-white dark:ring-[#1C1E21]"
                  >
                    <ShieldCheck className="w-4 h-4" />
                  </span>
                )}
                {isOwnProfile && (
                  <button
                    type="button"
                    onClick={() => (isEditing ? avatarFileRef.current?.click() : openEditor())}
                    disabled={uploadingAvatar}
                    aria-label="Update profile avatar photo"
                    className="absolute bottom-1.5 right-1.5 z-20 w-9 h-9 rounded-full bg-[#1877F2] hover:bg-[#166FE5] text-white flex items-center justify-center shadow-sm ring-2 ring-white dark:ring-[#1C1E21] cursor-pointer"
                  >
                    {uploadingAvatar ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Camera className="w-4 h-4" />
                    )}
                  </button>
                )}
              </div>

              <div className="pb-1">
                {(() => {
                  const verifiedBadge = getBadge(profile.uid, profile.id);
                  return (
                    <>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h1 className="text-2xl sm:text-3xl font-display font-bold text-[#111827] dark:text-white leading-tight">
                          {profile.name}
                        </h1>
                        {verifiedBadge && (
                          <VerifiedBadge
                            size="lg"
                            title={`Verified Account · ${verifiedBadge.category}`}
                          />
                        )}
                      </div>
                      {verifiedBadge && (
                        <p className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#1877F2] dark:text-[#60A5FA] mt-0.5">
                          <VerifiedBadge size="xs" />
                          <span>Verified Account</span>
                          {verifiedBadge.category && (
                            <span className="text-[#64748B] dark:text-[#94A3B8] font-medium">
                              · {verifiedBadge.category}
                            </span>
                          )}
                        </p>
                      )}
                      {profile.username && (
                        <p className="text-sm font-medium text-[#64748B] dark:text-[#94A3B8]">
                          @{profile.username}
                        </p>
                      )}
                    </>
                  );
                })()}
                <div className="flex items-center gap-2 text-sm text-[#65676B] dark:text-[#9CA3AF] mt-1 tabular-nums flex-wrap">
                  <span>
                    <strong className="text-[#111827] dark:text-[#F3F4F6] font-semibold">
                      {profile.friends_count ?? 0}
                    </strong>{' '}
                    friends
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    <strong className="text-[#111827] dark:text-[#F3F4F6] font-semibold">
                      {profile.followers_count ?? 0}
                    </strong>{' '}
                    following
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    <strong className="text-[#111827] dark:text-[#F3F4F6] font-semibold">
                      {profilePosts.length}
                    </strong>{' '}
                    posts
                  </span>
                </div>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex items-center gap-2 flex-wrap pb-1">
              {isOwnProfile ? (
                <>
                  <button
                    type="button"
                    onClick={() => (isEditing ? setIsEditing(false) : openEditor())}
                    className="inline-flex items-center gap-2 px-4 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" />
                    <span>{isEditing ? 'Close Editor' : 'Edit Profile'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActionSheetOpen(true)}
                    title="More profile options"
                    aria-label="More profile options"
                    className="w-10 h-10 rounded-xl bg-[#F0F2F5] dark:bg-[#2A2D32] hover:bg-[#E4E6EB] dark:hover:bg-[#35383E] text-[#111827] dark:text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <MoreHorizontal className="w-5 h-5" />
                  </button>
                </>
              ) : (
                <>
                  {profile.friendship_status === 'none' && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleFriendAction('request')}
                      className="inline-flex items-center gap-2 px-4 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Add Friend</span>
                    </button>
                  )}

                  {profile.friendship_status === 'outgoing_pending' && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleFriendAction('remove')}
                      className="inline-flex items-center gap-2 px-4 h-10 rounded-xl bg-[#F0F2F5] dark:bg-[#2A2D32] text-[#111827] dark:text-white text-sm font-semibold hover:bg-[#E4E6EB] dark:hover:bg-[#35383E] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                      <span>Cancel Request</span>
                    </button>
                  )}

                  {profile.friendship_status === 'incoming_pending' && (
                    <>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleFriendAction('accept')}
                        className="inline-flex items-center gap-2 px-4 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        <span>Accept Request</span>
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleFriendAction('decline')}
                        className="inline-flex items-center gap-2 px-3.5 h-10 rounded-xl border border-[#D1D5DB] dark:border-[#374151] text-[#374151] dark:text-[#D1D5DB] text-sm font-semibold hover:bg-[#F0F2F5] dark:hover:bg-[#2A2D32] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <span>Decline</span>
                      </button>
                    </>
                  )}

                  {profile.friendship_status === 'friends' && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleFriendAction('remove')}
                      className="inline-flex items-center gap-2 px-3.5 h-10 rounded-xl bg-[#F0F2F5] dark:bg-[#2A2D32] text-[#111827] dark:text-white text-sm font-semibold hover:bg-[#E4E6EB] dark:hover:bg-[#35383E] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <UserMinus className="w-4 h-4" />
                      <span>Friends</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleFollowToggle}
                    className={`inline-flex items-center gap-2 px-3.5 h-10 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      profile.is_following
                        ? 'border border-[#1877F2] text-[#1877F2] dark:border-[#60A5FA] dark:text-[#60A5FA]'
                        : 'border border-[#D1D5DB] dark:border-[#374151] text-[#374151] dark:text-[#D1D5DB] hover:bg-[#F0F2F5] dark:hover:bg-[#2A2D32]'
                    }`}
                  >
                    <UserCheck className="w-4 h-4" />
                    <span>{profile.is_following ? 'Following' : 'Follow'}</span>
                  </button>

                  {canMessageThisUser && (
                    <button
                      type="button"
                      onClick={() => onOpenChat(profile)}
                      className="inline-flex items-center gap-2 px-3.5 h-10 rounded-xl bg-[#F0F2F5] dark:bg-[#2A2D32] hover:bg-[#E4E6EB] dark:hover:bg-[#35383E] text-[#111827] dark:text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span>Message</span>
                    </button>
                  )}

                  {onStartCall && profile.uid && canCallThisUser && (
                    <>
                      <button
                        type="button"
                        onClick={() => onStartCall(profile, 'audio')}
                        title="Audio Call"
                        aria-label={`Audio call ${profile.name}`}
                        className="w-10 h-10 rounded-xl bg-[#1877F2]/12 hover:bg-[#1877F2]/20 text-[#1877F2] dark:text-[#60A5FA] flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Phone className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onStartCall(profile, 'video')}
                        title="Video Call"
                        aria-label={`Video call ${profile.name}`}
                        className="w-10 h-10 rounded-xl bg-[#1877F2]/12 hover:bg-[#1877F2]/20 text-[#1877F2] dark:text-[#60A5FA] flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Video className="w-4 h-4" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => setActionSheetOpen(true)}
                    title="More profile options"
                    aria-label="More profile options"
                    className="w-10 h-10 rounded-xl bg-[#F0F2F5] dark:bg-[#2A2D32] hover:bg-[#E4E6EB] dark:hover:bg-[#35383E] text-[#111827] dark:text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <MoreHorizontal className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
          </div>

          {!isEditing && !isProfileLockedByPrivacy && profile.bio && (
            <p className="mt-4 text-[15px] text-[#374151] dark:text-[#D1D5DB] max-w-2xl leading-relaxed">
              {profile.bio}
            </p>
          )}

          {/* Profile Tabs: Posts | Pages (Facebook-style inside ID) */}
          {!isEditing && (
            <div className="mt-5 pt-3 border-t border-[#E5E8EE] dark:border-[#252A34] flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setProfileTab('posts')}
                className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  profileTab === 'posts'
                    ? 'bg-[#1877F2]/12 text-[#1877F2] dark:text-[#60A5FA]'
                    : 'text-[#64748B] dark:text-[#94A3B8] hover:bg-[#F4F6F9] dark:hover:bg-[#232732]'
                }`}
              >
                Posts ({profilePosts.length})
              </button>
              <button
                type="button"
                onClick={() => setProfileTab('pages')}
                className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  profileTab === 'pages'
                    ? 'bg-[#1877F2]/12 text-[#1877F2] dark:text-[#60A5FA]'
                    : 'text-[#64748B] dark:text-[#94A3B8] hover:bg-[#F4F6F9] dark:hover:bg-[#232732]'
                }`}
              >
                Pages ({profilePages.length})
              </button>
            </div>
          )}
        </div>

        {/* Inline Edit Profile Drawer */}
        {isOwnProfile && isEditing && (
          <form
            onSubmit={handleSaveProfile}
            className="px-5 sm:px-7 py-6 border-t border-[#E4E6EB] dark:border-[#2E3035] bg-[#F8F9FA] dark:bg-[#17191C] space-y-5"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-display font-bold text-[#111827] dark:text-white">
                  Edit Profile
                </h2>
                <p className="text-xs text-[#65676B] dark:text-[#9CA3AF]">
                  Changes are written permanently to Cloud Firestore under your account UID.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="p-2 rounded-lg text-[#65676B] dark:text-[#9CA3AF] hover:bg-[#E4E6EB] dark:hover:bg-[#2A2D32] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {saveError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FEF2F2] dark:bg-[#3B181A] border border-[#FECACA] dark:border-[#7F1D1D] text-[#B91C1C] dark:text-[#FCA5A5] text-sm"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{saveError}</span>
              </div>
            )}

            {/* Facebook-style Name Change (60-Day Server Lock) */}
            <div className="p-4 rounded-2xl bg-white dark:bg-[#121316] border border-[#E4E6EB] dark:border-[#2E3035] space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Lock
                    className={`w-4 h-4 ${
                      nameLock.isLocked
                        ? 'text-[#DC2626] dark:text-[#F87171]'
                        : 'text-[#1877F2] dark:text-[#60A5FA]'
                    }`}
                  />
                  <label
                    htmlFor="edit-name"
                    className="text-sm font-bold text-[#111827] dark:text-white"
                  >
                    Name Change
                  </label>
                </div>
                {nameLock.lastChangedLabel && (
                  <span className="text-xs font-medium text-[#65676B] dark:text-[#9CA3AF]">
                    Last name change: {nameLock.lastChangedLabel}
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  id="edit-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  disabled={nameLock.isLocked || savingNameOnly}
                  value={nameLock.isLocked ? profile.name : editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="flex-1 h-10 px-3.5 rounded-xl bg-white dark:bg-[#17191C] border border-[#D1D5DB] dark:border-[#374151] text-sm text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2] disabled:bg-[#F3F4F6] dark:disabled:bg-[#1F2228] disabled:text-[#6B7280] dark:disabled:text-[#9CA3AF] disabled:cursor-not-allowed"
                />
                <button
                  type="button"
                  disabled={
                    nameLock.isLocked ||
                    savingNameOnly ||
                    editName.trim().length < 2 ||
                    editName.trim() === profile.name.trim()
                  }
                  onClick={() => void handleChangeNameOnly()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-semibold disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
                >
                  {savingNameOnly && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{savingNameOnly ? 'Updating...' : 'Change Name'}</span>
                </button>
              </div>

              {nameLock.isLocked ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FEF3C7] dark:bg-[#422006]/70 border border-[#F59E0B]/60 dark:border-[#B45309] text-[#92400E] dark:text-[#FDE68A] text-xs leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626] dark:text-[#F87171]" />
                  <div className="space-y-1">
                    <p className="font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">
                      Tumi 60 din er age nam change korte parba na. Abar nam change korte parba:{' '}
                      {nameLock.unlockDateLabel}
                    </p>
                    <p className="font-bold text-[#92400E] dark:text-[#FCD34D]">
                      Baki ache: {nameLock.remainingDays} din
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#65676B] dark:text-[#9CA3AF]">
                  Note: Nam change korle porer 60 din ar nam change korte parba na (Facebook rule).
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="edit-location"
                  className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB] mb-1.5"
                >
                  Location
                </label>
                <input
                  id="edit-location"
                  type="text"
                  maxLength={80}
                  value={editLocation}
                  onChange={(e) => setEditLocation(e.target.value)}
                  placeholder="Dhaka, Bangladesh"
                  className="w-full h-10 px-3.5 rounded-xl bg-white dark:bg-[#121316] border border-[#D1D5DB] dark:border-[#374151] text-sm text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-work"
                  className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB] mb-1.5"
                >
                  Work / Role
                </label>
                <input
                  id="edit-work"
                  type="text"
                  maxLength={100}
                  value={editWork}
                  onChange={(e) => setEditWork(e.target.value)}
                  placeholder="Product Designer at Studio"
                  className="w-full h-10 px-3.5 rounded-xl bg-white dark:bg-[#121316] border border-[#D1D5DB] dark:border-[#374151] text-sm text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="edit-bio"
                  className="block text-sm font-medium text-[#374151] dark:text-[#D1D5DB]"
                >
                  Bio
                </label>
                <span className="text-xs text-[#65676B] dark:text-[#9CA3AF] tabular-nums">
                  {editBio.length}/320
                </span>
              </div>
              <textarea
                id="edit-bio"
                rows={3}
                maxLength={320}
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                placeholder="Tell people a bit about yourself..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#121316] border border-[#D1D5DB] dark:border-[#374151] text-sm text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
              />
            </div>

            {/* Avatar Photo Editor */}
            <div className="space-y-3 pt-2 border-t border-[#E4E6EB] dark:border-[#2E3035]">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <span className="text-sm font-semibold text-[#111827] dark:text-white block">
                    Avatar Photo
                  </span>
                  <span className="text-xs text-[#65676B] dark:text-[#9CA3AF]">
                    Upload from your phone/PC — saved permanently in Cloud Firestore.
                  </span>
                </div>
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => avatarFileRef.current?.click()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#D1D5DB] dark:border-[#374151] bg-white dark:bg-[#1C1E21] text-xs font-semibold text-[#111827] dark:text-white hover:bg-[#F0F2F5] dark:hover:bg-[#2A2D32] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingAvatar ? 'Preparing...' : 'Upload Avatar'}</span>
                </button>
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                {PRESET_AVATARS.map((preset) => (
                  <button
                    key={preset.url}
                    type="button"
                    onClick={() => setEditAvatarUrl(preset.url)}
                    className={`rounded-full p-0.5 transition-all cursor-pointer ${
                      editAvatarUrl === preset.url
                        ? 'ring-2 ring-[#1877F2] dark:ring-[#3B82F6]'
                        : 'opacity-80 hover:opacity-100'
                    }`}
                    title={preset.label}
                  >
                    <Avatar src={preset.url} name={preset.label} size="md" />
                  </button>
                ))}
                <input
                  type="text"
                  value={editAvatarUrl.startsWith('data:') ? '' : editAvatarUrl}
                  onChange={(e) => setEditAvatarUrl(e.target.value)}
                  placeholder={
                    editAvatarUrl.startsWith('data:')
                      ? 'Uploaded photo ready (click Save Changes)'
                      : 'Or paste image URL...'
                  }
                  className="flex-1 min-w-[200px] h-9 px-3 rounded-xl bg-white dark:bg-[#121316] border border-[#D1D5DB] dark:border-[#374151] text-xs text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
              </div>
            </div>

            {/* Cover Photo Editor */}
            <div className="space-y-3 pt-2 border-t border-[#E4E6EB] dark:border-[#2E3035]">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <span className="text-sm font-semibold text-[#111827] dark:text-white block">
                    Cover Photo
                  </span>
                  <span className="text-xs text-[#65676B] dark:text-[#9CA3AF]">
                    Upload a banner photo or pick a scene — saved permanently in Cloud Firestore.
                  </span>
                </div>
                <button
                  type="button"
                  disabled={uploadingCover}
                  onClick={() => coverFileRef.current?.click()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#D1D5DB] dark:border-[#374151] bg-white dark:bg-[#1C1E21] text-xs font-semibold text-[#111827] dark:text-white hover:bg-[#F0F2F5] dark:hover:bg-[#2A2D32] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingCover ? 'Preparing...' : 'Upload Cover'}</span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                {PRESET_COVERS.map((preset) => (
                  <button
                    key={preset.url}
                    type="button"
                    onClick={() => setEditCoverUrl(preset.url)}
                    className={`relative aspect-[16/9] rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                      editCoverUrl === preset.url
                        ? 'border-[#1877F2] dark:border-[#3B82F6]'
                        : 'border-transparent opacity-80 hover:opacity-100'
                    }`}
                  >
                    <CoverImage src={preset.url} alt={preset.label} />
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={editCoverUrl.startsWith('data:') ? '' : editCoverUrl}
                onChange={(e) => setEditCoverUrl(e.target.value)}
                placeholder={
                  editCoverUrl.startsWith('data:')
                    ? 'Uploaded cover ready (click Save Changes)'
                    : 'Or paste cover photo URL...'
                }
                className="w-full h-9 px-3 rounded-xl bg-white dark:bg-[#121316] border border-[#D1D5DB] dark:border-[#374151] text-xs text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
              />
            </div>

            {/* Save / Cancel Controls */}
            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E4E6EB] dark:border-[#2E3035]">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="px-4 h-10 rounded-xl border border-[#D1D5DB] dark:border-[#374151] text-sm font-medium text-[#374151] dark:text-[#D1D5DB] hover:bg-[#E4E6EB] dark:hover:bg-[#2A2D32] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProfile || uploadingAvatar || uploadingCover}
                className="inline-flex items-center gap-2 px-5 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white text-sm font-semibold disabled:opacity-60 transition-colors cursor-pointer"
              >
                {savingProfile && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{savingProfile ? 'Saving to Firestore...' : 'Save Changes'}</span>
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Profile Content Grid */}
      {isProfileLockedByPrivacy ? (
        <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-8 sm:p-10 text-center space-y-3">
          <span className="w-12 h-12 mx-auto rounded-full bg-[#EFF6FF] dark:bg-[#1E3A8A]/30 text-[#1877F2] dark:text-[#60A5FA] flex items-center justify-center">
            <Lock className="w-6 h-6" />
          </span>
          <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
            {profile.profile_privacy === 'private'
              ? `${profile.name}'s profile is private`
              : `${profile.name} locked their profile`}
          </h2>
          <p className="text-sm text-[#64748B] dark:text-[#94A3B8] max-w-md mx-auto">
            {profile.profile_privacy === 'private'
              ? 'Only the profile owner can view their bio, details, and posts.'
              : 'Only friends can see what they share on their profile. Add them as a friend to see their updates.'}
          </p>
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Intro Sidebar */}
        <aside className="lg:col-span-5 bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <h2 className="text-base font-display font-bold text-[#0F172A] dark:text-white">
            Intro
          </h2>

          <p className="text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
            {profile.bio || 'No bio added yet.'}
          </p>

          <dl className="space-y-3 pt-2 border-t border-[#E5E8EE] dark:border-[#252A34] text-sm text-[#475569] dark:text-[#94A3B8]">
            {profile.work && (
              <div className="flex items-center gap-2.5">
                <Briefcase className="w-4 h-4 shrink-0 text-[#64748B] dark:text-[#94A3B8]" />
                <dd className="text-[#0F172A] dark:text-[#E2E8F0]">{profile.work}</dd>
              </div>
            )}
            {profile.location && (
              <div className="flex items-center gap-2.5">
                <MapPin className="w-4 h-4 shrink-0 text-[#64748B] dark:text-[#94A3B8]" />
                <dd className="text-[#0F172A] dark:text-[#E2E8F0]">Lives in {profile.location}</dd>
              </div>
            )}
            {isOwnProfile && profile.email && (
              <div className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 shrink-0 text-[#64748B] dark:text-[#94A3B8]" />
                <dd className="text-[#0F172A] dark:text-[#E2E8F0] truncate">{profile.email}</dd>
              </div>
            )}
            {isOwnProfile && profile.phone && (
              <div className="flex items-center gap-2.5">
                <Phone className="w-4 h-4 shrink-0 text-[#64748B] dark:text-[#94A3B8]" />
                <dd className="text-[#0F172A] dark:text-[#E2E8F0] tabular-nums">{profile.phone}</dd>
              </div>
            )}
            {isOwnProfile && profile.date_of_birth && (
              <div className="flex items-center gap-2.5">
                <Calendar className="w-4 h-4 shrink-0 text-[#64748B] dark:text-[#94A3B8]" />
                <dd className="text-[#0F172A] dark:text-[#E2E8F0] tabular-nums">
                  Born{' '}
                  {new Date(`${profile.date_of_birth}T00:00:00`).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}
                </dd>
              </div>
            )}
            <div className="flex items-center gap-2.5">
              <Calendar className="w-4 h-4 shrink-0 text-[#64748B] dark:text-[#94A3B8]" />
              <dd>
                Joined{' '}
                {new Date(profile.created_at).toLocaleDateString(undefined, {
                  month: 'long',
                  year: 'numeric',
                })}
              </dd>
            </div>
            {nameLock.lastChangedLabel && (
              <div className="flex items-center gap-2.5">
                <Clock className="w-4 h-4 shrink-0 text-[#64748B] dark:text-[#94A3B8]" />
                <dd className="text-[#0F172A] dark:text-[#E2E8F0]">
                  Last name change: {nameLock.lastChangedLabel}
                </dd>
              </div>
            )}
          </dl>

          {isOwnProfile && !isEditing && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => openEditor()}
                className="w-full h-10 rounded-xl bg-[#F1F5F9] dark:bg-[#222733] hover:bg-[#E2E8F0] dark:hover:bg-[#2D3342] text-sm font-semibold text-[#0F172A] dark:text-white transition-colors cursor-pointer"
              >
                Edit Bio &amp; Details
              </button>
              {onOpenAccountsCentre && (
                <button
                  type="button"
                  onClick={onOpenAccountsCentre}
                  className="w-full h-10 rounded-xl border border-[#E5E8EE] dark:border-[#252A34] hover:bg-[#F8FAFC] dark:hover:bg-[#1D222B] text-xs font-semibold text-[#1877F2] dark:text-[#60A5FA] transition-colors cursor-pointer"
                >
                  Personal details &amp; Password security
                </button>
              )}
            </div>
          )}
        </aside>

        {/* Right Profile Posts or Pages Column */}
        <div className="lg:col-span-7 space-y-4">
          {profileTab === 'pages' ? (
            <div className="space-y-4">
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold text-base text-[#0F172A] dark:text-white">
                    {isOwnProfile ? 'Your Pages' : `${profile.name}'s Pages`}
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    {isOwnProfile
                      ? 'Create and manage Facebook-style Pages inside your account'
                      : 'Public Pages managed by this member'}
                  </p>
                </div>
                {isOwnProfile && onOpenPagesHub && (
                  <button
                    type="button"
                    onClick={onOpenPagesHub}
                    className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Create Page</span>
                  </button>
                )}
              </div>

              {profilePages.length === 0 ? (
                <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-8 text-center space-y-2.5">
                  <Flag className="w-7 h-7 mx-auto text-[#1877F2] dark:text-[#60A5FA]" />
                  <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                    No Pages yet
                  </p>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    {isOwnProfile
                      ? 'Create a Page for your shop, brand, business, or community.'
                      : `${profile.name} hasn't created any Pages yet.`}
                  </p>
                  {isOwnProfile && onOpenPagesHub && (
                    <button
                      type="button"
                      onClick={onOpenPagesHub}
                      className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl bg-[#1877F2] text-white text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Open Pages Hub</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {profilePages.map((pg) => (
                    <button
                      key={pg.pageId}
                      type="button"
                      onClick={() => onOpenPage?.(pg.pageId)}
                      className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl overflow-hidden text-left hover:border-[#1877F2]/50 transition-colors cursor-pointer"
                    >
                      <div className="h-20 bg-[#1E293B]">
                        <CoverImage src={pg.coverPhoto} alt={pg.pageName} />
                      </div>
                      <div className="px-4 pb-4 -mt-5 relative z-10">
                        <div className="rounded-full p-0.5 bg-white dark:bg-[#16191F] w-fit">
                          <Avatar src={pg.pagePhoto} name={pg.pageName} size="sm" />
                        </div>
                        <p className="font-display font-bold text-sm text-[#0F172A] dark:text-white mt-1.5 truncate">
                          {pg.pageName}
                        </p>
                        <p className="text-xs text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                          {pg.category} · {pg.followers.length} followers
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              {isOwnProfile && (
                <PostComposer
                  currentUser={currentUser}
                  defaultPostPrivacy={defaultPostPrivacy}
                  onOpenProfile={onOpenProfile}
                  onPostCreated={(newPost) => {
                    onPostCreated?.(newPost);
                    onPostMutated();
                  }}
                />
              )}

              {profilePosts.length === 0 ? (
                <div className="bg-white dark:bg-[#1C1E21] border border-[#E4E6EB] dark:border-[#2E3035] rounded-2xl p-8 text-center">
                  <p className="text-sm font-medium text-[#111827] dark:text-white">No posts yet</p>
                  <p className="text-xs text-[#65676B] dark:text-[#9CA3AF] mt-1">
                    {isOwnProfile
                      ? 'Share your first text, photo, or video post above.'
                      : `${profile.name} hasn't shared any posts yet.`}
                  </p>
                </div>
              ) : (
                profilePosts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    currentUser={currentUser}
                    isFollowingAuthor={network.followingIds.includes(post.user_id)}
                    onOpenProfile={onOpenProfile}
                    onOpenPage={onOpenPage}
                    onToggleLike={handleToggleLike}
                    onToggleSave={onToggleSavePost}
                    onHidePost={onHidePost}
                    onToggleFollowAuthor={onToggleFollowAuthor}
                    onCommentAdded={handleCommentAdded}
                    onCommentDeleted={handleCommentDeleted}
                    onDeletePost={handleDeletePost}
                  />
                ))
              )}
            </>
          )}
        </div>
      </div>
      )}

      {/* Facebook-style 3-Dot Bottom Sheet (Copy Link, Share, Block, Report) */}
      <ProfileActionSheet
        open={actionSheetOpen}
        profile={profile}
        currentUser={currentUser}
        isOwnProfile={isOwnProfile}
        shareFriends={network.friends.length > 0 ? network.friends : allUsers}
        onClose={() => setActionSheetOpen(false)}
        onToast={showToast}
        onBlocked={() => {
          onNetworkChanged();
        }}
      />

      {/* Toast notification (e.g. "Link copied") */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs sm:text-sm font-semibold shadow-xl flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-[#4ADE80] dark:text-[#16A34A] shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
