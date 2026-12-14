import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {onAuthStateChanged, type User as FirebaseUser} from 'firebase/auth';
import {
  AlertCircle,
  Bell,
  Home,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Users,
  X,
} from 'lucide-react';
import {AppLockOverlay} from './components/AppLockOverlay';
import {AuthGate} from './components/AuthGate';
import {CallOverlay} from './components/CallOverlay';
import type {OutgoingChatPayload} from './components/ChatInputBar';
import {
  ChatConversationWindow,
  MessagesPage,
  NotificationsPage,
  RightRailPanel,
} from './components/ChatPanel';
import {FriendsView} from './components/FriendsView';
import {GroupCallOverlay} from './components/GroupCallOverlay';
import {
  ActivityLogView,
  BirthdaysView,
  DashboardView,
  EventsView,
  MarketplaceView,
  MemoriesView,
  ReelsView,
  SavedPostsView,
} from './components/HubFeaturesView';
import {Avatar, CoverImage} from './components/MediaImage';
import {MenuView} from './components/MenuView';
import {PagesHubView} from './components/PagesHubView';
import {PostCard} from './components/PostCard';
import {PostComposer} from './components/PostComposer';
import {ProfileView} from './components/ProfileView';
import {SearchPageView} from './components/SearchPageView';
import {SecurityCenterView} from './components/SecurityCenterView';
import {SettingsView} from './components/SettingsView';
import {StoriesBar} from './components/StoriesSection';
import {VerificationCenterView} from './components/VerificationCenterView';
import {useVerifiedUsers, VerifiedBadge, VerifiedUsersProvider} from './components/VerifiedBadge';
import {saveAccountToVault} from './lib/accountVault';
import {requestCallNotificationPermission, subscribeIncomingCalls} from './lib/callService';
import {
  auth,
  authPersistenceReady,
  formatFirestoreErrorMessage,
  isFirebaseUserVerified,
  signOutFirebase,
} from './lib/firebase';
import {isAuthFlowHoldActive, syncFirebaseAccountApi} from './lib/otpAuth';
import {
  DEFAULT_USER_SETTINGS,
  deletePostPermanent,
  ensureAndLoadUserProfile,
  hidePostPermanent,
  markAllNotificationsReadPermanent,
  markMessagesReadPermanent,
  markNotificationReadPermanent,
  recordLoginActivityPermanent,
  saveUserSettingsPermanent,
  sendMessagePermanent,
  setTypingStatePermanent,
  subscribeBlockedByOthersPermanent,
  subscribeHiddenPostsPermanent,
  subscribeMessagesPermanent,
  subscribeMyBlocksPermanent,
  subscribeNetworkPermanent,
  subscribeNotificationsPermanent,
  subscribeOwnUserStatusPermanent,
  subscribePostsPermanent,
  subscribePresencePermanent,
  subscribePublicUsers,
  subscribeSavedPostsPermanent,
  subscribeTypingStatesPermanent,
  subscribeUserSettingsPermanent,
  toggleFollowPermanent,
  toggleReactionPermanent,
  toggleSavePostPermanent,
  uidToNumericId,
  updatePresencePermanent,
} from './lib/firestoreStore';
import {
  startGroupCallPermanent,
  subscribeGroupsPermanent,
  subscribeIncomingGroupCalls,
} from './lib/groupService';
import {getAppStrings} from './lib/i18n';
import {subscribePagesPermanent} from './lib/pageService';
import {
  checkInSecuritySessionApi,
  resetSecuritySessionId,
  type TriggeredLoginAlert,
} from './lib/securityCenterApi';
import {
  fetchMyVerificationStatusApi,
  markVerificationNotificationsReadApi,
} from './lib/verificationApi';
import type {
  AppView,
  AuthView,
  BlockedUserItem,
  CallSessionDoc,
  CallType,
  ChatGroupDoc,
  ChatMessage,
  CommentItem,
  ConversationSummary,
  FirestoreUserSettings,
  GroupCallDoc,
  MyVerificationStatus,
  NetworkData,
  NotificationItem,
  PostItem,
  PresenceRecord,
  ReactionType,
  SecurityCenterOverview,
  SettingsSection,
  SocialPageDoc,
  UserProfile,
} from './types';

function parseLocation() {
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);

  let authView: AuthView = 'login';
  if (path === '/register' || path === '/signup') authView = 'register';
  else if (path === '/forgot-password') authView = 'forgot-password';
  else if (path === '/reset-password') authView = 'reset-password';

  let appView: AppView = 'home';
  let profileId: number | null = null;
  if (path === '/search') appView = 'search';
  else if (path === '/friends') appView = 'friends';
  else if (path === '/messages') appView = 'messages';
  else if (path === '/notifications') appView = 'notifications';
  else if (path === '/menu') appView = 'menu';
  else if (path === '/settings') appView = 'settings';
  else if (path === '/security-center') appView = 'security-center';
  else if (path === '/verification') appView = 'verification';
  else if (path === '/dashboard') appView = 'dashboard';
  else if (path === '/groups') appView = 'groups';
  else if (path === '/marketplace') appView = 'marketplace';
  else if (path === '/saved') appView = 'saved';
  else if (path === '/events') appView = 'events';
  else if (path === '/pages') appView = 'pages';
  else if (path === '/memories') appView = 'memories';
  else if (path === '/birthdays') appView = 'birthdays';
  else if (path === '/reels') appView = 'reels';
  else if (path === '/activity') appView = 'activity';
  else if (path === '/profile') appView = 'profile';
  else if (path.startsWith('/profile/')) {
    appView = 'profile';
    const rawSegment = decodeURIComponent(window.location.pathname.slice('/profile/'.length)).trim();
    if (rawSegment) {
      const parsed = Number(rawSegment);
      if (Number.isFinite(parsed) && parsed > 0 && /^\d+$/.test(rawSegment)) {
        profileId = parsed;
      } else {
        profileId = uidToNumericId(rawSegment);
      }
    }
  }

  const pageIdParam = params.get('page') || null;
  if (pageIdParam && appView === 'home') {
    appView = 'pages';
  }

  return {
    path,
    authView,
    appView,
    profileId,
    pageId: pageIdParam,
    resetToken: params.get('token') || '',
  };
}

