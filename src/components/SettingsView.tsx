import {useEffect, useMemo, useRef, useState} from 'react';
import type {ChangeEvent, FormEvent} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  Globe,
  HelpCircle,
  KeyRound,
  Languages,
  Laptop,
  LifeBuoy,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MessageSquare,
  Moon,
  Palette,
  Phone,
  Search,
  Send,
  Shield,
  ShieldAlert,
  Smartphone,
  Sun,
  Trash2,
  User,
  UserX,
  X,
} from 'lucide-react';
import {listVaultAccounts, removeVaultAccount} from '../lib/accountVault';
import {formatRelativeTime} from '../lib/api';
import {
  auth,
  changePasswordReal,
  formatFirestoreErrorMessage,
  getNameChangeLockStatus,
} from '../lib/firebase';
import {
  compressImageForFirestore,
  deleteLoginSessionPermanent,
  deleteUserAccountDataPermanent,
  getCurrentDeviceSessionId,
  logoutAllOtherSessionsPermanent,
  logoutLoginSessionPermanent,
  saveUserProfilePermanent,
  saveUserSettingsPermanent,
  submitSupportReportPermanent,
  subscribeLoginActivityPermanent,
  subscribeMySupportReportsPermanent,
  unblockUserPermanent,
} from '../lib/firestoreStore';
import {getAppStrings} from '../lib/i18n';
import {verifyMyselfAsOwnerApi} from '../lib/verificationApi';
import type {
  AppLanguage,
  BlockedUserItem,
  ContactPrivacyLevel,
  FirestoreUserSettings,
  LoginActivityItem,
  MyVerificationStatus,
  PostPrivacyLevel,
  ProfilePrivacyLevel,
  SettingsSection,
  SupportReportCategory,
  SupportReportItem,
  UserProfile,
} from '../types';
import {Avatar} from './MediaImage';
import {useVerifiedUsers, VerifiedBadge} from './VerifiedBadge';

type ActiveCategory = 'account' | 'security' | 'privacy' | 'notifications' | 'appearance' | 'support';

interface SettingsViewProps {
  currentUser: UserProfile;
  initialSection?: SettingsSection;
  userSettings: FirestoreUserSettings;
  theme: 'light' | 'dark';
  language: AppLanguage;
  blockedUsers: BlockedUserItem[];
  onSetTheme: (nextTheme: 'light' | 'dark') => void;
  onSettingsUpdated: (next: FirestoreUserSettings) => void;
  onUserUpdated: (user: UserProfile) => void;
  onBackToMenu: () => void;
  onOpenProfile: () => void;
  onOpenSecurityCenter?: () => void;
  securityScore?: number | null;
  verificationStatus?: MyVerificationStatus | null;
  onOpenVerification?: (tab?: 'request' | 'admin') => void;
  onVerificationUpdated?: () => Promise<void> | void;
  onLogout: () => void;
  onAccountDeleted: () => void;
}

function mapInitialCategory(section?: SettingsSection): ActiveCategory {
  if (section === 'account' || section === 'personal-details') return 'account';
  if (section === 'security' || section === 'password-security') return 'security';
  if (section === 'privacy' || section === 'blocked-people') return 'privacy';
  if (section === 'notifications') return 'notifications';
  if (section === 'appearance') return 'appearance';
  if (section === 'support') return 'support';
  return 'account';
}

interface SearchableSettingEntry {
  id: string;
  category: ActiveCategory;
  title: string;
  subtitle: string;
  keywords: string;
}

function SwitchControl({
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
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1877F2] disabled:opacity-50 cursor-pointer ${
        checked ? 'bg-[#1877F2]' : 'bg-[#CBD5E1] dark:bg-[#334155]'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-5.5' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}

function getPasswordStrength(pw: string): {score: number; label: string; colorClass: string} {
  if (!pw) return {score: 0, label: '', colorClass: 'bg-[#E2E8F0] dark:bg-[#334155]'};
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 10) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw) || /[^a-zA-Z0-9]/.test(pw)) score += 1;

  if (score <= 1) return {score: 1, label: 'Weak', colorClass: 'bg-[#DC2626]'};
  if (score === 2) return {score: 2, label: 'Fair', colorClass: 'bg-[#D97706]'};
  if (score === 3) return {score: 3, label: 'Good', colorClass: 'bg-[#1877F2]'};
  return {score: 4, label: 'Strong', colorClass: 'bg-[#16A34A]'};
}

const HELP_FAQ_ITEMS = [
  {
    id: 'faq-privacy',
    q: 'How do Profile Privacy and Post Privacy work?',
    a: 'Profile Privacy controls who can view your bio, work, location, and timeline posts (Public, Friends, or Private). Post Privacy sets the default audience for your new posts (Public, Friends, or Only Me), and you can also switch audience per post in the composer.',
  },
  {
    id: 'faq-name-lock',
    q: 'Why can I only change my display name once every 60 days?',
    a: 'To protect community authenticity and prevent impersonation, display name changes follow a server-enforced 60-day cooldown. You can still update your username, profile photo, bio, work, and location at any time.',
  },
  {
    id: 'faq-password',
    q: 'How do I change my password securely?',
    a: 'Go to Settings → Security → Change Password. Enter your current password for verification, then choose a new password of at least 6 characters. If you sign in exclusively with Google, manage your password from your Google Account.',
  },
  {
    id: 'faq-calls-messages',
    q: 'Can I stop strangers from messaging or calling me?',
    a: 'Yes. Under Settings → Privacy, set "Who can message me" and "Who can call me" to Friends or Nobody. The restriction is saved to Cloud Firestore and enforced immediately.',
  },
  {
    id: 'faq-delete',
    q: 'What happens when I permanently delete my account?',
    a: 'Deleting your account permanently removes your profile, posts, stories, saved items, settings, login sessions, and authentication credentials from the database. This action cannot be undone.',
  },
];

