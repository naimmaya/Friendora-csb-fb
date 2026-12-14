export interface UserProfile {
  id: number;
  uid?: string;
  name: string;
  username?: string;
  email: string | null;
  phone: string | null;
  bio: string;
  location: string;
  work: string;
  avatar_url: string;
  cover_url: string;
  date_of_birth?: string;
  created_at: string;
  friends_count?: number;
  followers_count?: number;
  following_count?: number;
  posts_count?: number;
  friendship_status?: 'none' | 'friends' | 'outgoing_pending' | 'incoming_pending';
  is_following?: boolean;
  status?: 'active' | 'suspended';
  is_suspended?: boolean;
  report_count?: number;
  last_name_change_at?: string | null;
  profile_privacy?: ProfilePrivacyLevel;
  post_privacy?: PostPrivacyLevel;
  message_privacy?: ContactPrivacyLevel;
  call_privacy?: ContactPrivacyLevel;
}

export type ProfilePrivacyLevel = 'public' | 'friends' | 'private';
export type PostPrivacyLevel = 'public' | 'friends' | 'only_me';
export type ContactPrivacyLevel = 'everyone' | 'friends' | 'nobody';
export type AppLanguage = 'en' | 'bn';

export interface CommentItem {
  id: number;
  docId?: string;
  post_id: number;
  user_id: number;
  author_uid?: string;
  content: string;
  parent_comment_id?: string | null;
  reply_to_name?: string | null;
  created_at: string;
  author_name: string;
  author_avatar: string;
}

export type ReactionType = 'like' | 'love' | 'care' | 'haha' | 'wow' | 'sad' | 'angry';

export type PostReportReason =
  | 'spam'
  | 'harassment'
  | 'misinformation'
  | 'inappropriate'
  | 'other';

export type ProfileReportReason =
  | 'Fake profile'
  | 'Harassment / Bullying'
  | 'Hate speech'
  | 'Spam / Scam'
  | 'Inappropriate content'
  | 'Impersonation'
  | 'Other';

export interface BlockedUserItem {
  id: string;
  blockerUid: string;
  blockedUid: string;
  blockedUserId: number;
  blockedName: string;
  blockedAvatar: string;
  createdAt: string;
}

export interface PostItem {
  id: number;
  docId?: string;
  user_id: number;
  author_uid?: string;
  content: string;
  image_url: string | null;
  video_url?: string | null;
  media_type?: 'text' | 'image' | 'video';
  video_thumbnail?: string | null;
  duration?: number;
  comments_disabled?: boolean;
  edited?: boolean;
  post_privacy?: PostPrivacyLevel;
  page_id?: string | null;
  page_name?: string | null;
  page_avatar?: string | null;
  page_category?: string | null;
  created_at: string;
  author_name: string;
  author_avatar: string;
  author_work?: string;
  likes_count: number;
  liked_by_me: boolean;
  my_reaction?: ReactionType | null;
  reaction_counts?: Partial<Record<ReactionType, number>>;
  saved_by_me?: boolean;
  comments_count: number;
  comments: CommentItem[];
}

export interface NotificationItem {
  id: number;
  docId?: string;
  user_id: number;
  actor_id: number | null;
  actor_uid?: string | null;
  actor_name: string | null;
  actor_avatar: string | null;
  type:
    | 'like'
    | 'comment'
    | 'friend_request'
    | 'friend_accepted'
    | 'follow'
    | 'message'
    | 'call'
    | 'welcome'
    | 'verification_approved'
    | 'verification_rejected';
  entity_id: number | null;
  message: string;
  read: boolean;
  created_at: string;
}

export type ChatMessageType =
  | 'text'
  | 'call'
  | 'image'
  | 'video'
  | 'voice'
  | 'document'
  | 'location';

export interface ChatMessage {
  id: number;
  docId?: string;
  sender_id: number;
  receiver_id: number;
  sender_uid?: string;
  receiver_uid?: string;
  content: string;
  message_type?: ChatMessageType;
  media_url?: string;
  media_name?: string;
  media_size?: number;
  voice_duration_sec?: number;
  location_lat?: number;
  location_lng?: number;
  location_label?: string;
  call_type?: '' | 'audio' | 'video';
  call_status?: '' | 'completed' | 'missed' | 'declined';
  call_duration_sec?: number;
  read: boolean;
  created_at: string;
}

export interface PresenceRecord {
  uid: string;
  online: boolean;
  lastSeen: string;
}