function AppShell() {
  const {isVerified, refreshBadges} = useVerifiedUsers();
  const initialLoc = parseLocation();

  // Theme & persisted Firestore user settings state
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  });
  const [userSettings, setUserSettings] = useState<FirestoreUserSettings>(() => {
    let savedTheme: 'light' | 'dark' = document.documentElement.classList.contains('dark')
      ? 'dark'
      : 'light';
    let savedLang: 'en' | 'bn' = 'en';
    try {
      if (localStorage.getItem('verve_theme') === 'dark') savedTheme = 'dark';
      if (localStorage.getItem('verve_language') === 'bn') savedLang = 'bn';
    } catch {
      // Ignore storage errors
    }
    return {
      ...DEFAULT_USER_SETTINGS,
      theme: savedTheme,
      language: savedLang,
    };
  });

  // Firebase Auth & routing state
  const [booting, setBooting] = useState(true);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [pendingVerificationUser, setPendingVerificationUser] = useState<FirebaseUser | null>(null);
  const [authView, setAuthView] = useState<AuthView>(initialLoc.authView);
  const [resetTokenFromUrl, setResetTokenFromUrl] = useState(initialLoc.resetToken);
  const [appView, setAppView] = useState<AppView>(initialLoc.appView);
  const [activeProfileId, setActiveProfileId] = useState<number | null>(initialLoc.profileId);
  const [activePageId, setActivePageId] = useState<string | null>(initialLoc.pageId);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('account');
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [securityOverview, setSecurityOverview] = useState<SecurityCenterOverview | null>(null);
  const [myVerificationStatus, setMyVerificationStatus] = useState<MyVerificationStatus | null>(
    null,
  );
  const [verificationInitialTab, setVerificationInitialTab] = useState<'request' | 'admin'>(
    'request',
  );
  const [appLocked, setAppLocked] = useState(false);
  const [liveSecurityAlert, setLiveSecurityAlert] = useState<TriggeredLoginAlert | null>(null);
  const appUnlockedUidRef = useRef<string | null>(null);

  // Permanent Cloud Firestore live state (ZERO mock/demo data)
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [feedFilter, setFeedFilter] = useState<'all' | 'following'>('all');
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [savedPostDocIds, setSavedPostDocIds] = useState<Set<string>>(() => new Set());
  const [hiddenPostDocIds, setHiddenPostDocIds] = useState<Set<string>>(() => new Set());
  const [myBlockedUsers, setMyBlockedUsers] = useState<BlockedUserItem[]>([]);
  const [blockedByOthersUids, setBlockedByOthersUids] = useState<Set<string>>(() => new Set());
  const [checkingSuspension, setCheckingSuspension] = useState(false);

  // Network, notifications, chat, presence, typing, groups & pages state (all synced from Cloud Firestore)
  const [network, setNetwork] = useState<NetworkData>({
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
    suggestions: [],
    followingIds: [],
  });
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [activeChatPeer, setActiveChatPeer] = useState<UserProfile | null>(null);
  const [floatingChatOpen, setFloatingChatOpen] = useState(false);
  const [messagesByPeer, setMessagesByPeer] = useState<Record<number, ChatMessage[]>>({});
  const [presenceByUid, setPresenceByUid] = useState<Record<string, PresenceRecord>>({});
  const [typingByPeerUid, setTypingByPeerUid] = useState<Record<string, boolean>>({});
  const [groups, setGroups] = useState<ChatGroupDoc[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [pages, setPages] = useState<SocialPageDoc[]>([]);

  // Real-time WebRTC + Firestore 1-on-1 & Group Audio/Video Call state
  const [outgoingCallTarget, setOutgoingCallTarget] = useState<{
    peer: UserProfile;
    type: CallType;
  } | null>(null);
  const [incomingCall, setIncomingCall] = useState<CallSessionDoc | null>(null);
  const [acceptedCall, setAcceptedCall] = useState<CallSessionDoc | null>(null);
  const [activeGroupCallsList, setActiveGroupCallsList] = useState<GroupCallDoc[]>([]);
  const [activeGroupCall, setActiveGroupCall] = useState<GroupCallDoc | null>(null);
  const [declinedGroupCallIds, setDeclinedGroupCallIds] = useState<Set<string>>(() => new Set());

  const hasActiveCallRef = useRef(false);
  hasActiveCallRef.current = Boolean(outgoingCallTarget || acceptedCall);

  const currentUserRef = useRef<UserProfile | null>(null);
  currentUserRef.current = currentUser;

  const userSettingsRef = useRef<FirestoreUserSettings>(userSettings);
  userSettingsRef.current = userSettings;

  const friendUidSetRef = useRef<Set<string>>(new Set());

  const applyTheme = useCallback((nextTheme: 'light' | 'dark') => {
    if (nextTheme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    try {
      localStorage.setItem('verve_theme', nextTheme);
    } catch {
      // Ignore storage errors
    }
    setTheme(nextTheme);
  }, []);

  useEffect(() => {
    document.documentElement.lang = userSettings.language;
  }, [userSettings.language]);

  function toggleTheme() {
    const next: 'light' | 'dark' = theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    const updatedSettings: FirestoreUserSettings = {
      ...userSettingsRef.current,
      theme: next,
    };
    setUserSettings(updatedSettings);
    if (currentUserRef.current?.uid) {
      void saveUserSettingsPermanent(currentUserRef.current.uid, updatedSettings).catch(() => {});
    }
  }

  // Navigation helpers synced with browser History API
  const navigateAuth = useCallback((view: AuthView, query = '') => {
    const pathMap: Record<AuthView, string> = {
      login: '/login',
      register: '/register',
      'forgot-password': '/forgot-password',
      'reset-password': '/reset-password',
    };
    const url = `${pathMap[view]}${query}`;
    window.history.pushState({}, '', url);
    setAuthView(view);
    if (view === 'reset-password') {
      const params = new URLSearchParams(query);
      setResetTokenFromUrl(params.get('token') || '');
    } else {
      setResetTokenFromUrl('');
    }
  }, []);

  const navigateApp = useCallback((view: AppView, profileId?: number) => {
    let url = '/';
    if (view === 'profile') {
      url = profileId ? `/profile/${profileId}` : '/profile';
    } else if (view !== 'home') {
      url = `/${view}`;
    }
    window.history.pushState({}, '', url);
    setAppView(view);
    if (view === 'profile') {
      setActiveProfileId(profileId ?? currentUserRef.current?.id ?? null);
    }
    window.scrollTo({top: 0, behavior: 'smooth'});
  }, []);

  const handleOpenPage = useCallback((pageId: string) => {
    setActivePageId(pageId);
    window.history.pushState({}, '', `/pages?page=${encodeURIComponent(pageId)}`);
    setAppView('pages');
    window.scrollTo({top: 0, behavior: 'smooth'});
  }, []);

  useEffect(() => {
    function handlePopState() {
      const loc = parseLocation();
      setAuthView(loc.authView);
      setResetTokenFromUrl(loc.resetToken);
      setAppView(loc.appView);
      setActiveProfileId(loc.profileId);
      setActivePageId(loc.pageId);
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // 1. PERSISTENT FIREBASE AUTH LISTENER (browserLocalPersistence — survives close & reopen!)
  useEffect(() => {
    let mounted = true;
    let unsubAuth: (() => void) | null = null;

    authPersistenceReady.finally(() => {
      if (!mounted) return;
      unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
        if (!mounted) return;

        if (!fbUser) {
          setPendingVerificationUser(null);
          setCurrentUser(null);
          setBooting(false);
          return;
        }

        // Pause auto-login while AuthGate is mid-step (e.g., Phone Forgot Password -> New Password or Phone Signup bridge link)
        if (isAuthFlowHoldActive()) {
          return;
        }

        try {
          await fbUser.reload().catch(() => {});
          const refreshed = auth.currentUser || fbUser;

          if (isAuthFlowHoldActive()) {
            return;
          }

          if (!isFirebaseUserVerified(refreshed)) {
            setPendingVerificationUser(refreshed);
            setCurrentUser(null);
            setBooting(false);
            return;
          }

          const idToken = await refreshed.getIdToken(true);
          void syncFirebaseAccountApi(idToken, refreshed.displayName || undefined);

          // Auto-fetch profile, photo, cover, bio permanently from Cloud Firestore by UID
          const profile = await ensureAndLoadUserProfile(refreshed);
          if (!mounted || isAuthFlowHoldActive()) return;
          setPendingVerificationUser(null);
          setCurrentUser(profile);
          void recordLoginActivityPermanent(refreshed);
          saveAccountToVault({
            user: profile,
            firebaseUid: refreshed.uid,
          }).catch(() => {});

          const loc = parseLocation();
          if (
            loc.path === '/login' ||
            loc.path === '/register' ||
            loc.path === '/signup' ||
            loc.path === '/forgot-password' ||
            loc.path === '/reset-password'
          ) {
            window.history.replaceState({}, '', '/');
            setAppView('home');
          }
        } catch (err) {
          if (!mounted) return;
          setGlobalError(formatFirestoreErrorMessage(err));
        } finally {
          if (mounted) setBooting(false);
        }
      });
    });

    return () => {
      mounted = false;
      unsubAuth?.();
    };
  }, []);

  // 1b. BANK-LEVEL SECURITY CENTER SESSION CHECK-IN, REMOTE LOGOUT DETECTION & APP LOCK ON OPEN
  useEffect(() => {
    const myUid = currentUser?.uid;
    if (!myUid) {
      setSecurityOverview(null);
      setAppLocked(false);
      setLiveSecurityAlert(null);
      appUnlockedUidRef.current = null;
      return;
    }

    let active = true;
    const performCheckIn = async (isInitialOpen: boolean) => {
      try {
        const res = await checkInSecuritySessionApi();
        if (!active) return;

        if (res.sessionRevoked) {
          resetSecuritySessionId();
          appUnlockedUidRef.current = null;
          setAppLocked(false);
          setSecurityOverview(null);
          await signOutFirebase().catch(() => {});
          setCurrentUser(null);
          window.history.replaceState({}, '', '/login');
          setAuthView('login');
          setGlobalError(
            res.reason || 'This device was signed out remotely from your Security Center.',
          );
          return;
        }

        if (res.overview) {
          setSecurityOverview(res.overview);
          if (
            isInitialOpen &&
            res.overview.config.appLockEnabled &&
            res.overview.config.appLockOnOpen &&
            appUnlockedUidRef.current !== myUid
          ) {
            setAppLocked(true);
          }
        }

        if (res.triggeredAlerts && res.triggeredAlerts.length > 0) {
          setLiveSecurityAlert(res.triggeredAlerts[0]);
        }
      } catch {
        // Non-fatal if offline or backend momentarily restarting
      }
    };

    void performCheckIn(true);

    const handleVisibility = () => {
      if (!document.hidden) {
        void performCheckIn(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [currentUser?.uid]);

  // Ask for Microphone permission silently once on app open (never shows a red error bar if denied!)
  useEffect(() => {
    if (!currentUser?.uid) return;
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      if (sessionStorage.getItem('verve_mic_prompted') === '1') return;
    } catch {
      // Ignore storage errors
    }

    let cancelled = false;
    (async () => {
      try {
        if (navigator.permissions?.query) {
          const status = await navigator.permissions.query({
            name: 'microphone' as PermissionName,
          });
          if (cancelled || status.state !== 'prompt') {
            try {
              sessionStorage.setItem('verve_mic_prompted', '1');
            } catch {
              // Ignore
            }
            return;
          }
        }
        try {
          sessionStorage.setItem('verve_mic_prompted', '1');
        } catch {
          // Ignore
        }
        const stream = await navigator.mediaDevices.getUserMedia({audio: true});
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        // User denied or dismissed — stay completely silent (no red error bar)
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentUser?.uid]);

  // 2a. REAL-TIME PRESENCE HEARTBEAT (strictly respects Privacy -> Show Active Status setting!)
  useEffect(() => {
    const myUid = currentUser?.uid;
    if (!myUid) return;

    if (!userSettings.showOnlineStatus) {
      void updatePresencePermanent(myUid, false);
      return;
    }

    // Mark online immediately, refresh every 5 min (conserves Firestore quota), mark offline on unload
    void updatePresencePermanent(myUid, true);
    const heartbeat = window.setInterval(() => {
      if (!document.hidden) {
        void updatePresencePermanent(myUid, true);
      }
    }, 300000);
    const handleVisibility = () => {
      void updatePresencePermanent(myUid, !document.hidden);
    };
    const handleBeforeUnload = () => {
      void updatePresencePermanent(myUid, false);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [currentUser?.uid, userSettings.showOnlineStatus]);

  // 2b. REAL-TIME FIRESTORE SUBSCRIPTIONS: Settings, Users, Posts, Saved, Hidden, Notifications, Calls, Presence, Typing, Groups, Group Calls, Pages
  useEffect(() => {
    const myUid = currentUser?.uid;
    if (!myUid) {
      setAllUsers([]);
      setPosts([]);
      setSavedPostDocIds(new Set());
      setHiddenPostDocIds(new Set());
      setMyBlockedUsers([]);
      setBlockedByOthersUids(new Set());
      setNotifications([]);
      setIncomingCall(null);
      setPresenceByUid({});
      setTypingByPeerUid({});
      setGroups([]);
      setActiveGroupId(null);
      setActiveGroupCallsList([]);
      setActiveGroupCall(null);
      setPages([]);
      return;
    }

    setLoadingPosts(true);

    const unsubSettings = subscribeUserSettingsPermanent(myUid, (loaded, existsInDb) => {
      setUserSettings(loaded);
      if (existsInDb) {
        applyTheme(loaded.theme);
        try {
          localStorage.setItem('verve_language', loaded.language);
        } catch {
          // Ignore storage errors
        }
      }
    });

    const unsubUsers = subscribePublicUsers(
      (users) => {
        setAllUsers(users);
        const mine = users.find((u) => u.uid === myUid);
        if (mine) {
          setCurrentUser((prev) => {
            if (!prev || prev.uid !== myUid) return prev;
            if (
              prev.name === mine.name &&
              prev.username === mine.username &&
              prev.bio === mine.bio &&
              prev.work === mine.work &&
              prev.location === mine.location &&
              prev.avatar_url === mine.avatar_url &&
              prev.cover_url === mine.cover_url &&
              prev.profile_privacy === mine.profile_privacy &&
              prev.post_privacy === mine.post_privacy &&
              prev.message_privacy === mine.message_privacy &&
              prev.call_privacy === mine.call_privacy
            ) {
              return prev;
            }
            return {
              ...prev,
              name: mine.name,
              username: mine.username,
              bio: mine.bio,
              work: mine.work,
              location: mine.location,
              avatar_url: mine.avatar_url,
              cover_url: mine.cover_url,
              profile_privacy: mine.profile_privacy,
              post_privacy: mine.post_privacy,
              message_privacy: mine.message_privacy,
              call_privacy: mine.call_privacy,
            };
          });
        }
      },
      (err) => {
        setGlobalError(formatFirestoreErrorMessage(err));
      },
    );

    const unsubPosts = subscribePostsPermanent(
      myUid,
      (loadedPosts) => {
        setPosts(loadedPosts);
        setLoadingPosts(false);
      },
      (err) => {
        setLoadingPosts(false);
        setGlobalError(formatFirestoreErrorMessage(err));
      },
    );

    const unsubOwnStatus = subscribeOwnUserStatusPermanent(myUid, (patch) => {
      setCurrentUser((prev) => {
        if (!prev || prev.uid !== myUid) return prev;
        if (
          prev.status === patch.status &&
          prev.is_suspended === patch.is_suspended &&
          prev.report_count === patch.report_count
        ) {
          return prev;
        }
        return {
          ...prev,
          status: patch.status,
          is_suspended: patch.is_suspended,
          report_count: patch.report_count,
        };
      });
    });

    const unsubMyBlocks = subscribeMyBlocksPermanent(myUid, setMyBlockedUsers);
    const unsubBlockedByOthers = subscribeBlockedByOthersPermanent(myUid, setBlockedByOthersUids);
    const unsubSaved = subscribeSavedPostsPermanent(myUid, setSavedPostDocIds);
    const unsubHidden = subscribeHiddenPostsPermanent(myUid, setHiddenPostDocIds);
    const unsubPresence = subscribePresencePermanent(setPresenceByUid);
    const unsubTyping = subscribeTypingStatesPermanent(myUid, setTypingByPeerUid);

    const unsubNotifs = subscribeNotificationsPermanent(myUid, (list) => {
      setNotifications(list);
    });

    const unsubCalls = subscribeIncomingCalls(myUid, (call) => {
      // Never clear or override while user is already in an active outgoing or accepted call
      if (hasActiveCallRef.current) {
        setIncomingCall(null);
        return;
      }
      if (call) {
        const s = userSettingsRef.current;
        if (!s.notifyCall || s.callPrivacy === 'nobody') {
          setIncomingCall(null);
          return;
        }
        if (s.callPrivacy === 'friends' && !friendUidSetRef.current.has(call.callerId)) {
          setIncomingCall(null);
          return;
        }
      }
      setIncomingCall(call);
    });

    const unsubGroups = subscribeGroupsPermanent(myUid, (loadedGroups) => {
      setGroups(loadedGroups);
    });

    const unsubGroupCalls = subscribeIncomingGroupCalls(myUid, (callsList) => {
      setActiveGroupCallsList(callsList);
    });

    const unsubPages = subscribePagesPermanent(
      (loadedPages) => {
        setPages(loadedPages);
      },
      (err) => {
        setGlobalError(formatFirestoreErrorMessage(err));
      },
    );

    return () => {
      unsubSettings();
      unsubUsers();
      unsubOwnStatus();
      unsubMyBlocks();
      unsubBlockedByOthers();
      unsubPosts();
      unsubSaved();
      unsubHidden();
      unsubPresence();
      unsubTyping();
      unsubNotifs();
      unsubCalls();
      unsubGroups();
      unsubGroupCalls();
      unsubPages();
    };
  }, [currentUser?.uid, applyTheme]);

  // 3a. REAL-TIME FIRESTORE SUBSCRIPTION: Direct Messages + Call History (stable per UID — never tears down on profile updates!)
  useEffect(() => {
    const myUid = currentUser?.uid;
    if (!myUid) {
      setMessagesByPeer({});
      return;
    }

    const unsubMessages = subscribeMessagesPermanent(myUid, [], (data) => {
      setMessagesByPeer(data.messagesByPeer);
    });

    return () => {
      unsubMessages();
    };
  }, [currentUser?.uid]);

  // 3a-bis. Load persistent Blue Verification status & notifications from backend SQLite
  const refreshMyVerificationStatus = useCallback(async () => {
    if (!currentUserRef.current?.uid) {
      setMyVerificationStatus(null);
      return;
    }
    try {
      const st = await fetchMyVerificationStatusApi();
      setMyVerificationStatus(st);
    } catch {
      // Ignore transient network error
    }
  }, []);

  useEffect(() => {
    const myUid = currentUser?.uid;
    if (!myUid) {
      setMyVerificationStatus(null);
      return;
    }
    void refreshMyVerificationStatus();
    void refreshBadges();
  }, [currentUser?.uid, refreshMyVerificationStatus, refreshBadges]);

  // 3b. REAL-TIME FIRESTORE SUBSCRIPTION: Friends & Follows Network
  useEffect(() => {
    const myUid = currentUser?.uid;
    if (!myUid) {
      setNetwork({
        friends: [],
        incomingRequests: [],
        outgoingRequests: [],
        suggestions: [],
        followingIds: [],
      });
      return;
    }

    const unsubNetwork = subscribeNetworkPermanent(
      myUid,
      allUsers,
      (net) => {
        setNetwork(net);
      },
      (err) => {
        setGlobalError(formatFirestoreErrorMessage(err));
      },
    );

    return () => {
      unsubNetwork();
    };
  }, [currentUser?.uid, allUsers]);

  // Derive live conversation summaries from fresh allUsers + real-time messagesByPeer
  const conversations = useMemo<ConversationSummary[]>(() => {
    const myUid = currentUser?.uid;
    if (!myUid) return [];

    const formatPreview = (msg: ChatMessage): string => {
      if (msg.message_type === 'image') return msg.content ? `📷 ${msg.content}` : '📷 Photo';
      if (msg.message_type === 'video') return msg.content ? `🎬 ${msg.content}` : '🎬 Video';
      if (msg.message_type === 'voice') return '🎤 Voice message';
      if (msg.message_type === 'document') return `📄 ${msg.media_name || 'Document'}`;
      if (msg.message_type === 'location') return '📍 Shared location';
      if (msg.message_type === 'call') return `📞 ${msg.content || 'Call'}`;
      return msg.content;
    };

    return allUsers
      .filter((u) => u.uid && u.uid !== myUid)
      .map((u) => {
        const list = messagesByPeer[u.id] || [];
        const last = list.length > 0 ? list[list.length - 1] : null;
        let unreadCount = 0;
        for (const m of list) {
          if (m.receiver_uid === myUid && !m.read) unreadCount += 1;
        }
        return {
          user: u,
          last_message: last ? formatPreview(last) : null,
          last_message_at: last?.created_at || null,
          last_sender_id: last?.sender_id || null,
          unread_count: unreadCount,
        };
      })
      .sort((a, b) => {
        const ta = a.last_message_at ? new Date(a.last_message_at).getTime() : 0;
        const tb = b.last_message_at ? new Date(b.last_message_at).getTime() : 0;
        return tb - ta;
      });
  }, [allUsers, messagesByPeer, currentUser?.uid]);

  // Keep activeChatPeer synced with fresh Firestore profile & privacy updates
  useEffect(() => {
    if (!activeChatPeer) return;
    const fresh = allUsers.find((u) => u.id === activeChatPeer.id);
    if (
      fresh &&
      (fresh.name !== activeChatPeer.name ||
        fresh.avatar_url !== activeChatPeer.avatar_url ||
        fresh.message_privacy !== activeChatPeer.message_privacy ||
        fresh.call_privacy !== activeChatPeer.call_privacy ||
        fresh.profile_privacy !== activeChatPeer.profile_privacy)
    ) {
      setActiveChatPeer(fresh);
    }
  }, [allUsers, activeChatPeer]);

  // Auto-mark messages as Seen in real time whenever new messages arrive in the currently open chat
  useEffect(() => {
    if (!currentUser?.uid) return;
    const isChatVisible = appView === 'messages' || floatingChatOpen;
    if (!isChatVisible) return;
    const visiblePeer = activeChatPeer || (appView === 'messages' && !activeGroupId ? conversations[0]?.user : null);
    if (!visiblePeer) return;
    const list = messagesByPeer[visiblePeer.id] || [];
    const unreadDocIds = list
      .filter((m) => m.receiver_uid === currentUser.uid && !m.read && m.docId)
      .map((m) => m.docId!);
    if (unreadDocIds.length > 0) {
      void markMessagesReadPermanent(unreadDocIds);
    }
  }, [currentUser?.uid, activeChatPeer, activeGroupId, conversations, appView, floatingChatOpen, messagesByPeer]);

  // Real-time blocked & suspended UID sets (hides blocked/suspended people & posts instantly)
  const myBlockedUids = useMemo(
    () => new Set(myBlockedUsers.map((b) => b.blockedUid)),
    [myBlockedUsers],
  );

  const hiddenUserUids = useMemo(() => {
    const set = new Set<string>();
    for (const uid of myBlockedUids) set.add(uid);
    for (const uid of blockedByOthersUids) set.add(uid);
    for (const u of allUsers) {
      if (u.uid && u.uid !== currentUser?.uid && (u.is_suspended || u.status === 'suspended')) {
        set.add(u.uid);
      }
    }
    return set;
  }, [myBlockedUids, blockedByOthersUids, allUsers, currentUser?.uid]);

  const visibleUsers = useMemo(
    () => allUsers.filter((u) => !u.uid || !hiddenUserUids.has(u.uid)),
    [allUsers, hiddenUserUids],
  );

  const filteredNetwork = useMemo<NetworkData>(() => {
    const allow = (u: UserProfile) => !u.uid || !hiddenUserUids.has(u.uid);
    return {
      friends: network.friends.filter(allow),
      incomingRequests: network.incomingRequests.filter(allow),
      outgoingRequests: network.outgoingRequests.filter(allow),
      suggestions: network.suggestions.filter(allow),
      followingIds: network.followingIds,
    };
  }, [network, hiddenUserUids]);

  const filteredConversations = useMemo(
    () => conversations.filter((c) => !c.user.uid || !hiddenUserUids.has(c.user.uid)),
    [conversations, hiddenUserUids],
  );

  useEffect(() => {
    if (activeChatPeer?.uid && hiddenUserUids.has(activeChatPeer.uid)) {
      setActiveChatPeer(null);
      setFloatingChatOpen(false);
    }
  }, [activeChatPeer, hiddenUserUids]);

  const friendUidSet = useMemo(() => {
    const set = new Set<string>();
    for (const f of filteredNetwork.friends) {
      if (f.uid) set.add(f.uid);
    }
    return set;
  }, [filteredNetwork.friends]);
  friendUidSetRef.current = friendUidSet;

  // Decorated posts with real Firestore saved_by_me status (excludes blocked/suspended authors & enforces Post Privacy!)
  const decoratedPosts = useMemo(() => {
    return posts
      .filter((p) => {
        if (p.author_uid && hiddenUserUids.has(p.author_uid)) return false;
        if (p.author_uid && p.author_uid !== currentUser?.uid) {
          if (p.post_privacy === 'only_me') return false;
          if (p.post_privacy === 'friends' && !friendUidSet.has(p.author_uid)) return false;
        }
        return true;
      })
      .map((p) => ({
        ...p,
        saved_by_me: Boolean(p.docId && savedPostDocIds.has(p.docId)),
      }));
  }, [posts, savedPostDocIds, hiddenUserUids, currentUser?.uid, friendUidSet]);

  // Real-time Notifications filtered by user's persisted Notification Preferences + Blue Verification updates
  const visibleNotifications = useMemo(() => {
    const base = notifications.filter((n) => {
      if (n.type === 'like') return userSettings.notifyLike;
      if (n.type === 'comment') return userSettings.notifyComment;
      if (n.type === 'follow' || n.type === 'friend_request' || n.type === 'friend_accepted') {
        return userSettings.notifyFollow;
      }
      if (n.type === 'message') return userSettings.notifyMessage;
      if (n.type === 'call') return userSettings.notifyCall;
      return true;
    });

    const verifNotifs: NotificationItem[] = (myVerificationStatus?.notifications || []).map(
      (vn) => ({
        id: 900_000_000 + vn.id,
        user_id: currentUser?.id || 0,
        actor_id: null,
        actor_name: null,
        actor_avatar: null,
        type:
          vn.type === 'verification_approved'
            ? 'verification_approved'
            : 'verification_rejected',
        entity_id: null,
        message: vn.reason ? `${vn.title}: ${vn.message}` : `${vn.title} — ${vn.message}`,
        read: vn.read,
        created_at: vn.createdAt,
      }),
    );

    if (verifNotifs.length === 0) return base;
    return [...verifNotifs, ...base].sort((a, b) => {
      const ta = new Date(a.created_at).getTime() || 0;
      const tb = new Date(b.created_at).getTime() || 0;
      return tb - ta;
    });
  }, [
    notifications,
    myVerificationStatus?.notifications,
    currentUser?.id,
    userSettings.notifyLike,
    userSettings.notifyComment,
    userSettings.notifyFollow,
    userSettings.notifyMessage,
    userSettings.notifyCall,
  ]);

  // Filtered feed posts (excludes posts the user explicitly hid in Firestore)
  const visiblePosts = useMemo(() => {
    const notHidden = decoratedPosts.filter((p) => !p.docId || !hiddenPostDocIds.has(p.docId));
    if (feedFilter === 'all' || !currentUser) return notHidden;
    const allowedIds = new Set<number>([
      currentUser.id,
      ...filteredNetwork.friends.map((f) => f.id),
      ...filteredNetwork.followingIds,
    ]);
    const followedPageIds = new Set<string>(
      pages
        .filter((pg) => currentUser.uid && pg.followers.includes(currentUser.uid))
        .map((pg) => pg.pageId),
    );
    return notHidden.filter(
      (p) =>
        allowedIds.has(p.user_id) || (p.page_id ? followedPageIds.has(p.page_id) : false),
    );
  }, [
    decoratedPosts,
    hiddenPostDocIds,
    feedFilter,
    currentUser,
    filteredNetwork.friends,
    filteredNetwork.followingIds,
    pages,
  ]);

  // Real-time online users from Cloud Firestore presence collection (respects Show Active Status)
  const onlineUserIds = useMemo(() => {
    const now = Date.now();
    const ids = new Set<number>();
    if (currentUser && userSettings.showOnlineStatus) ids.add(currentUser.id);
    for (const [uid, rec] of Object.entries(presenceByUid)) {
      if (!rec.online) continue;
      if (uid === currentUser?.uid && !userSettings.showOnlineStatus) continue;
      const lastMs = rec.lastSeen ? new Date(rec.lastSeen).getTime() : 0;
      if (now - lastMs < 120000) {
        ids.add(uidToNumericId(uid));
      }
    }
    return Array.from(ids);
  }, [presenceByUid, currentUser, userSettings.showOnlineStatus]);

  // Convert real-time Firestore typingByPeerUid to numeric peerId map for ChatPanel
  const typingUsers = useMemo(() => {
    const map: Record<number, boolean> = {};
    for (const [uid, isTyping] of Object.entries(typingByPeerUid)) {
      if (isTyping) map[uidToNumericId(uid)] = true;
    }
    return map;
  }, [typingByPeerUid]);

  // Incoming Group Call popup (respects Call notifications & Call privacy)
  const incomingGroupCall = useMemo(() => {
    const myUid = currentUser?.uid;
    if (!myUid || activeGroupCall) return null;
    if (!userSettings.notifyCall || userSettings.callPrivacy === 'nobody') return null;
    return (
      activeGroupCallsList.find(
        (c) =>
          c.hostUid !== myUid &&
          !c.activeUids.includes(myUid) &&
          !declinedGroupCallIds.has(c.id),
      ) || null
    );
  }, [
    activeGroupCallsList,
    activeGroupCall,
    currentUser?.uid,
    declinedGroupCallIds,
    userSettings.notifyCall,
    userSettings.callPrivacy,
  ]);

  // Handlers
  function handleUserUpdated(updated: UserProfile) {
    setCurrentUser(updated);
    saveAccountToVault({user: updated, firebaseUid: updated.uid || null}).catch(() => {});
  }

  function handleAuthenticated(user: UserProfile, token: string) {
    saveAccountToVault({user, firebaseUid: user.uid || null, sessionToken: token}).catch(() => {});
    setPendingVerificationUser(null);
    setCurrentUser(user);
    setGlobalError(null);
    setMessagesByPeer({});
    setFloatingChatOpen(false);
    setActiveChatPeer(null);
    window.history.replaceState({}, '', '/');
    setAppView('home');
    setActiveProfileId(user.id);
  }

  async function handleAddAccount(mode: 'login' | 'register') {
    resetSecuritySessionId();
    appUnlockedUidRef.current = null;
    setAppLocked(false);
    setSecurityOverview(null);
    await signOutFirebase();
    setCurrentUser(null);
    setPendingVerificationUser(null);
    setFloatingChatOpen(false);
    setActiveChatPeer(null);
    setMessagesByPeer({});
    const targetPath = mode === 'register' ? '/register' : '/login';
    window.history.replaceState({}, '', targetPath);
    setAuthView(mode);
  }

  async function handleLogout() {
    if (currentUser?.uid) {
      await updatePresencePermanent(currentUser.uid, false).catch(() => {});
    }
    resetSecuritySessionId();
    appUnlockedUidRef.current = null;
    setAppLocked(false);
    setSecurityOverview(null);
    setMyVerificationStatus(null);
    setLiveSecurityAlert(null);
    await signOutFirebase();
    setCurrentUser(null);
    setPendingVerificationUser(null);
    setFloatingChatOpen(false);
    setActiveChatPeer(null);
    setOutgoingCallTarget(null);
    setIncomingCall(null);
    setAcceptedCall(null);
    setActiveGroupCall(null);
    setMessagesByPeer({});
    window.history.replaceState({}, '', '/login');
    setAuthView('login');
  }

  function handleAccountDeleted() {
    resetSecuritySessionId();
    appUnlockedUidRef.current = null;
    setAppLocked(false);
    setSecurityOverview(null);
    setMyVerificationStatus(null);
    setLiveSecurityAlert(null);
    setCurrentUser(null);
    setPendingVerificationUser(null);
    setFloatingChatOpen(false);
    setActiveChatPeer(null);
    setOutgoingCallTarget(null);
    setIncomingCall(null);
    setAcceptedCall(null);
    setActiveGroupCall(null);
    setMessagesByPeer({});
    setGlobalError(null);
    window.history.replaceState({}, '', '/login');
    setAuthView('login');
  }

  async function handleToggleLike(postId: number, reaction?: ReactionType) {
    if (!currentUser) return;
    const target = posts.find((p) => p.id === postId);
    if (!target?.docId) return;
    try {
      const data = await toggleReactionPermanent(
        target.docId,
        currentUser,
        target.author_uid,
        reaction || 'like',
      );
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? {
                ...p,
                liked_by_me: data.liked,
                my_reaction: data.my_reaction,
                likes_count: data.likes_count,
                reaction_counts: data.reaction_counts,
              }
            : p,
        ),
      );
    } catch (err) {
      setGlobalError(formatFirestoreErrorMessage(err));
    }
  }

  async function handleToggleSave(postId: number) {
    if (!currentUser?.uid) return;
    const target = posts.find((p) => p.id === postId);
    if (!target?.docId) return;
    try {
      await toggleSavePostPermanent(currentUser.uid, target.docId);
    } catch (err) {
      setGlobalError(formatFirestoreErrorMessage(err));
    }
  }

  async function handleHidePost(post: PostItem) {
    if (!currentUser?.uid || !post.docId) return;
    try {
      await hidePostPermanent(currentUser.uid, post.docId);
    } catch (err) {
      setGlobalError(formatFirestoreErrorMessage(err));
    }
  }

  async function handleToggleFollowAuthor(authorUid: string) {
    if (!currentUser?.uid || !authorUid || authorUid === currentUser.uid) return;
    const target = allUsers.find((u) => u.uid === authorUid);
    if (!target) return;
    try {
      await toggleFollowPermanent(currentUser, target);
    } catch (err) {
      setGlobalError(formatFirestoreErrorMessage(err));
    }
  }

  function handleCommentAdded(postId: number, comment: CommentItem) {
    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        if (p.comments.some((c) => c.id === comment.id)) return p;
        return {
          ...p,
          comments: [...p.comments, comment],
          comments_count: p.comments_count + 1,
        };
      }),
    );
  }

  function handleCommentDeleted(postId: number, commentId: number) {
    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        const nextComments = p.comments.filter((c) => c.id !== commentId);
        return {
          ...p,
          comments: nextComments,
          comments_count: nextComments.length,
        };
      }),
    );
  }

  async function handleDeletePost(postId: number) {
    const target = posts.find((p) => p.id === postId);
    if (!target?.docId) return;
    try {
      await deletePostPermanent(target.docId, {
        imageUrl: target.image_url,
        videoUrl: target.video_url,
      });
      setPosts((prev) => prev.filter((p) => p.id !== postId));
    } catch (err) {
      setGlobalError(formatFirestoreErrorMessage(err));
    }
  }

  function markPeerMessagesRead(peerId: number) {
    if (!currentUser?.uid) return;
    const list = messagesByPeer[peerId] || [];
    const unreadDocIds = list
      .filter((m) => m.receiver_uid === currentUser.uid && !m.read && m.docId)
      .map((m) => m.docId!);
    if (unreadDocIds.length > 0) {
      void markMessagesReadPermanent(unreadDocIds);
    }
  }

  function handleOpenChat(peer: UserProfile) {
    setActiveChatPeer(peer);
    markPeerMessagesRead(peer.id);
    if (window.innerWidth >= 1024 && appView !== 'messages') {
      setFloatingChatOpen(true);
    } else {
      navigateApp('messages');
    }
  }

  function getPeerMessageBlockReason(peer: UserProfile | null): string | null {
    if (!peer?.uid || peer.uid === currentUser?.uid) return null;
    if (peer.message_privacy === 'nobody') {
      return `${peer.name} has disabled direct messages in their privacy settings.`;
    }
    if (peer.message_privacy === 'friends' && !friendUidSet.has(peer.uid)) {
      return `Only friends can message ${peer.name}. Send a friend request first.`;
    }
    return null;
  }

  function getPeerCallBlockReason(peer: UserProfile | null): string | null {
    if (!peer?.uid || peer.uid === currentUser?.uid) return null;
    if (peer.call_privacy === 'nobody') {
      return `${peer.name} has disabled incoming calls in their privacy settings.`;
    }
    if (peer.call_privacy === 'friends' && !friendUidSet.has(peer.uid)) {
      return `Only friends can call ${peer.name}.`;
    }
    return null;
  }

  async function handleSendMessage(peerId: number, payload: OutgoingChatPayload) {
    if (!currentUser?.uid) return;
    const peer =
      activeChatPeer?.id === peerId
        ? activeChatPeer
        : allUsers.find((u) => u.id === peerId) ||
          conversations.find((c) => c.user.id === peerId)?.user;
    if (!peer?.uid) {
      setGlobalError('Recipient account is not available in Cloud Firestore yet.');
      return;
    }
    const blockReason = getPeerMessageBlockReason(peer);
    if (blockReason) {
      setGlobalError(blockReason);
      throw new Error(blockReason);
    }
    try {
      await sendMessagePermanent(currentUser.uid, peer.uid, payload.content, undefined, {
        messageType: payload.messageType,
        mediaUrl: payload.mediaUrl,
        mediaName: payload.mediaName,
        mediaSize: payload.mediaSize,
        voiceDurationSec: payload.voiceDurationSec,
        locationLat: payload.locationLat,
        locationLng: payload.locationLng,
        locationLabel: payload.locationLabel,
      });
    } catch (err) {
      setGlobalError(formatFirestoreErrorMessage(err));
      throw err;
    }
  }

  function handleStartCall(peer: UserProfile, type: CallType) {
    if (!currentUser?.uid || !peer.uid) {
      setGlobalError('Both accounts must be verified to place a live Audio or Video call.');
      return;
    }
    const callReason = getPeerCallBlockReason(peer);
    if (callReason) {
      setGlobalError(callReason);
      return;
    }
    requestCallNotificationPermission();
    setIncomingCall(null);
    setAcceptedCall(null);
    setOutgoingCallTarget({peer, type});
  }

  function handleJoinGroupCall(call: GroupCallDoc) {
    setDeclinedGroupCallIds((prev) => {
      if (!prev.has(call.id)) return prev;
      const next = new Set(prev);
      next.delete(call.id);
      return next;
    });
    setActiveGroupCall(call);
  }

  async function handleStartGroupCall(group: ChatGroupDoc, type: CallType) {
    if (!currentUser?.uid) return;
    // If a call is already ongoing in this group, join it directly instead of creating a duplicate
    const existingOngoing = activeGroupCallsList.find(
      (c) => c.groupId === group.id && c.status !== 'ended' && c.activeUids.length > 0,
    );
    if (existingOngoing) {
      handleJoinGroupCall(existingOngoing);
      return;
    }
    try {
      const created = await startGroupCallPermanent(group, currentUser, type);
      setActiveGroupCall(created);
    } catch (err) {
      setGlobalError(formatFirestoreErrorMessage(err));
    }
  }

  function handleTyping(peerId: number, isTyping: boolean) {
    if (!currentUser?.uid) return;
    const peer =
      activeChatPeer?.id === peerId
        ? activeChatPeer
        : allUsers.find((u) => u.id === peerId) ||
          conversations.find((c) => c.user.id === peerId)?.user;
    if (!peer?.uid) return;
    void setTypingStatePermanent(currentUser.uid, peer.uid, isTyping);
  }

  async function handleMarkAllRead() {
    const unreadIds = visibleNotifications
      .filter((n) => !n.read && n.docId)
      .map((n) => n.docId!);
    const hasUnreadVerif = (myVerificationStatus?.notifications || []).some((vn) => !vn.read);
    if (unreadIds.length > 0) {
      await markAllNotificationsReadPermanent(unreadIds);
    }
    if (hasUnreadVerif) {
      await markVerificationNotificationsReadApi().catch(() => {});
      await refreshMyVerificationStatus();
    }
  }

  async function handleNotificationClick(notif: NotificationItem) {
    if (notif.type === 'verification_approved' || notif.type === 'verification_rejected') {
      if (!notif.read) {
        await markVerificationNotificationsReadApi().catch(() => {});
        void refreshMyVerificationStatus();
      }
      setVerificationInitialTab('request');
      navigateApp('verification');
      return;
    }
    if (!notif.read && notif.docId) {
      void markNotificationReadPermanent(notif.docId);
    }
    if (notif.type === 'friend_request') {
      navigateApp('friends');
    } else if (notif.type === 'call' || notif.type === 'message') {
      navigateApp('messages');
    } else if (
      (notif.type === 'friend_accepted' || notif.type === 'follow') &&
      notif.actor_id
    ) {
      navigateApp('profile', notif.actor_id);
    } else if (notif.type === 'like' || notif.type === 'comment') {
      navigateApp('home');
    }
  }

  // Initial auth verification skeleton
  if (booting) {
    return (
      <div className="min-h-screen bg-[#F0F2F5] dark:bg-[#121316] flex items-center justify-center">
        <div className="text-center space-y-2">
          <p className="text-2xl font-display font-extrabold text-[#1877F2] dark:text-[#3B82F6]">
            Verve
          </p>
          <p className="text-xs text-[#65676B] dark:text-[#9CA3AF]">
            Loading your Cloud Firestore profile...
          </p>
        </div>
      </div>
    );
  }

  // Mandatory Entry Gate for unauthenticated OR unverified-email users
  if (!currentUser) {
    return (
      <AuthGate
        authView={authView}
        resetTokenFromUrl={resetTokenFromUrl}
        pendingVerificationUser={pendingVerificationUser}
        onPendingVerificationChange={setPendingVerificationUser}
        onNavigateAuth={navigateAuth}
        onAuthenticated={handleAuthenticated}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  // Mandatory Suspended Account Gate (auto-triggered after 10 unique reports; Admin can un-suspend in Firebase)
  if (currentUser.is_suspended || currentUser.status === 'suspended') {
    return (
      <div className="min-h-screen bg-[#F4F6F9] dark:bg-[#0E1014] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-3xl p-7 sm:p-8 text-center space-y-5 shadow-xl">
          <span className="w-16 h-16 mx-auto rounded-full bg-[#FEF2F2] dark:bg-[#3B181A] text-[#DC2626] dark:text-[#F87171] flex items-center justify-center">
            <ShieldAlert className="w-8 h-8" />
          </span>

          <div className="space-y-2">
            <h1 className="text-xl sm:text-2xl font-display font-bold text-[#0F172A] dark:text-white">
              Account Suspended
            </h1>
            <p className="text-sm font-medium text-[#DC2626] dark:text-[#FCA5A5]">
              Your account is suspended due to multiple reports
            </p>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
              Your profile and posts are currently hidden from other members. If an administrator
              reviews and restores your account, click Refresh Status below to continue.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              disabled={checkingSuspension}
              onClick={async () => {
                const fbUser = auth.currentUser;
                if (!fbUser) return;
                setCheckingSuspension(true);
                try {
                  const fresh = await ensureAndLoadUserProfile(fbUser);
                  setCurrentUser(fresh);
                } catch {
                  // Ignore
                } finally {
                  setCheckingSuspension(false);
                }
              }}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${checkingSuspension ? 'animate-spin' : ''}`} />
              <span>{checkingSuspension ? 'Checking...' : 'Refresh Status'}</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 h-10 rounded-xl bg-[#F1F5F9] dark:bg-[#232732] hover:bg-[#E2E8F0] dark:hover:bg-[#2E3442] text-[#0F172A] dark:text-white text-sm font-semibold cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const appStrings = getAppStrings(userSettings.language);
  const unreadNotifications = visibleNotifications.filter((n) => !n.read).length;
  const unreadMessages = filteredConversations.reduce((sum, c) => sum + c.unread_count, 0);
  const pendingRequests = filteredNetwork.incomingRequests.length;
  const resolvedProfileId = activeProfileId ?? currentUser.id;
  const onlineSet = new Set(onlineUserIds);
  const activeIncomingOrAcceptedCall = acceptedCall || incomingCall;
  const callOverlayVisible = Boolean(outgoingCallTarget || activeIncomingOrAcceptedCall);
  const callOverlayKey = outgoingCallTarget
    ? `out_${outgoingCallTarget.peer.uid || outgoingCallTarget.peer.id}_${outgoingCallTarget.type}`
    : activeIncomingOrAcceptedCall
      ? `in_${activeIncomingOrAcceptedCall.id}`
      : 'idle';

  return (
    <div className="min-h-screen bg-[#F4F6F9] dark:bg-[#0E1014] text-[#0F172A] dark:text-[#F1F5F9] pb-16 md:pb-8">
      {/* Real-time Facebook Messenger-style 1-on-1 Audio & Video Call Overlay */}
      {callOverlayVisible && (
        <CallOverlay
          key={callOverlayKey}
          currentUser={currentUser}
          outgoingTarget={outgoingCallTarget}
          incomingCall={activeIncomingOrAcceptedCall}
          onAcceptCall={(call) => {
            setAcceptedCall(call);
            setIncomingCall(null);
          }}
          inviteCandidates={network.friends.length > 0 ? network.friends : allUsers}
          onCloseCall={() => {
            setOutgoingCallTarget(null);
            setAcceptedCall(null);
            setIncomingCall(null);
          }}
        />
      )}

      {/* Real-time Multi-Member Group Audio & Video Call Overlay */}
      {(activeGroupCall || incomingGroupCall) && (
        <GroupCallOverlay
          key={(activeGroupCall || incomingGroupCall)!.id}
          call={(activeGroupCall || incomingGroupCall)!}
          mode={activeGroupCall ? 'active' : 'incoming'}
          currentUser={currentUser}
          allUsers={allUsers}
          onAcceptIncoming={(accepted) => {
            setActiveGroupCall(accepted);
          }}
          onDeclineIncoming={(callId) => {
            setDeclinedGroupCallIds((prev) => {
              const next = new Set(prev);
              next.add(callId);
              return next;
            });
          }}
          onCallEnded={(endedCallId) => {
            setActiveGroupCall(null);
            setDeclinedGroupCallIds((prev) => {
              const next = new Set(prev);
              next.add(endedCallId);
              return next;
            });
          }}
        />
      )}

      {/* Bank-Grade Biometric / Face ID / PIN App Lock Overlay */}
      {appLocked && securityOverview && (
        <AppLockOverlay
          currentUser={currentUser}
          hasPin={securityOverview.config.hasPinConfigured}
          biometricEnabled={securityOverview.config.appLockBiometricEnabled}
          biometrics={securityOverview.biometrics}
          onUnlocked={() => {
            appUnlockedUidRef.current = currentUser.uid || '__unlocked__';
            setAppLocked(false);
          }}
          onSignOut={handleLogout}
        />
      )}

      {/* Instant Bank-Level Login Alert Banner (New Device / New Location / New IP) */}
      {liveSecurityAlert && (
        <div
          role="alert"
          className="fixed top-16 right-4 z-50 w-[92%] max-w-md rounded-2xl bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#991B1B] p-4 shadow-2xl flex items-start gap-3"
        >
          <span className="w-9 h-9 rounded-xl bg-[#DC2626] text-white flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </span>
          <div className="flex-1 min-w-0 space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-[#B91C1C] dark:text-[#FCA5A5]">
              Security Alert · {liveSecurityAlert.title}
            </p>
            <p className="text-xs text-[#7F1D1D] dark:text-[#FECACA] leading-relaxed">
              {liveSecurityAlert.message}
            </p>
            <div className="pt-1 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setLiveSecurityAlert(null);
                  navigateApp('security-center');
                }}
                className="text-xs font-bold text-[#DC2626] dark:text-[#F87171] hover:underline cursor-pointer"
              >
                Review in Security Center
              </button>
              <button
                type="button"
                onClick={() => setLiveSecurityAlert(null)}
                className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8] hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLiveSecurityAlert(null)}
            aria-label="Dismiss security alert"
            className="p-1 rounded-lg text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-black/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Real Firestore error banner (never hides failures!) */}
      {globalError && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-lg rounded-2xl bg-[#FEF2F2] dark:bg-[#3B181A] border border-[#FECACA] dark:border-[#7F1D1D] px-4 py-3 text-xs sm:text-sm text-[#B91C1C] dark:text-[#FCA5A5] shadow-xl flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1">{globalError}</span>
          <button
            type="button"
            onClick={() => setGlobalError(null)}
            aria-label="Dismiss error"
            className="p-0.5 rounded hover:bg-black/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Bar: Clean 3-zone contract */}
      <header className="sticky top-0 z-30 h-14 sm:h-16 bg-white/90 dark:bg-[#16191F]/90 backdrop-blur-xl border-b border-[#E5E8EE] dark:border-[#252A34]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => navigateApp('home')}
            className="text-2xl font-display font-extrabold tracking-tight text-[#1877F2] dark:text-[#3B82F6] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Verve
          </button>

          {/* Zone 2: 5 concise single-line text nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#4B5563] dark:text-[#9CA3AF]"
          >
            <button
              type="button"
              onClick={() => navigateApp('home')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                appView === 'home'
                  ? 'text-[#1877F2] dark:text-[#60A5FA] font-semibold border-b-2 border-[#1877F2] dark:border-[#60A5FA]'
                  : 'hover:text-[#111827] dark:hover:text-white'
              }`}
            >
              {appStrings.nav.home}
            </button>
            <button
              type="button"
              onClick={() => navigateApp('friends')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                appView === 'friends'
                  ? 'text-[#1877F2] dark:text-[#60A5FA] font-semibold border-b-2 border-[#1877F2] dark:border-[#60A5FA]'
                  : 'hover:text-[#111827] dark:hover:text-white'
              }`}
            >
              {appStrings.nav.friends}
              {pendingRequests > 0 ? ` (${pendingRequests})` : ''}
            </button>
            <button
              type="button"
              onClick={() => navigateApp('messages')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                appView === 'messages'
                  ? 'text-[#1877F2] dark:text-[#60A5FA] font-semibold border-b-2 border-[#1877F2] dark:border-[#60A5FA]'
                  : 'hover:text-[#111827] dark:hover:text-white'
              }`}
            >
              {appStrings.nav.messages}
              {unreadMessages > 0 ? ` (${unreadMessages})` : ''}
            </button>
            <button
              type="button"
              onClick={() => navigateApp('notifications')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                appView === 'notifications'
                  ? 'text-[#1877F2] dark:text-[#60A5FA] font-semibold border-b-2 border-[#1877F2] dark:border-[#60A5FA]'
                  : 'hover:text-[#111827] dark:hover:text-white'
              }`}
            >
              {appStrings.nav.notifications}
              {unreadNotifications > 0 ? ` (${unreadNotifications})` : ''}
            </button>
            <button
              type="button"
              onClick={() => navigateApp('menu')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                appView === 'menu' ||
                appView === 'settings' ||
                appView === 'security-center' ||
                appView === 'verification' ||
                appView === 'dashboard' ||
                appView === 'groups' ||
                appView === 'marketplace' ||
                appView === 'saved' ||
                appView === 'events' ||
                appView === 'pages' ||
                appView === 'memories' ||
                appView === 'birthdays' ||
                appView === 'reels' ||
                appView === 'activity'
                  ? 'text-[#1877F2] dark:text-[#60A5FA] font-semibold border-b-2 border-[#1877F2] dark:border-[#60A5FA]'
                  : 'hover:text-[#111827] dark:hover:text-white'
              }`}
            >
              {appStrings.nav.menu}
            </button>
          </nav>

          {/* Zone 3: Single primary profile action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => navigateApp('profile', currentUser.id)}
              className="inline-flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#2A2D32] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Avatar src={currentUser.avatar_url} name={currentUser.name} size="xs" />
              <span className="inline-flex items-center gap-1 text-sm font-semibold text-[#111827] dark:text-white max-w-[140px]">
                <span className="truncate">{currentUser.name}</span>
                {isVerified(currentUser.uid, currentUser.id) && <VerifiedBadge size="xs" />}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main 3-Column Responsive Workspace */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-5 lg:pt-6">
        <div className="flex items-start justify-center gap-6">
          {/* LEFT RAIL (Desktop) */}
          <aside className="hidden lg:flex flex-col gap-4 w-[260px] shrink-0 sticky top-[5.25rem]">
            {/* Account Summary Card */}
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="h-14 w-full bg-[#1E293B] relative overflow-hidden">
                {currentUser.cover_url && (
                  <CoverImage
                    src={currentUser.cover_url}
                    alt=""
                    className="w-full h-full object-cover opacity-90"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/35 to-transparent" />
              </div>
              <div className="px-4 pb-4 -mt-6 relative space-y-3">
                <button
                  type="button"
                  onClick={() => navigateApp('profile', currentUser.id)}
                  className="flex flex-col items-start gap-2 w-full text-left group cursor-pointer"
                >
                  <div className="rounded-full p-0.5 bg-white dark:bg-[#16191F]">
                    <Avatar src={currentUser.avatar_url} name={currentUser.name} size="md" />
                  </div>
                  <div className="min-w-0 w-full">
                    <p className="inline-flex items-center gap-1.5 max-w-full font-display font-bold text-[15px] text-[#0F172A] dark:text-white group-hover:underline">
                      <span className="truncate">{currentUser.name}</span>
                      {isVerified(currentUser.uid, currentUser.id) && <VerifiedBadge size="sm" />}
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] truncate">
                      {isVerified(currentUser.uid, currentUser.id)
                        ? 'Verified Account'
                        : currentUser.work || 'View & edit profile'}
                    </p>
                  </div>
                </button>

                {currentUser.bio && (
                  <p className="text-xs text-[#475569] dark:text-[#94A3B8] line-clamp-2 leading-relaxed">
                    {currentUser.bio}
                  </p>
                )}

                <div className="pt-2.5 border-t border-[#E5E8EE] dark:border-[#252A34] flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                  <span>
                    <strong className="text-[#0F172A] dark:text-white font-semibold">
                      {network.friends.length}
                    </strong>{' '}
                    friends
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    <strong className="text-[#0F172A] dark:text-white font-semibold">
                      {network.followingIds.length}
                    </strong>{' '}
                    following
                  </span>
                </div>
              </div>
            </div>

            {/* Preferences & Sign Out */}
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-2 space-y-1 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <button
                type="button"
                onClick={() => navigateApp('menu')}
                className={`w-full px-3 py-2.5 rounded-xl flex items-center gap-2.5 text-sm font-medium transition-colors cursor-pointer ${
                  appView === 'menu'
                    ? 'bg-[#1877F2]/10 text-[#1877F2] dark:text-[#60A5FA] font-semibold'
                    : 'text-[#374151] dark:text-[#D1D5DB] hover:bg-[#F0F2F5] dark:hover:bg-[#24262B]'
                }`}
              >
                <Menu className="w-4 h-4" />
                <span>Menu &amp; Shortcuts</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setVerificationInitialTab('request');
                  navigateApp('verification');
                }}
                className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 text-sm font-medium transition-colors cursor-pointer ${
                  appView === 'verification'
                    ? 'bg-[#EFF6FF] dark:bg-[#1E3A8A]/45 text-[#1877F2] dark:text-[#60A5FA] font-semibold'
                    : 'text-[#374151] dark:text-[#D1D5DB] hover:bg-[#F0F2F5] dark:hover:bg-[#24262B]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <VerifiedBadge size="sm" />
                  <span className="truncate">Blue Verification</span>
                </span>
                {isVerified(currentUser.uid, currentUser.id) ? (
                  <span className="text-[11px] font-bold text-[#1877F2] dark:text-[#60A5FA] shrink-0">
                    Verified
                  </span>
                ) : myVerificationStatus?.isAdmin ? (
                  <span className="text-[11px] font-bold text-[#1877F2] dark:text-[#60A5FA] shrink-0">
                    Admin
                  </span>
                ) : null}
              </button>

              <button
                type="button"
                onClick={() => navigateApp('security-center')}
                className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 text-sm font-medium transition-colors cursor-pointer ${
                  appView === 'security-center'
                    ? 'bg-[#ECFDF5] dark:bg-[#052E16]/60 text-[#15803D] dark:text-[#4ADE80] font-semibold'
                    : 'text-[#374151] dark:text-[#D1D5DB] hover:bg-[#F0F2F5] dark:hover:bg-[#24262B]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <ShieldCheck
                    className={`w-4 h-4 shrink-0 ${
                      securityOverview && securityOverview.score < 50
                        ? 'text-[#DC2626] dark:text-[#F87171]'
                        : 'text-[#16A34A] dark:text-[#4ADE80]'
                    }`}
                  />
                  <span className="truncate">Security Center</span>
                </span>
                {securityOverview && (
                  <span
                    className={`text-xs font-bold tabular-nums shrink-0 ${
                      securityOverview.score >= 80
                        ? 'text-[#16A34A] dark:text-[#4ADE80]'
                        : securityOverview.score >= 50
                          ? 'text-[#D97706] dark:text-[#FBBF24]'
                          : 'text-[#DC2626] dark:text-[#F87171]'
                    }`}
                  >
                    {securityOverview.score}%
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setSettingsSection('account');
                  navigateApp('settings');
                }}
                className={`w-full px-3 py-2.5 rounded-xl flex items-center gap-2.5 text-sm font-medium transition-colors cursor-pointer ${
                  appView === 'settings'
                    ? 'bg-[#1877F2]/10 text-[#1877F2] dark:text-[#60A5FA] font-semibold'
                    : 'text-[#374151] dark:text-[#D1D5DB] hover:bg-[#F0F2F5] dark:hover:bg-[#24262B]'
                }`}
              >
                <Settings className="w-4 h-4" />
                <span>{appStrings.nav.settings}</span>
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                className="w-full px-3 py-2.5 rounded-xl flex items-center justify-between text-sm font-medium text-[#374151] dark:text-[#D1D5DB] hover:bg-[#F0F2F5] dark:hover:bg-[#24262B] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  <span>{theme === 'dark' ? appStrings.nav.lightMode : appStrings.nav.darkMode}</span>
                </span>
              </button>

              <button
                type="button"
                onClick={handleLogout}
                className="w-full px-3 py-2.5 rounded-xl flex items-center gap-2.5 text-sm font-medium text-[#DC2626] dark:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#3B181A]/50 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>{appStrings.nav.signOut}</span>
              </button>
            </div>
          </aside>

          {/* CENTER VIEWPORT */}
          <main
            className={`flex-1 min-w-0 ${
              appView === 'security-center' || appView === 'verification'
                ? 'max-w-[980px]'
                : appView === 'settings'
                  ? 'max-w-[920px]'
                  : appView === 'profile' ||
                      appView === 'messages' ||
                      appView === 'groups' ||
                      appView === 'pages'
                    ? 'max-w-[820px]'
                    : 'max-w-[660px]'
            }`}
          >
            {/* Mobile quick theme & sign-out strip when viewing Profile */}
            {appView === 'profile' && resolvedProfileId === currentUser.id && (
              <div className="lg:hidden flex items-center justify-end gap-2 mb-3">
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#1C1E21] border border-[#E4E6EB] dark:border-[#2E3035] text-xs font-medium text-[#374151] dark:text-[#D1D5DB] cursor-pointer"
                >
                  {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#1C1E21] border border-[#E4E6EB] dark:border-[#2E3035] text-xs font-medium text-[#DC2626] dark:text-[#F87171] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            )}

            {/* HOME FEED */}
            {appView === 'home' && (
              <div className="space-y-4">
                {/* Single Facebook-style Home Top Search Bar: [Profile Photo] [Search...] [Bell] [Messenger] */}
                <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl px-3 py-2.5 flex items-center gap-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  <button
                    type="button"
                    onClick={() => navigateApp('profile', currentUser.id)}
                    aria-label="Open my profile"
                    className="shrink-0 rounded-full cursor-pointer"
                  >
                    <Avatar src={currentUser.avatar_url} name={currentUser.name} size="sm" />
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateApp('search')}
                    aria-label="Search people and pages"
                    className="flex-1 min-w-0 h-10 px-3.5 rounded-full bg-[#F0F2F5] dark:bg-[#0E1014] hover:bg-[#E4E6EB] dark:hover:bg-[#1E222B] flex items-center gap-2 text-left text-sm text-[#64748B] dark:text-[#94A3B8] transition-colors cursor-pointer"
                  >
                    <Search className="w-4 h-4 shrink-0" />
                    <span className="truncate">{appStrings.nav.search}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateApp('notifications')}
                    aria-label="Open notifications"
                    className="relative w-10 h-10 rounded-full bg-[#F0F2F5] dark:bg-[#232732] hover:bg-[#E4E6EB] dark:hover:bg-[#2E3442] text-[#0F172A] dark:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                  >
                    <Bell className="w-[18px] h-[18px]" />
                    {unreadNotifications > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#EF4444] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                        {unreadNotifications > 99 ? '99+' : unreadNotifications}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateApp('messages')}
                    aria-label="Open Messenger"
                    className="relative w-10 h-10 rounded-full bg-[#F0F2F5] dark:bg-[#232732] hover:bg-[#E4E6EB] dark:hover:bg-[#2E3442] text-[#0F172A] dark:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                  >
                    <MessageSquare className="w-[18px] h-[18px]" />
                    {unreadMessages > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#1877F2] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                        {unreadMessages > 99 ? '99+' : unreadMessages}
                      </span>
                    )}
                  </button>
                </div>

                <StoriesBar
                  currentUser={currentUser}
                  hiddenUserUids={hiddenUserUids}
                  onOpenProfile={(uid) => navigateApp('profile', uid)}
                />

                <PostComposer
                  currentUser={currentUser}
                  defaultPostPrivacy={userSettings.postPrivacy}
                  onOpenProfile={(uid) => navigateApp('profile', uid)}
                  onPostCreated={(newPost) => {
                    setPosts((prev) =>
                      prev.some((p) => p.id === newPost.id) ? prev : [newPost, ...prev],
                    );
                  }}
                />

                {/* Feed filter bar */}
                <div className="flex items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#1C1E21] border border-[#E4E6EB] dark:border-[#2E3035]">
                    <button
                      type="button"
                      onClick={() => setFeedFilter('all')}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        feedFilter === 'all'
                          ? 'bg-[#1877F2] text-white'
                          : 'text-[#65676B] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white'
                      }`}
                    >
                      All Updates
                    </button>
                    <button
                      type="button"
                      onClick={() => setFeedFilter('following')}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        feedFilter === 'following'
                          ? 'bg-[#1877F2] text-white'
                          : 'text-[#65676B] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white'
                      }`}
                    >
                      Friends &amp; Following
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={toggleTheme}
                    aria-label="Toggle theme"
                    className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#1C1E21] border border-[#E4E6EB] dark:border-[#2E3035] text-xs font-medium text-[#374151] dark:text-[#D1D5DB] cursor-pointer"
                  >
                    {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                    <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
                  </button>
                </div>

                {/* Feed list */}
                {loadingPosts ? (
                  <div className="space-y-4">
                    {[1, 2].map((i) => (
                      <div
                        key={i}
                        className="bg-white dark:bg-[#1C1E21] border border-[#E4E6EB] dark:border-[#2E3035] rounded-2xl p-5 animate-pulse space-y-3"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-[#E4E6EB] dark:bg-[#2A2D32]" />
                          <div className="space-y-1.5">
                            <div className="w-32 h-3.5 bg-[#E4E6EB] dark:bg-[#2A2D32] rounded" />
                            <div className="w-20 h-3 bg-[#E4E6EB] dark:bg-[#2A2D32] rounded" />
                          </div>
                        </div>
                        <div className="w-full h-16 bg-[#E4E6EB] dark:bg-[#2A2D32] rounded-xl" />
                      </div>
                    ))}
                  </div>
                ) : visiblePosts.length === 0 ? (
                  <div className="bg-white dark:bg-[#1C1E21] border border-[#E4E6EB] dark:border-[#2E3035] rounded-2xl p-10 text-center space-y-2">
                    <p className="text-base font-display font-semibold text-[#111827] dark:text-white">
                      {feedFilter === 'following'
                        ? 'No posts from friends or people you follow yet'
                        : 'No posts yet'}
                    </p>
                    <p className="text-sm text-[#65676B] dark:text-[#9CA3AF]">
                      {feedFilter === 'following'
                        ? 'Connect with people in Friends or switch to All Updates.'
                        : 'Share your first text, photo, or video above — it saves permanently to Cloud Firestore.'}
                    </p>
                    {feedFilter === 'following' && (
                      <button
                        type="button"
                        onClick={() => navigateApp('friends')}
                        className="mt-2 px-4 py-2 rounded-xl bg-[#1877F2] text-white text-xs font-semibold cursor-pointer"
                      >
                        Find Friends
                      </button>
                    )}
                  </div>
                ) : (
                  visiblePosts.map((post) => (
                    <PostCard
                      key={post.id}
                      post={post}
                      currentUser={currentUser}
                      isFollowingAuthor={network.followingIds.includes(post.user_id)}
                      onOpenProfile={(uid) => navigateApp('profile', uid)}
                      onOpenPage={handleOpenPage}
                      onToggleLike={handleToggleLike}
                      onToggleSave={handleToggleSave}
                      onHidePost={handleHidePost}
                      onToggleFollowAuthor={handleToggleFollowAuthor}
                      onCommentAdded={handleCommentAdded}
                      onCommentDeleted={handleCommentDeleted}
                      onDeletePost={handleDeletePost}
                    />
                  ))
                )}
              </div>
            )}

            {/* UNIFIED REAL-TIME FIRESTORE SEARCH PAGE (People + Pages) */}
            {appView === 'search' && (
              <SearchPageView
                currentUser={currentUser}
                allUsers={visibleUsers}
                pages={pages}
                network={filteredNetwork}
                onlineUserIds={onlineUserIds}
                onBack={() => navigateApp('home')}
                onOpenProfile={(uid) => navigateApp('profile', uid)}
                onOpenChat={handleOpenChat}
                onOpenPage={handleOpenPage}
              />
            )}

            {/* PROFILE VIEW */}
            {appView === 'profile' && (
              <ProfileView
                profileId={resolvedProfileId}
                currentUser={currentUser}
                allUsers={allUsers}
                allPosts={decoratedPosts}
                pages={pages}
                network={filteredNetwork}
                myBlockedUids={myBlockedUids}
                blockedByOthersUids={blockedByOthersUids}
                defaultPostPrivacy={userSettings.postPrivacy}
                onOpenBlockedSettings={() => {
                  setSettingsSection('privacy');
                  navigateApp('settings');
                }}
                onGoHome={() => navigateApp('home')}
                onUserUpdated={handleUserUpdated}
                onOpenProfile={(uid) => navigateApp('profile', uid)}
                onOpenPage={handleOpenPage}
                onOpenPagesHub={() => {
                  setActivePageId(null);
                  navigateApp('pages');
                }}
                onOpenChat={handleOpenChat}
                onStartCall={handleStartCall}
                onOpenAccountsCentre={() => {
                  setSettingsSection('account');
                  navigateApp('settings');
                }}
                onNetworkChanged={() => {}}
                onPostMutated={() => {}}
                onPostCreated={(newPost) => {
                  setPosts((prev) =>
                    prev.some((p) => p.id === newPost.id) ? prev : [newPost, ...prev],
                  );
                }}
                onToggleLikePost={handleToggleLike}
                onToggleSavePost={handleToggleSave}
                onHidePost={handleHidePost}
                onToggleFollowAuthor={handleToggleFollowAuthor}
                onCommentAddedPost={handleCommentAdded}
                onCommentDeletedPost={handleCommentDeleted}
                onDeletePostItem={handleDeletePost}
              />
            )}

            {/* FRIENDS VIEW */}
            {appView === 'friends' && (
              <FriendsView
                currentUser={currentUser}
                network={filteredNetwork}
                onlineUserIds={onlineUserIds}
                onRefresh={() => {}}
                onOpenProfile={(uid) => navigateApp('profile', uid)}
                onOpenChat={handleOpenChat}
                onStartCall={handleStartCall}
              />
            )}

            {/* MESSAGES & REAL-TIME GROUP CHATS VIEW */}
            {(appView === 'messages' || appView === 'groups') && (
              <MessagesPage
                currentUser={currentUser}
                allUsers={visibleUsers}
                friends={filteredNetwork.friends}
                conversations={filteredConversations}
                groups={groups}
                activeGroupCalls={activeGroupCallsList}
                activeGroupCallId={activeGroupCall?.id || null}
                activePeer={activeChatPeer}
                activeGroupId={activeGroupId}
                messagesByPeer={messagesByPeer}
                onlineUserIds={onlineUserIds}
                presenceByUid={presenceByUid}
                typingUsers={typingUsers}
                initialListMode={appView === 'groups' ? 'groups' : undefined}
                onSelectPeer={(peer) => {
                  setActiveChatPeer(peer);
                  markPeerMessagesRead(peer.id);
                }}
                onSelectGroup={(gid) => setActiveGroupId(gid)}
                onSendMessage={handleSendMessage}
                onTyping={handleTyping}
                onOpenProfile={(uid) => navigateApp('profile', uid)}
                onStartCall={handleStartCall}
                onStartGroupCall={handleStartGroupCall}
                onJoinGroupCall={handleJoinGroupCall}
              />
            )}

            {/* NOTIFICATIONS VIEW */}
            {appView === 'notifications' && (
              <NotificationsPage
                notifications={visibleNotifications}
                onMarkAllRead={handleMarkAllRead}
                onNotificationClick={handleNotificationClick}
              />
            )}

            {/* FACEBOOK-STYLE MENU VIEW */}
            {appView === 'menu' && (
              <MenuView
                currentUser={currentUser}
                theme={theme}
                securityScore={securityOverview?.score ?? null}
                onToggleTheme={toggleTheme}
                onNavigate={navigateApp}
                onSwitchedAccount={(switchedUser) => {
                  resetSecuritySessionId();
                  appUnlockedUidRef.current = null;
                  setAppLocked(false);
                  setSecurityOverview(null);
                  setCurrentUser(switchedUser);
                  setFloatingChatOpen(false);
                  setActiveChatPeer(null);
                  setMessagesByPeer({});
                  navigateApp('home');
                }}
                onAddAccount={handleAddAccount}
                onLogout={handleLogout}
                onOpenSettingsSection={(section) => {
                  setSettingsSection(section);
                  navigateApp('settings');
                }}
              />
            )}

            {/* PROFESSIONAL SETTINGS & PRIVACY CENTER */}
            {appView === 'settings' && (
              <SettingsView
                currentUser={currentUser}
                initialSection={settingsSection}
                userSettings={userSettings}
                theme={theme}
                language={userSettings.language}
                blockedUsers={myBlockedUsers}
                onSetTheme={applyTheme}
                onSettingsUpdated={setUserSettings}
                onUserUpdated={handleUserUpdated}
                onBackToMenu={() => navigateApp('menu')}
                onOpenProfile={() => navigateApp('profile', currentUser.id)}
                onOpenSecurityCenter={() => navigateApp('security-center')}
                securityScore={securityOverview?.score ?? null}
                verificationStatus={myVerificationStatus}
                onOpenVerification={(tab) => {
                  setVerificationInitialTab(tab || 'request');
                  navigateApp('verification');
                }}
                onVerificationUpdated={refreshMyVerificationStatus}
                onLogout={handleLogout}
                onAccountDeleted={handleAccountDeleted}
              />
            )}

            {/* FACEBOOK-STYLE BLUE VERIFICATION CENTER & ADMIN PANEL */}
            {appView === 'verification' && (
              <VerificationCenterView
                currentUser={currentUser}
                initialTab={verificationInitialTab}
                onBack={() => navigateApp('menu')}
                onStatusChanged={(next) => setMyVerificationStatus(next)}
              />
            )}

            {/* ULTRA PROFESSIONAL BANK-LEVEL SECURITY CENTER */}
            {appView === 'security-center' && (
              <SecurityCenterView
                currentUser={currentUser}
                onBack={() => navigateApp('menu')}
                onLockNow={() => setAppLocked(true)}
                onForceSignOut={handleLogout}
                onOverviewChange={(next) => setSecurityOverview(next)}
              />
            )}

            {/* MENU SHORTCUT HUB VIEWS */}
            {appView === 'dashboard' && (
              <DashboardView
                currentUser={currentUser}
                posts={decoratedPosts}
                network={network}
                onBack={() => navigateApp('menu')}
                onOpenProfile={(uid) => navigateApp('profile', uid)}
              />
            )}

            {appView === 'saved' && (
              <SavedPostsView
                currentUser={currentUser}
                posts={decoratedPosts}
                followingIds={network.followingIds}
                onBack={() => navigateApp('menu')}
                onOpenProfile={(uid) => navigateApp('profile', uid)}
                onOpenPage={handleOpenPage}
                onToggleLike={handleToggleLike}
                onToggleSave={handleToggleSave}
                onHidePost={handleHidePost}
                onToggleFollowAuthor={handleToggleFollowAuthor}
                onCommentAdded={handleCommentAdded}
                onCommentDeleted={handleCommentDeleted}
                onDeletePost={handleDeletePost}
              />
            )}

            {appView === 'marketplace' && (
              <MarketplaceView
                onBack={() => navigateApp('menu')}
                onMessageSeller={(sellerId, sellerName, sellerAvatar) => {
                  const found = allUsers.find((u) => u.id === sellerId);
                  handleOpenChat(
                    found || {
                      id: sellerId,
                      name: sellerName,
                      avatar_url: sellerAvatar,
                      email: null,
                      phone: null,
                      bio: '',
                      location: '',
                      work: '',
                      cover_url: '',
                      created_at: '',
                    },
                  );
                }}
              />
            )}

            {appView === 'events' && <EventsView onBack={() => navigateApp('menu')} />}

            {/* FACEBOOK-STYLE PAGES HUB & PAGE PROFILES */}
            {appView === 'pages' && (
              <PagesHubView
                currentUser={currentUser}
                allUsers={allUsers}
                pages={pages}
                allPosts={decoratedPosts}
                activePageId={activePageId}
                followingIds={network.followingIds}
                onSelectPage={(pid) => {
                  setActivePageId(pid);
                  const url = pid ? `/pages?page=${encodeURIComponent(pid)}` : '/pages';
                  window.history.pushState({}, '', url);
                }}
                onBack={() => {
                  setActivePageId(null);
                  navigateApp('menu');
                }}
                onOpenProfile={(uid) => navigateApp('profile', uid)}
                onPostCreated={(newPost) => {
                  setPosts((prev) =>
                    prev.some((p) => p.id === newPost.id) ? prev : [newPost, ...prev],
                  );
                }}
                onToggleLike={handleToggleLike}
                onToggleSave={handleToggleSave}
                onHidePost={handleHidePost}
                onToggleFollowAuthor={handleToggleFollowAuthor}
                onCommentAdded={handleCommentAdded}
                onCommentDeleted={handleCommentDeleted}
                onDeletePost={handleDeletePost}
              />
            )}

            {appView === 'reels' && (
              <ReelsView
                posts={decoratedPosts}
                onBack={() => navigateApp('menu')}
                onToggleLike={handleToggleLike}
                onOpenProfile={(uid) => navigateApp('profile', uid)}
              />
            )}

            {appView === 'memories' && (
              <MemoriesView
                currentUser={currentUser}
                posts={decoratedPosts}
                onBack={() => navigateApp('menu')}
                onOpenProfile={(uid) => navigateApp('profile', uid)}
                onOpenPage={handleOpenPage}
                onToggleLike={handleToggleLike}
                onToggleSave={handleToggleSave}
                onHidePost={handleHidePost}
                onCommentAdded={handleCommentAdded}
                onCommentDeleted={handleCommentDeleted}
                onDeletePost={handleDeletePost}
              />
            )}

            {appView === 'birthdays' && (
              <BirthdaysView
                network={network}
                onBack={() => navigateApp('menu')}
                onOpenProfile={(uid) => navigateApp('profile', uid)}
                onSendWish={async (user, text) => {
                  await handleSendMessage(user.id, {content: text, messageType: 'text'});
                }}
              />
            )}

            {appView === 'activity' && <ActivityLogView onBack={() => navigateApp('menu')} />}
          </main>

          {/* RIGHT REAL-TIME CHAT & NOTIFICATIONS RAIL (Desktop) */}
          {appView !== 'messages' &&
            appView !== 'groups' &&
            appView !== 'settings' &&
            appView !== 'security-center' &&
            appView !== 'verification' && (
            <aside className="hidden xl:block w-[300px] shrink-0 sticky top-[5.25rem]">
              <RightRailPanel
                conversations={filteredConversations}
                notifications={visibleNotifications}
                onlineUserIds={onlineUserIds}
                onSelectChat={handleOpenChat}
                onMarkAllRead={handleMarkAllRead}
                onNotificationClick={handleNotificationClick}
              />
            </aside>
          )}
        </div>
      </div>

      {/* Desktop Floating Real-Time Chat Drawer (with Rich Messenger Input + Audio & Video Call buttons) */}
      {floatingChatOpen && activeChatPeer && appView !== 'messages' && appView !== 'groups' && (
        <div className="hidden lg:block fixed bottom-0 right-6 z-40">
          <ChatConversationWindow
            compact
            peer={activeChatPeer}
            currentUser={currentUser}
            messages={messagesByPeer[activeChatPeer.id] || []}
            isPeerOnline={onlineSet.has(activeChatPeer.id)}
            peerLastSeen={activeChatPeer.uid ? presenceByUid[activeChatPeer.uid]?.lastSeen : undefined}
            isPeerTyping={Boolean(typingUsers[activeChatPeer.id])}
            onSendMessage={handleSendMessage}
            onTyping={handleTyping}
            onOpenProfile={(uid) => navigateApp('profile', uid)}
            onStartCall={handleStartCall}
            onClose={() => setFloatingChatOpen(false)}
            forwardUsers={visibleUsers}
            forwardGroups={groups}
            messageBlockReason={getPeerMessageBlockReason(activeChatPeer)}
            callBlockReason={getPeerCallBlockReason(activeChatPeer)}
          />
        </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-white/90 dark:bg-[#16191F]/90 backdrop-blur-xl border-t border-[#E5E8EE] dark:border-[#252A34] grid grid-cols-5 items-center"
      >
        <button
          type="button"
          onClick={() => navigateApp('home')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            appView === 'home'
              ? 'text-[#1877F2] dark:text-[#60A5FA]'
              : 'text-[#65676B] dark:text-[#9CA3AF]'
          }`}
        >
          <Home className="w-5 h-5" />
          <span>{appStrings.nav.home}</span>
        </button>

        <button
          type="button"
          onClick={() => navigateApp('friends')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            appView === 'friends'
              ? 'text-[#1877F2] dark:text-[#60A5FA]'
              : 'text-[#65676B] dark:text-[#9CA3AF]'
          }`}
        >
          <Users className="w-5 h-5" />
          <span>
            {appStrings.nav.friends}
            {pendingRequests > 0 ? ` (${pendingRequests})` : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={() => navigateApp('messages')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            appView === 'messages'
              ? 'text-[#1877F2] dark:text-[#60A5FA]'
              : 'text-[#65676B] dark:text-[#9CA3AF]'
          }`}
        >
          <MessageSquare className="w-5 h-5" />
          <span>
            {appStrings.nav.messages}
            {unreadMessages > 0 ? ` (${unreadMessages})` : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={() => navigateApp('notifications')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            appView === 'notifications'
              ? 'text-[#1877F2] dark:text-[#60A5FA]'
              : 'text-[#65676B] dark:text-[#9CA3AF]'
          }`}
        >
          <Bell className="w-5 h-5" />
          <span>
            {appStrings.nav.notifications}
            {unreadNotifications > 0 ? ` (${unreadNotifications})` : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={() => navigateApp('menu')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            appView === 'menu' ||
            appView === 'settings' ||
            appView === 'security-center' ||
            appView === 'verification'
              ? 'text-[#1877F2] dark:text-[#60A5FA]'
              : 'text-[#65676B] dark:text-[#9CA3AF]'
          }`}
        >
          <Menu className="w-5 h-5" />
          <span>{appStrings.nav.menu}</span>
        </button>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <VerifiedUsersProvider>
      <AppShell />
    </VerifiedUsersProvider>
  );
}