export function SettingsView({
  currentUser,
  initialSection = 'account',
  userSettings,
  theme,
  language,
  blockedUsers,
  onSetTheme,
  onSettingsUpdated,
  onUserUpdated,
  onBackToMenu,
  onOpenProfile,
  onOpenSecurityCenter,
  securityScore,
  verificationStatus,
  onOpenVerification,
  onVerificationUpdated,
  onLogout,
  onAccountDeleted,
}: SettingsViewProps) {
  const {isVerified, getBadge, refreshBadges} = useVerifiedUsers();
  const [verifyingOwnId, setVerifyingOwnId] = useState(false);
  const t = useMemo(() => getAppStrings(language), [language]);
  const [activeCategory, setActiveCategory] = useState<ActiveCategory>(() =>
    mapInitialCategory(initialSection),
  );
  const [mobileDetailOpen, setMobileDetailOpen] = useState<boolean>(
    () => initialSection !== 'overview',
  );
  const [searchQuery, setSearchQuery] = useState('');

  // Status feedback
  const [banner, setBanner] = useState<{type: 'success' | 'error'; text: string} | null>(null);
  const [savingSettingsKey, setSavingSettingsKey] = useState<string | null>(null);

  // 1. Account — Edit Profile & Account Info
  const [editName, setEditName] = useState(currentUser.name);
  const [editUsername, setEditUsername] = useState(currentUser.username || '');
  const [editBio, setEditBio] = useState(currentUser.bio || '');
  const [editWork, setEditWork] = useState(currentUser.work || '');
  const [editLocation, setEditLocation] = useState(currentUser.location || '');
  const [editAvatar, setEditAvatar] = useState(currentUser.avatar_url || '');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  const [infoEmail, setInfoEmail] = useState(currentUser.email || '');
  const [infoPhone, setInfoPhone] = useState(currentUser.phone || '');
  const [infoDob, setInfoDob] = useState(currentUser.date_of_birth || '');
  const [savingAccountInfo, setSavingAccountInfo] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  // 2. Security — Change Password & Login Activity
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  const [loginSessions, setLoginSessions] = useState<LoginActivityItem[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [sessionBusyId, setSessionBusyId] = useState<string | null>(null);
  const currentSessionId = useMemo(() => getCurrentDeviceSessionId(), []);

  // 3. Privacy — Blocked users busy state
  const [unblockingUid, setUnblockingUid] = useState<string | null>(null);

  // 6. Support — Help Center, Report Problem, Delete Account
  const [openFaqId, setOpenFaqId] = useState<string | null>('faq-privacy');
  const [reportCategory, setReportCategory] = useState<SupportReportCategory>('bug');
  const [reportSubject, setReportSubject] = useState('');
  const [reportDescription, setReportDescription] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [myReports, setMyReports] = useState<SupportReportItem[]>([]);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const nameLock = useMemo(
    () => getNameChangeLockStatus(currentUser.last_name_change_at),
    [currentUser.last_name_change_at],
  );
  const passwordStrength = useMemo(() => getPasswordStrength(newPassword), [newPassword]);

  // Sync external initialSection changes
  useEffect(() => {
    setActiveCategory(mapInitialCategory(initialSection));
    setMobileDetailOpen(initialSection !== 'overview');
  }, [initialSection]);

  // Keep form synced when currentUser updates from Firestore
  useEffect(() => {
    setEditName(currentUser.name);
    setEditUsername(currentUser.username || '');
    setEditBio(currentUser.bio || '');
    setEditWork(currentUser.work || '');
    setEditLocation(currentUser.location || '');
    setEditAvatar(currentUser.avatar_url || '');
    setInfoEmail(currentUser.email || '');
    setInfoPhone(currentUser.phone || '');
    setInfoDob(currentUser.date_of_birth || '');
  }, [
    currentUser.name,
    currentUser.username,
    currentUser.bio,
    currentUser.work,
    currentUser.location,
    currentUser.avatar_url,
    currentUser.email,
    currentUser.phone,
    currentUser.date_of_birth,
  ]);

  // Real-time Firestore subscriptions for Login Activity & Support Reports
  useEffect(() => {
    const uid = currentUser.uid;
    if (!uid) return;
    setLoadingSessions(true);
    const unsubSessions = subscribeLoginActivityPermanent(uid, (sessions) => {
      setLoginSessions(sessions);
      setLoadingSessions(false);
    });
    const unsubReports = subscribeMySupportReportsPermanent(uid, setMyReports);
    return () => {
      unsubSessions();
      unsubReports();
    };
  }, [currentUser.uid]);

  function showNotice(type: 'success' | 'error', text: string) {
    setBanner({type, text});
  }

  // Persist any partial update to Firestore `users/{uid}/private/settings` + `users/{uid}`
  async function persistSettingsPatch(
    key: string,
    patch: Partial<FirestoreUserSettings>,
    successMsg?: string,
  ) {
    const uid = currentUser.uid;
    if (!uid) return;
    const next: FirestoreUserSettings = {...userSettings, ...patch};

    // Apply theme immediately to DOM before awaiting network so UI feels instant
    if (patch.theme) {
      onSetTheme(patch.theme);
    }
    onSettingsUpdated(next);

    setSavingSettingsKey(key);
    setBanner(null);
    try {
      const saved = await saveUserSettingsPermanent(uid, next);
      onSettingsUpdated(saved);
      showNotice('success', successMsg || t.settings.savedToDb);
    } catch (err) {
      showNotice('error', formatFirestoreErrorMessage(err));
    } finally {
      setSavingSettingsKey(null);
    }
  }

  // 1a. Upload profile photo
  async function handlePhotoSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBanner(null);
    setUploadingPhoto(true);
    try {
      const compressed = await compressImageForFirestore(file, 'avatar');
      setEditAvatar(compressed);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Could not process image.');
    } finally {
      setUploadingPhoto(false);
    }
  }

  // 1b. Save Edit Profile (name, username, bio, work, location, profile photo)
  async function handleSaveEditProfile(e: FormEvent) {
    e.preventDefault();
    const fbUser = auth.currentUser;
    if (!fbUser) {
      showNotice('error', 'Please sign in again to save profile changes.');
      return;
    }

    const cleanUsername = editUsername
      .trim()
      .replace(/^@+/, '')
      .replace(/[^a-zA-Z0-9._]/g, '');
    if (cleanUsername && (cleanUsername.length < 3 || cleanUsername.length > 30)) {
      showNotice('error', 'Username must be 3–30 characters (letters, numbers, dots, underscores).');
      return;
    }

    setBanner(null);
    setSavingProfile(true);
    try {
      const targetName = nameLock.isLocked ? currentUser.name : editName.trim();
      const saved = await saveUserProfilePermanent(fbUser, {
        name: targetName,
        username: cleanUsername,
        bio: editBio.trim(),
        work: editWork.trim(),
        location: editLocation.trim(),
        avatar_url: editAvatar.trim(),
        cover_url: currentUser.cover_url || '',
        email: currentUser.email,
        phone: currentUser.phone,
        date_of_birth: currentUser.date_of_birth,
      });
      onUserUpdated({
        ...currentUser,
        ...saved,
        username: cleanUsername,
      });
      showNotice('success', 'Profile saved permanently and updated everywhere.');
    } catch (err) {
      showNotice('error', formatFirestoreErrorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  }

  // 1c. Save Account Info (email, phone, DOB)
  async function handleSaveAccountInfo(e: FormEvent) {
    e.preventDefault();
    const fbUser = auth.currentUser;
    if (!fbUser) {
      showNotice('error', 'Please sign in again to save account info.');
      return;
    }

    const cleanEmail = infoEmail.trim().toLowerCase();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      showNotice('error', 'Please enter a valid email address.');
      return;
    }

    setBanner(null);
    setSavingAccountInfo(true);
    try {
      const saved = await saveUserProfilePermanent(fbUser, {
        name: currentUser.name,
        username: currentUser.username || '',
        bio: currentUser.bio || '',
        work: currentUser.work || '',
        location: currentUser.location || '',
        avatar_url: currentUser.avatar_url || '',
        cover_url: currentUser.cover_url || '',
        email: cleanEmail || null,
        phone: infoPhone.trim() || null,
        date_of_birth: infoDob.trim(),
      });
      onUserUpdated({
        ...currentUser,
        ...saved,
        email: cleanEmail || null,
        phone: infoPhone.trim() || null,
        date_of_birth: infoDob.trim(),
      });
      showNotice('success', 'Account contact information saved to database.');
    } catch (err) {
      showNotice('error', formatFirestoreErrorMessage(err));
    } finally {
      setSavingAccountInfo(false);
    }
  }

  // 2a. Change Password
  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setBanner(null);
    if (!currentPassword) {
      showNotice('error', 'Please enter your current password.');
      return;
    }
    if (newPassword.length < 6) {
      showNotice('error', 'New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      showNotice('error', 'New password and confirmation do not match.');
      return;
    }

    setChangingPassword(true);
    try {
      await changePasswordReal(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showNotice('success', 'Your password has been verified and updated.');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to change password.');
    } finally {
      setChangingPassword(false);
    }
  }

  // 2b. Login Activity actions
  async function handleLogoutSession(session: LoginActivityItem) {
    if (!currentUser.uid) return;
    setSessionBusyId(session.id);
    setBanner(null);
    try {
      if (session.id === currentSessionId) {
        await logoutLoginSessionPermanent(currentUser.uid, session.id);
        onLogout();
        return;
      }
      await logoutLoginSessionPermanent(currentUser.uid, session.id);
      showNotice('success', `Signed out "${session.deviceName}".`);
    } catch (err) {
      showNotice('error', formatFirestoreErrorMessage(err));
    } finally {
      setSessionBusyId(null);
    }
  }

  async function handleRemoveLoggedOutSession(session: LoginActivityItem) {
    if (!currentUser.uid) return;
    setSessionBusyId(session.id);
    try {
      await deleteLoginSessionPermanent(currentUser.uid, session.id);
    } catch (err) {
      showNotice('error', formatFirestoreErrorMessage(err));
    } finally {
      setSessionBusyId(null);
    }
  }

  async function handleLogoutAllOtherDevices() {
    if (!currentUser.uid) return;
    setSessionBusyId('__all__');
    setBanner(null);
    try {
      const count = await logoutAllOtherSessionsPermanent(currentUser.uid, currentSessionId);
      showNotice(
        'success',
        count > 0
          ? `Signed out ${count} other active session${count === 1 ? '' : 's'}.`
          : 'No other active sessions found.',
      );
    } catch (err) {
      showNotice('error', formatFirestoreErrorMessage(err));
    } finally {
      setSessionBusyId(null);
    }
  }

  // 3. Unblock user
  async function handleUnblock(blockedUid: string, blockedName: string) {
    if (!currentUser.uid) return;
    setUnblockingUid(blockedUid);
    setBanner(null);
    try {
      await unblockUserPermanent(currentUser.uid, blockedUid);
      showNotice('success', `Unblocked ${blockedName}.`);
    } catch (err) {
      showNotice('error', formatFirestoreErrorMessage(err));
    } finally {
      setUnblockingUid(null);
    }
  }

  // 6a. Submit Support Report
  async function handleSubmitReport(e: FormEvent) {
    e.preventDefault();
    setBanner(null);
    setSubmittingReport(true);
    try {
      await submitSupportReportPermanent(currentUser, {
        category: reportCategory,
        subject: reportSubject,
        description: reportDescription,
      });
      setReportSubject('');
      setReportDescription('');
      showNotice('success', 'Problem report saved to Cloud Firestore. Our team will review it.');
    } catch (err) {
      showNotice('error', formatFirestoreErrorMessage(err));
    } finally {
      setSubmittingReport(false);
    }
  }

  // 6b. Permanently Delete Account
  async function handleConfirmDeleteAccount(e: FormEvent) {
    e.preventDefault();
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') return;
    const fbUser = auth.currentUser;
    if (!fbUser) {
      showNotice('error', 'Session expired. Please sign in again.');
      return;
    }

    setDeletingAccount(true);
    setBanner(null);
    try {
      // Remove from local Switch Account vault first
      const vault = await listVaultAccounts().catch(() => []);
      for (const acc of vault) {
        if (
          (acc.firebaseUid && acc.firebaseUid === fbUser.uid) ||
          (currentUser.email && acc.email?.toLowerCase() === currentUser.email.toLowerCase()) ||
          acc.userId === currentUser.id
        ) {
          await removeVaultAccount(acc.id).catch(() => {});
        }
      }

      await deleteUserAccountDataPermanent(fbUser);
      setDeleteModalOpen(false);
      onAccountDeleted();
    } catch (err) {
      setDeletingAccount(false);
      showNotice('error', formatFirestoreErrorMessage(err));
    }
  }

  // Category Definitions
  const categories = useMemo(
    () => [
      {
        id: 'account' as ActiveCategory,
        label: t.settings.categories.account,
        desc: t.settings.categories.accountDesc,
        icon: User,
        iconBg: 'bg-[#EFF6FF] dark:bg-[#1E3A8A]/35 text-[#1877F2] dark:text-[#60A5FA]',
      },
      {
        id: 'security' as ActiveCategory,
        label: t.settings.categories.security,
        desc: t.settings.categories.securityDesc,
        icon: KeyRound,
        iconBg: 'bg-[#ECFDF5] dark:bg-[#064E3B]/35 text-[#059669] dark:text-[#34D399]',
      },
      {
        id: 'privacy' as ActiveCategory,
        label: t.settings.categories.privacy,
        desc: t.settings.categories.privacyDesc,
        icon: Shield,
        iconBg: 'bg-[#F5F3FF] dark:bg-[#4C1D95]/35 text-[#7C3AED] dark:text-[#A78BFA]',
      },
      {
        id: 'notifications' as ActiveCategory,
        label: t.settings.categories.notifications,
        desc: t.settings.categories.notificationsDesc,
        icon: Bell,
        iconBg: 'bg-[#FFF7ED] dark:bg-[#7C2D12]/35 text-[#EA580C] dark:text-[#FB923C]',
      },
      {
        id: 'appearance' as ActiveCategory,
        label: t.settings.categories.appearance,
        desc: t.settings.categories.appearanceDesc,
        icon: Palette,
        iconBg: 'bg-[#ECFEFF] dark:bg-[#164E63]/35 text-[#0891B2] dark:text-[#22D3EE]',
      },
      {
        id: 'support' as ActiveCategory,
        label: t.settings.categories.support,
        desc: t.settings.categories.supportDesc,
        icon: LifeBuoy,
        iconBg: 'bg-[#FEF2F2] dark:bg-[#7F1D1D]/35 text-[#DC2626] dark:text-[#F87171]',
      },
    ],
    [t],
  );

  // Full searchable index across all settings
  const searchIndex = useMemo<SearchableSettingEntry[]>(
    () => [
      {
        id: 'blue-verification',
        category: 'account',
        title: 'Blue Verification & Verify My ID',
        subtitle: 'Facebook-style blue tick, Request Verification, or verify directly as Owner/Admin',
        keywords: 'verify verification blue tick badge nid passport selfie owner admin verified account',
      },
      {
        id: 'edit-profile',
        category: 'account',
        title: t.settings.account.editProfileTitle,
        subtitle: 'Name, @username, bio, profile photo, work, location',
        keywords: 'account profile edit name username bio photo avatar picture work location',
      },
      {
        id: 'account-info',
        category: 'account',
        title: t.settings.account.accountInfoTitle,
        subtitle: 'Email address, phone number, date of birth',
        keywords: 'account info email phone contact birthday dob personal details',
      },
      {
        id: 'change-password',
        category: 'security',
        title: t.settings.security.changePasswordTitle,
        subtitle: 'Verify current password and update to a new password',
        keywords: 'security password change reset update current old new',
      },
      {
        id: 'login-activity',
        category: 'security',
        title: t.settings.security.loginActivityTitle,
        subtitle: 'Active devices, browsers, sessions, log out remotely',
        keywords: 'security login activity devices sessions browser active logout',
      },
      {
        id: 'profile-privacy',
        category: 'privacy',
        title: t.settings.privacy.profilePrivacy,
        subtitle: 'Public, Friends, or Private profile visibility',
        keywords: 'privacy profile visibility public friends private lock',
      },
      {
        id: 'post-privacy',
        category: 'privacy',
        title: t.settings.privacy.postPrivacy,
        subtitle: 'Public, Friends, or Only Me default post audience',
        keywords: 'privacy post audience public friends only me',
      },
      {
        id: 'message-call-privacy',
        category: 'privacy',
        title: `${t.settings.privacy.whoCanMessage} & ${t.settings.privacy.whoCanCall}`,
        subtitle: 'Everyone, Friends, or Nobody for messages and calls',
        keywords: 'privacy message chat call audio video everyone friends nobody online active status',
      },
      {
        id: 'blocked-people',
        category: 'privacy',
        title: t.settings.privacy.blockedPeople,
        subtitle: `${blockedUsers.length} blocked accounts`,
        keywords: 'privacy block unblock blocked users people',
      },
      {
        id: 'notifications-all',
        category: 'notifications',
        title: t.settings.notifications.title,
        subtitle: 'Like, Comment, Follow, Message, and Call alerts',
        keywords: 'notifications alerts like comment follow message call ring toggle mute',
      },
      {
        id: 'dark-light-mode',
        category: 'appearance',
        title: t.settings.appearance.themeTitle,
        subtitle: 'Switch instantly between Dark Mode and Light Mode',
        keywords: 'appearance theme dark mode light mode night color display',
      },
      {
        id: 'language',
        category: 'appearance',
        title: t.settings.appearance.languageTitle,
        subtitle: 'English or বাংলা (Bangla)',
        keywords: 'appearance language bangla bengali english bhasha ভাষা বাংলা',
      },
      {
        id: 'help-report',
        category: 'support',
        title: `${t.settings.support.helpCenterTitle} & ${t.settings.support.reportTitle}`,
        subtitle: 'FAQs, submit a bug report, view submitted tickets',
        keywords: 'support help center faq report problem bug issue feedback ticket',
      },
      {
        id: 'logout-delete',
        category: 'support',
        title: `${t.settings.support.logoutBtn} / ${t.settings.support.deleteBtn}`,
        subtitle: 'Sign out or permanently delete account from database',
        keywords: 'support logout sign out delete account remove permanently danger',
      },
    ],
    [t, blockedUsers.length],
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return searchIndex.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q),
    );
  }, [searchQuery, searchIndex]);

  function selectCategory(cat: ActiveCategory) {
    setActiveCategory(cat);
    setMobileDetailOpen(true);
    setSearchQuery('');
    setBanner(null);
  }

  const activeCategoryMeta = categories.find((c) => c.id === activeCategory) || categories[0];
  const otherActiveSessionsCount = loginSessions.filter(
    (s) => s.id !== currentSessionId && s.status === 'active',
  ).length;

  return (
    <div className="space-y-4 pb-6">
      {/* Top Header + Search Bar */}
      <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (mobileDetailOpen && window.innerWidth < 768) {
                  setMobileDetailOpen(false);
                } else {
                  onBackToMenu();
                }
              }}
              aria-label="Back"
              className="w-9 h-9 rounded-full bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342] text-[#0F172A] dark:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight text-[#0F172A] dark:text-white truncate">
                {t.settings.title}
              </h1>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] truncate">
                {t.settings.subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenProfile}
            className="hidden sm:inline-flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342] transition-colors shrink-0 cursor-pointer"
          >
            <Avatar src={currentUser.avatar_url} name={currentUser.name} size="xs" />
            <span className="text-xs font-semibold text-[#0F172A] dark:text-white max-w-[120px] truncate">
              {currentUser.name}
            </span>
          </button>
        </div>

        {/* Live Search in Settings */}
        <div className="relative">
          <Search className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.settings.searchPlaceholder}
            aria-label="Search settings"
            className="w-full h-11 pl-10 pr-10 rounded-xl bg-[#F4F6F9] dark:bg-[#0E1014] border border-[#E5E8EE] dark:border-[#252A34] text-sm text-[#0F172A] dark:text-white placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-[#64748B] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Instant Search Results Dropdown */}
        {searchQuery.trim() && (
          <div className="rounded-xl border border-[#E5E8EE] dark:border-[#252A34] bg-[#F8FAFC] dark:bg-[#0E1014] divide-y divide-[#E5E8EE] dark:divide-[#252A34] overflow-hidden">
            {searchResults.length === 0 ? (
              <div className="px-4 py-5 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                No settings match &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              searchResults.map((hit) => {
                const catMeta = categories.find((c) => c.id === hit.category)!;
                const Icon = catMeta.icon;
                return (
                  <button
                    key={hit.id}
                    type="button"
                    onClick={() => selectCategory(hit.category)}
                    className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-white dark:hover:bg-[#16191F] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${catMeta.iconBg}`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0F172A] dark:text-white truncate">
                          {hit.title}
                        </p>
                        <p className="text-xs text-[#64748B] dark:text-[#94A3B8] truncate">
                          {hit.subtitle}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          role={banner.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs sm:text-sm font-medium ${
            banner.type === 'success'
              ? 'bg-[#ECFDF5] dark:bg-[#0F2E22] border-[#A7F3D0] dark:border-[#166534] text-[#065F46] dark:text-[#A7F3D0]'
              : 'bg-[#FEF2F2] dark:bg-[#3B181A] border-[#FECACA] dark:border-[#7F1D1D] text-[#B91C1C] dark:text-[#FCA5A5]'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A34A] dark:text-[#4ADE80]" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Dismiss message"
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 2-Column Facebook/Meta Settings Workspace */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
        {/* Left Category Navigation */}
        <aside
          className={`md:col-span-4 bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-2 space-y-1 ${
            mobileDetailOpen ? 'hidden md:block' : 'block'
          }`}
        >
          {categories.map((cat) => {
            const Icon = cat.icon;
            const isActive = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => selectCategory(cat.id)}
                className={`w-full px-3 py-3 rounded-xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#EFF6FF] dark:bg-[#1E3A8A]/25 text-[#1877F2] dark:text-[#60A5FA]'
                    : 'hover:bg-[#F4F6F9] dark:hover:bg-[#1E222B] text-[#0F172A] dark:text-[#E2E8F0]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${cat.iconBg}`}
                  >
                    <Icon className="w-[18px] h-[18px]" />
                  </span>
                  <div className="min-w-0">
                    <p
                      className={`text-sm font-display font-semibold truncate ${
                        isActive
                          ? 'text-[#1877F2] dark:text-[#60A5FA]'
                          : 'text-[#0F172A] dark:text-white'
                      }`}
                    >
                      {cat.label}
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate">
                      {cat.desc}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0 md:hidden" />
              </button>
            );
          })}
        </aside>

        {/* Right Detail Workspace */}
        <section
          className={`md:col-span-8 space-y-4 ${
            mobileDetailOpen ? 'block' : 'hidden md:block'
          }`}
        >
          {/* Mobile Breadcrumb to switch category */}
          <div className="md:hidden flex items-center justify-between bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-xl px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => setMobileDetailOpen(false)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1877F2] dark:text-[#60A5FA] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>All Categories</span>
            </button>
            <span className="text-xs font-semibold text-[#0F172A] dark:text-white">
              {activeCategoryMeta.label}
            </span>
          </div>

          {/* ============================================================== */}
          {/* 1. ACCOUNT: Edit Profile + Account Info                         */}
          {/* ============================================================== */}
          {activeCategory === 'account' && (
            <div className="space-y-4">
              {/* Facebook-Style Blue Verification & Owner "Verify My ID" Card */}
              {(() => {
                const ownVerified =
                  Boolean(verificationStatus?.isVerified) ||
                  isVerified(currentUser.uid, currentUser.id);
                const ownBadge =
                  verificationStatus?.badge || getBadge(currentUser.uid, currentUser.id);
                const canOwnerDirectVerify = Boolean(
                  !ownVerified &&
                    (verificationStatus?.isAdmin || verificationStatus?.canClaimOwner),
                );

                return (
                  <section className="bg-white dark:bg-[#16191F] border border-[#BFDBFE] dark:border-[#1E3A8A] rounded-2xl p-5 sm:p-6 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-start gap-3.5 min-w-0">
                        <span className="w-11 h-11 rounded-xl bg-[#EFF6FF] dark:bg-[#1E3A8A]/45 flex items-center justify-center shrink-0">
                          <VerifiedBadge size="lg" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h2 className="text-base sm:text-lg font-display font-bold text-[#0F172A] dark:text-white">
                              {ownVerified ? 'Verified Account' : 'Blue Verification'}
                            </h2>
                            {ownVerified && <VerifiedBadge size="sm" />}
                          </div>
                          <p className="text-xs sm:text-sm text-[#475569] dark:text-[#94A3B8] mt-0.5">
                            {ownVerified
                              ? `Your Facebook-style blue verified badge is active everywhere (${ownBadge?.category || 'Public Figure'}).`
                              : canOwnerDirectVerify
                                ? 'Owner/Admin access detected. Verify your own ID directly with one click or review user verification requests.'
                                : verificationStatus?.latestRequest?.status === 'pending'
                                  ? 'Your verification request is currently under admin review.'
                                  : 'Apply for an official Facebook-style blue verified badge with NID/Passport and Live Selfie.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {canOwnerDirectVerify && (
                          <button
                            type="button"
                            disabled={verifyingOwnId}
                            onClick={async () => {
                              setBanner(null);
                              setVerifyingOwnId(true);
                              try {
                                await verifyMyselfAsOwnerApi({
                                  fullName: currentUser.name,
                                  category: 'Public Figure',
                                  numericId: currentUser.id,
                                });
                                await refreshBadges();
                                await onVerificationUpdated?.();
                                setBanner({
                                  type: 'success',
                                  text: 'Your ID is now Blue Verified! Your blue tick is live across Profile, Posts, Comments, Search, and Chat.',
                                });
                              } catch (err) {
                                setBanner({
                                  type: 'error',
                                  text:
                                    err instanceof Error
                                      ? err.message
                                      : 'Could not verify your ID right now.',
                                });
                              } finally {
                                setVerifyingOwnId(false);
                              }
                            }}
                            className="inline-flex items-center justify-center gap-2 px-4 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs sm:text-sm font-semibold whitespace-nowrap disabled:opacity-60 transition-colors cursor-pointer"
                          >
                            {verifyingOwnId ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <VerifiedBadge size="sm" />
                            )}
                            <span>{verifyingOwnId ? 'Verifying...' : 'Verify My ID'}</span>
                          </button>
                        )}

                        {onOpenVerification && (
                          <button
                            type="button"
                            onClick={() => onOpenVerification('request')}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 h-10 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342] text-xs font-semibold text-[#0F172A] dark:text-white whitespace-nowrap transition-colors cursor-pointer"
                          >
                            <span>{ownVerified ? 'Verification Details' : 'Request Verification'}</span>
                          </button>
                        )}

                        {onOpenVerification && verificationStatus?.isAdmin && (
                          <button
                            type="button"
                            onClick={() => onOpenVerification('admin')}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 h-10 rounded-xl bg-[#EFF6FF] dark:bg-[#1E3A8A]/45 border border-[#BFDBFE] dark:border-[#1E40AF] text-xs font-semibold text-[#1877F2] dark:text-[#60A5FA] hover:bg-[#DBEAFE] dark:hover:bg-[#1E3A8A]/70 whitespace-nowrap transition-colors cursor-pointer"
                          >
                            <span>Admin Panel</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </section>
                );
              })()}

              {/* Edit Profile Card */}
              <form
                onSubmit={handleSaveEditProfile}
                className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-5"
              >
                <div>
                  <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                    {t.settings.account.editProfileTitle}
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    {t.settings.account.editProfileDesc}
                  </p>
                </div>

                {/* Profile Photo Upload Row */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E5E8EE] dark:border-[#252A34]">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <Avatar src={editAvatar} name={editName || currentUser.name} size="lg" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                        {t.settings.account.profilePhoto}
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                        JPG, PNG, or WEBP — synced across feed, posts, and chats
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0">
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handlePhotoSelected}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingPhoto}
                      onClick={() => photoInputRef.current?.click()}
                      className="inline-flex items-center gap-2 px-4 h-10 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342] text-xs font-semibold text-[#0F172A] dark:text-white transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {uploadingPhoto ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Camera className="w-4 h-4" />
                      )}
                      <span>{uploadingPhoto ? 'Uploading...' : t.settings.account.uploadPhoto}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Full Name (respects 60-day Name Lock) */}
                  <div>
                    <label
                      htmlFor="settings-name"
                      className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5"
                    >
                      {t.settings.account.fullName}
                    </label>
                    <input
                      id="settings-name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={60}
                      disabled={nameLock.isLocked}
                      value={nameLock.isLocked ? currentUser.name : editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full h-10 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2] disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                    {nameLock.isLocked ? (
                      <p className="mt-1.5 text-[11px] text-[#B45309] dark:text-[#FCD34D]">
                        Name locked for {nameLock.remainingDays} days (unlocks {nameLock.unlockDateLabel}).
                      </p>
                    ) : (
                      <p className="mt-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        60-day cooldown applies after changing your display name.
                      </p>
                    )}
                  </div>

                  {/* Username */}
                  <div>
                    <label
                      htmlFor="settings-username"
                      className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5"
                    >
                      {t.settings.account.username}
                    </label>
                    <div className="relative">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-[#64748B] dark:text-[#94A3B8]">
                        @
                      </span>
                      <input
                        id="settings-username"
                        type="text"
                        maxLength={30}
                        value={editUsername}
                        onChange={(e) =>
                          setEditUsername(e.target.value.replace(/[^a-zA-Z0-9._]/g, ''))
                        }
                        placeholder="yourname"
                        className="w-full h-10 pl-8 pr-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      {t.settings.account.usernameHint}
                    </p>
                  </div>
                </div>

                {/* Bio */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="settings-bio"
                      className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]"
                    >
                      {t.settings.account.bio}
                    </label>
                    <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                      {editBio.length}/320
                    </span>
                  </div>
                  <textarea
                    id="settings-bio"
                    rows={3}
                    maxLength={320}
                    value={editBio}
                    onChange={(e) => setEditBio(e.target.value)}
                    placeholder="Write a short bio about yourself..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2] resize-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="settings-work"
                      className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5"
                    >
                      {t.settings.account.work}
                    </label>
                    <input
                      id="settings-work"
                      type="text"
                      maxLength={100}
                      value={editWork}
                      onChange={(e) => setEditWork(e.target.value)}
                      placeholder="Software Engineer, Student..."
                      className="w-full h-10 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="settings-location"
                      className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5"
                    >
                      {t.settings.account.location}
                    </label>
                    <input
                      id="settings-location"
                      type="text"
                      maxLength={80}
                      value={editLocation}
                      onChange={(e) => setEditLocation(e.target.value)}
                      placeholder="Dhaka, Bangladesh"
                      className="w-full h-10 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={savingProfile || uploadingPhoto}
                    className="inline-flex items-center gap-2 px-5 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {savingProfile && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {savingProfile ? t.settings.account.saving : t.settings.account.saveProfile}
                    </span>
                  </button>
                </div>
              </form>

              {/* Account Info Card (Email, Phone, DOB) */}
              <form
                onSubmit={handleSaveAccountInfo}
                className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                      {t.settings.account.accountInfoTitle}
                    </h2>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                      {t.settings.account.accountInfoDesc}
                    </p>
                  </div>
                  <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums shrink-0">
                    {t.settings.account.memberSince}{' '}
                    {new Date(currentUser.created_at).toLocaleDateString(undefined, {
                      month: 'short',
                      year: 'numeric',
                    })}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="settings-email"
                      className="flex items-center gap-1.5 text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5"
                    >
                      <Mail className="w-3.5 h-3.5 text-[#64748B]" />
                      <span>{t.settings.account.emailLabel}</span>
                    </label>
                    <input
                      id="settings-email"
                      type="email"
                      maxLength={120}
                      value={infoEmail}
                      onChange={(e) => setInfoEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full h-10 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="settings-phone"
                      className="flex items-center gap-1.5 text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5"
                    >
                      <Phone className="w-3.5 h-3.5 text-[#64748B]" />
                      <span>{t.settings.account.phoneLabel}</span>
                    </label>
                    <input
                      id="settings-phone"
                      type="tel"
                      maxLength={24}
                      value={infoPhone}
                      onChange={(e) => setInfoPhone(e.target.value)}
                      placeholder="+8801XXXXXXXXX"
                      className="w-full h-10 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                    />
                  </div>
                </div>

                <div className="max-w-xs">
                  <label
                    htmlFor="settings-dob"
                    className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5"
                  >
                    {t.settings.account.dobLabel}
                  </label>
                  <input
                    id="settings-dob"
                    type="date"
                    value={infoDob}
                    onChange={(e) => setInfoDob(e.target.value)}
                    className="w-full h-10 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={savingAccountInfo}
                    className="inline-flex items-center gap-2 px-5 h-10 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {savingAccountInfo && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {savingAccountInfo
                        ? t.settings.account.saving
                        : t.settings.account.saveAccountInfo}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ============================================================== */}
          {/* 2. SECURITY: Change Password + Login Activity                   */}
          {/* ============================================================== */}
          {activeCategory === 'security' && (
            <div className="space-y-4">
              {onOpenSecurityCenter && (
                <div className="bg-[#ECFDF5] dark:bg-[#052E16]/45 border border-[#A7F3D0] dark:border-[#166534] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <span className="w-10 h-10 rounded-xl bg-[#16A34A] text-white flex items-center justify-center shrink-0">
                      <Shield className="w-5 h-5" />
                    </span>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-base font-display font-bold text-[#065F46] dark:text-[#DCFCE7]">
                          Bank-Level Security Center
                        </h2>
                        {typeof securityScore === 'number' && (
                          <span className="text-xs font-bold tabular-nums text-[#047857] dark:text-[#4ADE80]">
                            · {securityScore}% Safe
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#047857] dark:text-[#86EFAC] mt-0.5 leading-relaxed">
                        Manage 2FA (Authenticator, SMS, Email), 10 Recovery Codes, Login Alerts, Biometric &amp; PIN App Lock, Trusted Devices, Privacy Lock, and full Security History.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenSecurityCenter}
                    className="inline-flex items-center justify-center gap-2 px-4 h-10 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Open Security Center</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Change Password */}
              <form
                onSubmit={handleChangePassword}
                className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-4"
              >
                <div>
                  <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                    {t.settings.security.changePasswordTitle}
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    {t.settings.security.changePasswordDesc}
                  </p>
                </div>

                <div className="space-y-3.5 max-w-md">
                  <div>
                    <label
                      htmlFor="pw-current"
                      className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5"
                    >
                      {t.settings.security.currentPassword}
                    </label>
                    <div className="relative">
                      <input
                        id="pw-current"
                        type={showCurrentPw ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        className="w-full h-10 pl-3.5 pr-10 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCurrentPw((p) => !p)}
                        aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] cursor-pointer"
                      >
                        {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="pw-new"
                      className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5"
                    >
                      {t.settings.security.newPassword}
                    </label>
                    <div className="relative">
                      <input
                        id="pw-new"
                        type={showNewPw ? 'text' : 'password'}
                        required
                        minLength={6}
                        maxLength={128}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full h-10 pl-3.5 pr-10 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPw((p) => !p)}
                        aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] cursor-pointer"
                      >
                        {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {newPassword && (
                      <div className="mt-2 space-y-1">
                        <div className="grid grid-cols-4 gap-1">
                          {[1, 2, 3, 4].map((step) => (
                            <div
                              key={step}
                              className={`h-1 rounded-full transition-colors ${
                                passwordStrength.score >= step
                                  ? passwordStrength.colorClass
                                  : 'bg-[#E2E8F0] dark:bg-[#252A34]'
                              }`}
                            />
                          ))}
                        </div>
                        <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          Password strength: <strong className="text-[#0F172A] dark:text-white">{passwordStrength.label}</strong>
                        </p>
                      </div>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="pw-confirm"
                      className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5"
                    >
                      {t.settings.security.confirmPassword}
                    </label>
                    <input
                      id="pw-confirm"
                      type={showNewPw ? 'text' : 'password'}
                      required
                      minLength={6}
                      maxLength={128}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full h-10 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                    />
                  </div>
                </div>

                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={changingPassword}
                    className="inline-flex items-center gap-2 px-5 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {changingPassword && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {changingPassword ? 'Verifying...' : t.settings.security.updatePassword}
                    </span>
                  </button>
                </div>
              </form>

              {/* Login Activity Card */}
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                      {t.settings.security.loginActivityTitle}
                    </h2>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                      {t.settings.security.loginActivityDesc}
                    </p>
                  </div>
                  {otherActiveSessionsCount > 0 && (
                    <button
                      type="button"
                      disabled={sessionBusyId === '__all__'}
                      onClick={handleLogoutAllOtherDevices}
                      className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl border border-[#FECACA] dark:border-[#7F1D1D] text-xs font-semibold text-[#DC2626] dark:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#3B181A] transition-colors shrink-0 cursor-pointer"
                    >
                      {sessionBusyId === '__all__' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{t.settings.security.logOutOthers}</span>
                    </button>
                  )}
                </div>

                {loadingSessions ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#64748B]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading login sessions...</span>
                  </div>
                ) : loginSessions.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-4">
                    {t.settings.security.noSessions}
                  </p>
                ) : (
                  <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34] border-t border-[#E5E8EE] dark:border-[#252A34]">
                    {loginSessions.map((sess) => {
                      const isCurrent = sess.id === currentSessionId;
                      const isMobileOs = /android|iphone|ipad|ios/i.test(sess.os);
                      const busy = sessionBusyId === sess.id;

                      return (
                        <div
                          key={sess.id}
                          className="py-3.5 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <span className="w-9 h-9 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] text-[#475569] dark:text-[#CBD5E1] flex items-center justify-center shrink-0 mt-0.5">
                              {isMobileOs ? (
                                <Smartphone className="w-4 h-4" />
                              ) : (
                                <Laptop className="w-4 h-4" />
                              )}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="text-sm font-semibold text-[#0F172A] dark:text-white truncate">
                                  {sess.deviceName}
                                </p>
                                {isCurrent && (
                                  <span className="text-[11px] font-semibold text-[#16A34A] dark:text-[#4ADE80]">
                                    • {t.settings.security.thisDevice}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5 tabular-nums">
                                {sess.status === 'active'
                                  ? t.settings.security.activeNow
                                  : t.settings.security.signedOut}{' '}
                                · {formatRelativeTime(sess.lastActiveAt)} · {sess.authMethod.replace('_', ' ')}
                              </p>
                            </div>
                          </div>

                          <div className="shrink-0">
                            {sess.status === 'active' ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleLogoutSession(sess)}
                                className="px-3 h-8 rounded-lg bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342] text-xs font-semibold text-[#0F172A] dark:text-white disabled:opacity-50 cursor-pointer"
                              >
                                {busy ? '...' : t.settings.security.logOutSession}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRemoveLoggedOutSession(sess)}
                                aria-label="Remove session record"
                                className="p-1.5 rounded-lg text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEF2F2] dark:hover:bg-[#3B181A] cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* 3. PRIVACY: Profile, Post, Message, Call, Online Status, Blocks */}
          {/* ============================================================== */}
          {activeCategory === 'privacy' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-5">
                <div>
                  <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                    {t.settings.privacy.title}
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    {t.settings.privacy.desc}
                  </p>
                </div>

                <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
                  {/* Profile Privacy */}
                  <div className="py-4 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F172A] dark:text-white flex items-center gap-2">
                        <Lock className="w-4 h-4 text-[#1877F2]" />
                        <span>{t.settings.privacy.profilePrivacy}</span>
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                        {t.settings.privacy.profilePrivacyDesc}
                      </p>
                    </div>
                    <select
                      aria-label={t.settings.privacy.profilePrivacy}
                      disabled={savingSettingsKey === 'profilePrivacy'}
                      value={userSettings.profilePrivacy}
                      onChange={(e) =>
                        void persistSettingsPatch('profilePrivacy', {
                          profilePrivacy: e.target.value as ProfilePrivacyLevel,
                        })
                      }
                      className="h-10 px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm font-medium text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2] sm:w-44 shrink-0 cursor-pointer"
                    >
                      <option value="public">{t.settings.privacy.options.public}</option>
                      <option value="friends">{t.settings.privacy.options.friends}</option>
                      <option value="private">{t.settings.privacy.options.private}</option>
                    </select>
                  </div>

                  {/* Post Privacy */}
                  <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F172A] dark:text-white flex items-center gap-2">
                        <Globe className="w-4 h-4 text-[#1877F2]" />
                        <span>{t.settings.privacy.postPrivacy}</span>
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                        {t.settings.privacy.postPrivacyDesc}
                      </p>
                    </div>
                    <select
                      aria-label={t.settings.privacy.postPrivacy}
                      disabled={savingSettingsKey === 'postPrivacy'}
                      value={userSettings.postPrivacy}
                      onChange={(e) =>
                        void persistSettingsPatch('postPrivacy', {
                          postPrivacy: e.target.value as PostPrivacyLevel,
                        })
                      }
                      className="h-10 px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm font-medium text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2] sm:w-44 shrink-0 cursor-pointer"
                    >
                      <option value="public">{t.settings.privacy.options.public}</option>
                      <option value="friends">{t.settings.privacy.options.friends}</option>
                      <option value="only_me">{t.settings.privacy.options.only_me}</option>
                    </select>
                  </div>

                  {/* Who can message me */}
                  <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F172A] dark:text-white flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 text-[#1877F2]" />
                        <span>{t.settings.privacy.whoCanMessage}</span>
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                        {t.settings.privacy.whoCanMessageDesc}
                      </p>
                    </div>
                    <select
                      aria-label={t.settings.privacy.whoCanMessage}
                      disabled={savingSettingsKey === 'messagePrivacy'}
                      value={userSettings.messagePrivacy}
                      onChange={(e) =>
                        void persistSettingsPatch('messagePrivacy', {
                          messagePrivacy: e.target.value as ContactPrivacyLevel,
                        })
                      }
                      className="h-10 px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm font-medium text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2] sm:w-44 shrink-0 cursor-pointer"
                    >
                      <option value="everyone">{t.settings.privacy.options.everyone}</option>
                      <option value="friends">{t.settings.privacy.options.friends}</option>
                      <option value="nobody">{t.settings.privacy.options.nobody}</option>
                    </select>
                  </div>

                  {/* Who can call me */}
                  <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F172A] dark:text-white flex items-center gap-2">
                        <Phone className="w-4 h-4 text-[#1877F2]" />
                        <span>{t.settings.privacy.whoCanCall}</span>
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                        {t.settings.privacy.whoCanCallDesc}
                      </p>
                    </div>
                    <select
                      aria-label={t.settings.privacy.whoCanCall}
                      disabled={savingSettingsKey === 'callPrivacy'}
                      value={userSettings.callPrivacy}
                      onChange={(e) =>
                        void persistSettingsPatch('callPrivacy', {
                          callPrivacy: e.target.value as ContactPrivacyLevel,
                        })
                      }
                      className="h-10 px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm font-medium text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2] sm:w-44 shrink-0 cursor-pointer"
                    >
                      <option value="everyone">{t.settings.privacy.options.everyone}</option>
                      <option value="friends">{t.settings.privacy.options.friends}</option>
                      <option value="nobody">{t.settings.privacy.options.nobody}</option>
                    </select>
                  </div>

                  {/* Active Status Toggle */}
                  <div className="py-4 last:pb-0 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                        {t.settings.privacy.onlineStatus}
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                        {t.settings.privacy.onlineStatusDesc}
                      </p>
                    </div>
                    <SwitchControl
                      checked={userSettings.showOnlineStatus}
                      disabled={savingSettingsKey === 'showOnlineStatus'}
                      label={t.settings.privacy.onlineStatus}
                      onChange={(val) =>
                        void persistSettingsPatch('showOnlineStatus', {showOnlineStatus: val})
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Blocked Accounts Card */}
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-4">
                <div>
                  <h3 className="text-base font-display font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                    <UserX className="w-4 h-4 text-[#DC2626]" />
                    <span>
                      {t.settings.privacy.blockedPeople} ({blockedUsers.length})
                    </span>
                  </h3>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    {t.settings.privacy.blockedPeopleDesc}
                  </p>
                </div>

                {blockedUsers.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-2">
                    {t.settings.privacy.noBlocked}
                  </p>
                ) : (
                  <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34] border-t border-[#E5E8EE] dark:border-[#252A34]">
                    {blockedUsers.map((b) => (
                      <div key={b.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar src={b.blockedAvatar} name={b.blockedName} size="sm" />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#0F172A] dark:text-white truncate">
                              {b.blockedName}
                            </p>
                            <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                              Blocked {formatRelativeTime(b.createdAt)}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={unblockingUid === b.blockedUid}
                          onClick={() => handleUnblock(b.blockedUid, b.blockedName)}
                          className="px-3.5 h-8 rounded-lg bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342] text-xs font-semibold text-[#0F172A] dark:text-white disabled:opacity-50 cursor-pointer"
                        >
                          {unblockingUid === b.blockedUid ? '...' : t.settings.privacy.unblock}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* 4. NOTIFICATIONS: Like, Comment, Follow, Message, Call          */}
          {/* ============================================================== */}
          {activeCategory === 'notifications' && (
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-5">
              <div>
                <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                  {t.settings.notifications.title}
                </h2>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                  {t.settings.notifications.desc}
                </p>
              </div>

              <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
                {(
                  [
                    {
                      key: 'notifyLike' as const,
                      title: t.settings.notifications.like,
                      desc: t.settings.notifications.likeDesc,
                    },
                    {
                      key: 'notifyComment' as const,
                      title: t.settings.notifications.comment,
                      desc: t.settings.notifications.commentDesc,
                    },
                    {
                      key: 'notifyFollow' as const,
                      title: t.settings.notifications.follow,
                      desc: t.settings.notifications.followDesc,
                    },
                    {
                      key: 'notifyMessage' as const,
                      title: t.settings.notifications.message,
                      desc: t.settings.notifications.messageDesc,
                    },
                    {
                      key: 'notifyCall' as const,
                      title: t.settings.notifications.call,
                      desc: t.settings.notifications.callDesc,
                    },
                  ] as const
                ).map((item) => (
                  <div
                    key={item.key}
                    className="py-4 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                        {item.title}
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                        {item.desc}
                      </p>
                    </div>
                    <SwitchControl
                      checked={userSettings[item.key]}
                      disabled={savingSettingsKey === item.key}
                      label={item.title}
                      onChange={(val) =>
                        void persistSettingsPatch(item.key, {[item.key]: val})
                      }
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* 5. APPEARANCE: Dark/Light Mode + Language (Bangla / English)    */}
          {/* ============================================================== */}
          {activeCategory === 'appearance' && (
            <div className="space-y-4">
              {/* Theme Switcher */}
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                    {t.settings.appearance.themeTitle}
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    {t.settings.appearance.themeDesc}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={savingSettingsKey === 'theme'}
                    onClick={() =>
                      void persistSettingsPatch('theme', {theme: 'light'}, 'Light Mode enabled and saved.')
                    }
                    className={`p-4 rounded-xl border text-left transition-all flex items-start justify-between gap-3 cursor-pointer ${
                      theme === 'light'
                        ? 'border-[#1877F2] bg-[#EFF6FF] dark:bg-[#1E3A8A]/25'
                        : 'border-[#E5E8EE] dark:border-[#252A34] hover:border-[#CBD5E1] dark:hover:border-[#374151]'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span className="w-9 h-9 rounded-xl bg-[#FEF3C7] text-[#D97706] flex items-center justify-center shrink-0">
                        <Sun className="w-5 h-5" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                          {t.settings.appearance.lightLabel}
                        </p>
                        <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                          {t.settings.appearance.lightDesc}
                        </p>
                      </div>
                    </div>
                    {theme === 'light' && (
                      <Check className="w-5 h-5 text-[#1877F2] shrink-0 mt-0.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={savingSettingsKey === 'theme'}
                    onClick={() =>
                      void persistSettingsPatch('theme', {theme: 'dark'}, 'Dark Mode enabled and saved.')
                    }
                    className={`p-4 rounded-xl border text-left transition-all flex items-start justify-between gap-3 cursor-pointer ${
                      theme === 'dark'
                        ? 'border-[#1877F2] bg-[#EFF6FF] dark:bg-[#1E3A8A]/25'
                        : 'border-[#E5E8EE] dark:border-[#252A34] hover:border-[#CBD5E1] dark:hover:border-[#374151]'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span className="w-9 h-9 rounded-xl bg-[#1E293B] text-[#93C5FD] flex items-center justify-center shrink-0">
                        <Moon className="w-5 h-5" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                          {t.settings.appearance.darkLabel}
                        </p>
                        <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                          {t.settings.appearance.darkDesc}
                        </p>
                      </div>
                    </div>
                    {theme === 'dark' && (
                      <Check className="w-5 h-5 text-[#1877F2] dark:text-[#60A5FA] shrink-0 mt-0.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* Language Switcher (English / Bangla) */}
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                    <Languages className="w-5 h-5 text-[#1877F2]" />
                    <span>{t.settings.appearance.languageTitle}</span>
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    {t.settings.appearance.languageDesc}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      {code: 'en' as AppLanguage, title: 'English', sub: 'Default international UI'},
                      {code: 'bn' as AppLanguage, title: 'বাংলা (Bangla)', sub: 'বাংলা ইন্টারফেস ও সেটিংস'},
                    ] as const
                  ).map((langOption) => {
                    const selected = language === langOption.code;
                    return (
                      <button
                        key={langOption.code}
                        type="button"
                        disabled={savingSettingsKey === 'language'}
                        onClick={() =>
                          void persistSettingsPatch(
                            'language',
                            {language: langOption.code},
                            langOption.code === 'bn'
                              ? 'ভাষা বাংলায় পরিবর্তন ও সেভ করা হয়েছে।'
                              : 'Language changed to English and saved.',
                          )
                        }
                        className={`p-4 rounded-xl border text-left transition-all flex items-center justify-between gap-3 cursor-pointer ${
                          selected
                            ? 'border-[#1877F2] bg-[#EFF6FF] dark:bg-[#1E3A8A]/25'
                            : 'border-[#E5E8EE] dark:border-[#252A34] hover:border-[#CBD5E1] dark:hover:border-[#374151]'
                        }`}
                      >
                        <div>
                          <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                            {langOption.title}
                          </p>
                          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                            {langOption.sub}
                          </p>
                        </div>
                        {selected && (
                          <Check className="w-5 h-5 text-[#1877F2] dark:text-[#60A5FA] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* 6. SUPPORT: Help Center, Report Problem, Logout, Delete Account */}
          {/* ============================================================== */}
          {activeCategory === 'support' && (
            <div className="space-y-4">
              {/* Help Center Accordion */}
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                    <HelpCircle className="w-5 h-5 text-[#1877F2]" />
                    <span>{t.settings.support.helpCenterTitle}</span>
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    {t.settings.support.helpCenterDesc}
                  </p>
                </div>

                <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34] border-t border-[#E5E8EE] dark:border-[#252A34]">
                  {HELP_FAQ_ITEMS.map((faq) => {
                    const isOpen = openFaqId === faq.id;
                    return (
                      <div key={faq.id} className="py-3">
                        <button
                          type="button"
                          onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                          className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
                        >
                          <span className="text-sm font-semibold text-[#0F172A] dark:text-white">
                            {faq.q}
                          </span>
                          {isOpen ? (
                            <ChevronUp className="w-4 h-4 text-[#64748B] shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0" />
                          )}
                        </button>
                        {isOpen && (
                          <p className="mt-2 text-xs sm:text-sm text-[#475569] dark:text-[#94A3B8] leading-relaxed">
                            {faq.a}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Report a Problem (saves to Firestore `supportReports`) */}
              <form
                onSubmit={handleSubmitReport}
                className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-4"
              >
                <div>
                  <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                    <ShieldAlert className="w-5 h-5 text-[#EA580C]" />
                    <span>{t.settings.support.reportTitle}</span>
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    {t.settings.support.reportDesc}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      htmlFor="report-category"
                      className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5"
                    >
                      {t.settings.support.categoryLabel}
                    </label>
                    <select
                      id="report-category"
                      value={reportCategory}
                      onChange={(e) => setReportCategory(e.target.value as SupportReportCategory)}
                      className="w-full h-10 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                    >
                      <option value="bug">Bug / Something isn&apos;t working</option>
                      <option value="account">Account &amp; Login</option>
                      <option value="privacy">Privacy &amp; Safety</option>
                      <option value="chat_calls">Messages &amp; Calls</option>
                      <option value="performance">Speed &amp; Performance</option>
                      <option value="other">Other</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="report-subject"
                      className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5"
                    >
                      {t.settings.support.subjectLabel}
                    </label>
                    <input
                      id="report-subject"
                      type="text"
                      required
                      minLength={2}
                      maxLength={120}
                      value={reportSubject}
                      onChange={(e) => setReportSubject(e.target.value)}
                      placeholder="Short summary of the issue"
                      className="w-full h-10 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="report-desc"
                    className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5"
                  >
                    {t.settings.support.detailsLabel}
                  </label>
                  <textarea
                    id="report-desc"
                    rows={3}
                    required
                    minLength={5}
                    maxLength={1500}
                    value={reportDescription}
                    onChange={(e) => setReportDescription(e.target.value)}
                    placeholder="What happened, and what did you expect to happen?"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1877F2] resize-none"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submittingReport}
                    className="inline-flex items-center gap-2 px-5 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {submittingReport ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    <span>{t.settings.support.submitReport}</span>
                  </button>
                </div>

                {/* User's Submitted Reports History */}
                <div className="pt-4 border-t border-[#E5E8EE] dark:border-[#252A34] space-y-2.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                    {t.settings.support.myReportsTitle} ({myReports.length})
                  </p>
                  {myReports.length === 0 ? (
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      {t.settings.support.noReports}
                    </p>
                  ) : (
                    <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
                      {myReports.map((rpt) => (
                        <div key={rpt.id} className="py-2.5 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#0F172A] dark:text-white truncate">
                              {rpt.subject}
                            </p>
                            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] line-clamp-2 mt-0.5">
                              {rpt.description}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#1877F2] dark:text-[#60A5FA]">
                              {rpt.status}
                            </p>
                            <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                              {formatRelativeTime(rpt.createdAt)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </form>

              {/* Session & Danger Zone: Logout + Delete Account */}
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-4">
                <h2 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                  {t.settings.support.sessionTitle}
                </h2>

                {/* Logout Row */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E5E8EE] dark:border-[#252A34]">
                  <div>
                    <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                      {t.settings.support.logoutBtn}
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                      {t.settings.support.logoutDesc}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="inline-flex items-center justify-center gap-2 px-4 h-10 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342] text-sm font-semibold text-[#0F172A] dark:text-white shrink-0 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{t.settings.support.logoutBtn}</span>
                  </button>
                </div>

                {/* Permanent Account Deletion Row */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <div>
                    <p className="text-sm font-semibold text-[#DC2626] dark:text-[#F87171]">
                      {t.settings.support.deleteTitle}
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5 max-w-md">
                      {t.settings.support.deleteDesc}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteConfirmText('');
                      setDeleteModalOpen(true);
                    }}
                    className="inline-flex items-center justify-center gap-2 px-4 h-10 rounded-xl bg-[#FEF2F2] dark:bg-[#3B181A] hover:bg-[#FEE2E2] dark:hover:bg-[#4C1D1F] border border-[#FECACA] dark:border-[#7F1D1D] text-sm font-semibold text-[#DC2626] dark:text-[#FCA5A5] shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{t.settings.support.deleteBtn}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Delete Account Confirmation Modal */}
      {deleteModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-modal-title"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleConfirmDeleteAccount}
            className="w-full max-w-md bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-full bg-[#FEF2F2] dark:bg-[#3B181A] text-[#DC2626] dark:text-[#F87171] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </span>
              <div>
                <h3
                  id="delete-account-modal-title"
                  className="text-base font-display font-bold text-[#0F172A] dark:text-white"
                >
                  {t.settings.support.deleteModalTitle}
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1 leading-relaxed">
                  {t.settings.support.deleteModalWarning}
                </p>
              </div>
            </div>

            <div>
              <label
                htmlFor="confirm-delete-input"
                className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5"
              >
                {t.settings.support.deleteTypePrompt}
              </label>
              <input
                id="confirm-delete-input"
                type="text"
                autoFocus
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm font-mono text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#DC2626]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setDeleteModalOpen(false)}
                className="px-4 h-10 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342] text-sm font-semibold text-[#0F172A] dark:text-white cursor-pointer"
              >
                {t.settings.support.cancel}
              </button>
              <button
                type="submit"
                disabled={deletingAccount || deleteConfirmText.trim().toUpperCase() !== 'DELETE'}
                className="inline-flex items-center gap-2 px-4 h-10 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-semibold disabled:opacity-45 cursor-pointer"
              >
                {deletingAccount && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {deletingAccount ? 'Deleting...' : t.settings.support.confirmDelete}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