export interface ChatGroupDoc {
  id: string;
  name: string;
  photoUrl: string;
  creatorUid: string;
  memberUids: string[];
  adminUids: string[];
  lastMessage: string;
  lastSenderName: string;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface GroupChatMessage {
  id: string;
  groupId: string;
  senderUid: string;
  senderName: string;
  senderAvatar: string;
  content: string;
  messageType: ChatMessageType | 'system';
  mediaUrl: string;
  mediaName: string;
  mediaSize: number;
  voiceDurationSec: number;
  locationLat: number;
  locationLng: number;
  locationLabel: string;
  callType: '' | 'audio' | 'video';
  callDurationSec: number;
  callJoinedCount: number;
  createdAt: string;
}

export interface GroupCallDoc {
  id: string;
  groupId: string;
  groupName: string;
  groupPhoto: string;
  hostUid: string;
  hostName: string;
  type: CallType;
  status: 'ringing' | 'active' | 'ongoing' | 'ended';
  memberUids: string[];
  activeUids: string[];
  participants?: string[];
  joinedUids: string[];
  durationSec: number;
  startedAt: string;
  updatedAt: string;
}

export interface SocialPageDoc {
  pageId: string;
  pageName: string;
  category: string;
  pagePhoto: string;
  coverPhoto: string;
  bio: string;
  website: string;
  whatsapp: string;
  ownerId: string;
  adminIds: string[];
  followers: string[];
  createdAt: string;
  updatedAt: string;
}

export type CallType = 'audio' | 'video';
export type CallStatus = 'ringing' | 'accepted' | 'declined' | 'ended' | 'missed';

export interface CallSessionDoc {
  id: string;
  callerId: string;
  callerName: string;
  callerAvatar: string;
  receiverId: string;
  receiverName: string;
  receiverAvatar: string;
  participantUids: [string, string];
  type: CallType;
  status: CallStatus;
  offerSdp: string;
  offerType: '' | 'offer';
  answerSdp: string;
  answerType: '' | 'answer';
  durationSec: number;
  timestampIso?: string;
}

export interface ConversationSummary {
  user: UserProfile;
  last_message: string | null;
  last_message_at: string | null;
  last_sender_id: number | null;
  unread_count: number;
}

export interface NetworkData {
  friends: UserProfile[];
  incomingRequests: (UserProfile & { request_id: number; requested_at: string })[];
  outgoingRequests: (UserProfile & { request_id: number; requested_at: string })[];
  suggestions: UserProfile[];
  followingIds: number[];
}

export interface UserSettings {
  profile_visibility: 'public' | 'friends';
  friend_request_policy: 'everyone' | 'friends_of_friends';
  show_online_status: boolean;
  email_notifications: boolean;
  push_notifications: boolean;
  language: string;
  updated_at?: string;
}

export interface FirestoreUserSettings {
  profilePrivacy: ProfilePrivacyLevel;
  postPrivacy: PostPrivacyLevel;
  messagePrivacy: ContactPrivacyLevel;
  callPrivacy: ContactPrivacyLevel;
  showOnlineStatus: boolean;
  notifyLike: boolean;
  notifyComment: boolean;
  notifyFollow: boolean;
  notifyMessage: boolean;
  notifyCall: boolean;
  theme: 'light' | 'dark';
  language: AppLanguage;
  updatedAt?: string;
}

export interface LoginActivityItem {
  id: string;
  uid: string;
  deviceName: string;
  browser: string;
  os: string;
  authMethod: 'google' | 'email_otp' | 'phone_otp' | 'password';
  status: 'active' | 'logged_out';
  createdAt: string;
  lastActiveAt: string;
}

export type SupportReportCategory =
  | 'bug'
  | 'account'
  | 'privacy'
  | 'chat_calls'
  | 'performance'
  | 'other';

export interface SupportReportItem {
  id: string;
  reporterUid: string;
  reporterName: string;
  reporterEmail: string;
  category: SupportReportCategory;
  subject: string;
  description: string;
  status: 'open' | 'reviewed' | 'resolved';
  createdAt: string;
}

export interface DashboardStats {
  posts_count: number;
  total_likes: number;
  total_comments: number;
  friends_count: number;
  followers_count: number;
  recent_posts: PostItem[];
}

export interface GroupItem {
  id: number;
  name: string;
  category: string;
  description: string;
  cover_url: string;
  members_count: number;
  joined: boolean;
}

export interface MarketplaceItem {
  id: number;
  seller_id: number;
  seller_name: string;
  seller_avatar: string;
  title: string;
  price: string;
  category: string;
  location: string;
  description: string;
  image_url: string;
  created_at: string;
}

export interface EventItem {
  id: number;
  title: string;
  event_date: string;
  location: string;
  description: string;
  host_name: string | null;
  going_count: number;
  interested_count: number;
  my_rsvp: 'going' | 'interested' | null;
}

export interface PageItem {
  id: number;
  name: string;
  category: string;
  bio: string;
  avatar_url: string;
  followers_count: number;
  following: boolean;
}

export interface ActivityItem {
  id: number;
  kind: 'post' | 'like' | 'comment';
  summary: string;
  created_at: string;
}

export interface LinkedAccountItem {
  id: number;
  user_id: number;
  handle: string;
  platform: string;
  status: 'Active' | 'Deactivated';
  avatar_url: string;
  created_at: string;
}

export interface UserSecurityConfig {
  two_factor_enabled: boolean;
  two_factor_method: 'authenticator' | 'sms';
  two_factor_secret: string;
  backup_codes: string[];
  saved_login_enabled: boolean;
  advanced_protection: boolean;
  login_alerts_inapp: boolean;
  login_alerts_email: boolean;
  e2ee_key_alerts: boolean;
  e2ee_fingerprint: string;
  account_status: 'active' | 'deactivated';
  updated_at?: string;
}

export interface PasskeyItem {
  id: number;
  label: string;
  credential_id: string;
  created_at: string;
}

export interface ActiveSessionItem {
  id: number;
  device_name: string;
  ip_address: string;
  created_at: string;
  is_current: boolean;
}

export interface SecurityEmailItem {
  id: number;
  category: 'security' | 'other';
  subject: string;
  body: string;
  recipient: string;
  created_at: string;
}

export type SettingsSection =
  | 'overview'
  | 'account'
  | 'security'
  | 'privacy'
  | 'notifications'
  | 'appearance'
  | 'support'
  | 'blocked-people'
  | 'personal-details'
  | 'password-security';

export type AppView =
  | 'home'
  | 'search'
  | 'profile'
  | 'friends'
  | 'messages'
  | 'notifications'
  | 'menu'
  | 'settings'
  | 'security-center'
  | 'verification'
  | 'dashboard'
  | 'groups'
  | 'marketplace'
  | 'saved'
  | 'events'
  | 'pages'
  | 'memories'
  | 'birthdays'
  | 'reels'
  | 'activity';

export type TwoFactorMethod = 'authenticator' | 'sms' | 'email';

export interface SecurityChecklistItem {
  id: string;
  title: string;
  description: string;
  points: number;
  earned: number;
  completed: boolean;
  tab: string;
  actionLabel: string;
}

export interface SecurityCenterConfig {
  twoFaEnabled: boolean;
  twoFaPrimary: TwoFactorMethod;
  totpEnabled: boolean;
  sms2faEnabled: boolean;
  sms2faPhone: string;
  email2faEnabled: boolean;
  email2faAddress: string;
  alertNewDevice: boolean;
  alertNewLocation: boolean;
  alertNewIp: boolean;
  alertInApp: boolean;
  alertEmail: boolean;
  alertPush: boolean;
  forceStrongPassword: boolean;
  passwordChangedAt: string;
  autoLockFailedAttempts: boolean;
  failedPasswordAttempts: number;
  isAccountLocked: boolean;
  accountLockedUntil: string | null;
  blockUnknownLocation: boolean;
  appLockEnabled: boolean;
  appLockOnOpen: boolean;
  hasPinConfigured: boolean;
  appLockBiometricEnabled: boolean;
  appLockTimeoutMin: number;
  blockProfileScreenshot: boolean;
  blockPhotoDownload: boolean;
}

export interface SecuritySessionItem {
  sessionId: string;
  deviceKey: string;
  deviceName: string;
  deviceModel: string;
  browser: string;
  os: string;
  ipAddress: string;
  location: string;
  lastActiveAt: string;
  createdAt: string;
  isCurrent: boolean;
  isTrusted: boolean;
}

export interface TrustedDeviceItem {
  id: number;
  deviceKey: string;
  deviceName: string;
  deviceModel: string;
  os: string;
  browser: string;
  ipAddress: string;
  location: string;
  trustedAt: string;
  isCurrent: boolean;
}

export interface TrustedLocationItem {
  id: number;
  label: string;
  locationName: string;
  ipPrefix: string;
  latitude: number | null;
  longitude: number | null;
  createdAt: string;
}

export interface BiometricCredentialItem {
  id: number;
  credentialId: string;
  label: string;
  deviceType: 'fingerprint' | 'face_id' | 'passkey';
  createdAt: string;
  lastUsedAt: string;
}

export interface SecurityAlertItem {
  id: number;
  severity: 'info' | 'warning' | 'critical';
  category: string;
  title: string;
  message: string;
  deviceName: string;
  ipAddress: string;
  location: string;
  read: boolean;
  resolved: boolean;
  createdAt: string;
}

export interface SecurityHistoryLogItem {
  id: number;
  eventType: string;
  category: 'login' | 'alert' | '2fa' | 'password' | 'device' | 'privacy';
  severity: 'safe' | 'warning' | 'critical';
  title: string;
  details: string;
  deviceName: string;
  ipAddress: string;
  location: string;
  createdAt: string;
}

export interface SecurityCenterOverview {
  score: number;
  riskLevel: 'safe' | 'moderate' | 'risk';
  gradeLabel: string;
  checklist: SecurityChecklistItem[];
  remainingCount: number;
  config: SecurityCenterConfig;
  recoveryCodes: {
    total: number;
    remaining: number;
  };
  sessions: SecuritySessionItem[];
  trustedDevices: TrustedDeviceItem[];
  trustedLocations: TrustedLocationItem[];
  biometrics: BiometricCredentialItem[];
  alerts: SecurityAlertItem[];
  unreadAlertsCount: number;
  history: SecurityHistoryLogItem[];
  currentClient: {
    deviceKey: string;
    deviceName: string;
    deviceModel: string;
    browser: string;
    os: string;
    ipAddress: string;
    ipPrefix: string;
    location: string;
  } | null;
}

export interface ProfileLockState {
  blockProfileScreenshot: boolean;
  blockPhotoDownload: boolean;
}

export type VerificationCategory = 'Public Figure' | 'Creator' | 'Business';

export interface VerifiedBadgeInfo {
  uid: string;
  numericId: number;
  fullName?: string;
  category: string;
  isOwnerVerified: boolean;
  verifiedAt: string;
}

export interface VerificationRequestItem {
  id: number;
  uid: string;
  numericId: number;
  applicantEmail: string;
  applicantAvatar: string;
  fullName: string;
  category: VerificationCategory;
  idDocFile: string;
  selfieDocFile: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason: string;
  reviewedByEmail: string;
  reviewedAt: string | null;
  reapplyAfter: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VerificationNotificationItem {
  id: number;
  type: 'verification_approved' | 'verification_rejected' | 'verification_revoked' | string;
  title: string;
  message: string;
  reason: string;
  read: boolean;
  createdAt: string;
}

export interface MyVerificationStatus {
  isVerified: boolean;
  badge: VerifiedBadgeInfo | null;
  isAdmin: boolean;
  canClaimOwner: boolean;
  pendingAdminCount: number;
  latestRequest: VerificationRequestItem | null;
  cooldownActive: boolean;
  cooldownDaysLeft: number;
  reapplyAfter: string | null;
  notifications: VerificationNotificationItem[];
  unreadNotificationsCount: number;
}

export interface AdminVerificationOverview {
  requests: VerificationRequestItem[];
  counts: {
    pending: number;
    approved: number;
    rejected: number;
    totalVerified: number;
  };
  verifiedAccounts: Array<
    VerifiedBadgeInfo & {
      verifiedByEmail: string;
    }
  >;
}

export type AuthView = 'login' | 'register' | 'forgot-password' | 'reset-password';

export type StoryMediaType = 'image' | 'video' | 'text';
export type StoryReactionType = 'like' | 'love' | 'haha' | 'wow' | 'sad' | 'angry';

export interface StoryItem {
  id: string;
  userId: string;
  userName: string;
  userPhoto: string;
  mediaType: StoryMediaType;
  storyImage: string;
  storyVideo: string;
  textContent: string;
  bgGradient: string;
  caption: string;
  durationSec: number;
  createdAt: string;
  expiresAt: string;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface StoryViewerItem {
  storyId: string;
  storyOwnerId: string;
  viewerId: string;
  viewerName: string;
  viewerPhoto: string;
  viewedAt: string;
  viewedAtMs: number;
}

export interface StoryReactionItem {
  storyId: string;
  storyOwnerId: string;
  userId: string;
  userName: string;
  userPhoto: string;
  reaction: StoryReactionType;
  reactedAt: string;
  updatedAt: string;
  updatedAtMs: number;
}

export interface UserStoryGroup {
  userId: string;
  userName: string;
  userPhoto: string;
  stories: StoryItem[];
  hasUnseen: boolean;
  latestCreatedAtMs: number;
}
