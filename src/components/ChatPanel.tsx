import {useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCheck,
  Heart,
  MessageCircle,
  MessageSquare,
  Phone,
  Plus,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import {formatRelativeTime} from '../lib/api';
import {formatFirestoreErrorMessage} from '../lib/firebase';
import {deleteMessagePermanent} from '../lib/firestoreStore';
import {formatCallParticipantsSummary} from '../lib/groupService';
import type {
  CallType,
  ChatGroupDoc,
  ChatMessage,
  ConversationSummary,
  GroupCallDoc,
  NotificationItem,
  PresenceRecord,
  UserProfile,
} from '../types';
import {ChatInputBar, type OutgoingChatPayload} from './ChatInputBar';
import {ChatMessageBubble, type UnifiedBubbleMessage} from './ChatMessageBubble';
import {ForwardMediaModal} from './ForwardMediaModal';
import {CreateGroupModal, GroupChatWindow} from './GroupChatComponents';
import {Avatar} from './MediaImage';
import {useVerifiedUsers, VerifiedBadge} from './VerifiedBadge';

interface RightRailProps {
  conversations: ConversationSummary[];
  notifications: NotificationItem[];
  onlineUserIds: number[];
  onSelectChat: (user: UserProfile) => void;
  onMarkAllRead: () => void;
  onNotificationClick: (notif: NotificationItem) => void;
}

export function RightRailPanel({
  conversations,
  notifications,
  onlineUserIds,
  onSelectChat,
  onMarkAllRead,
  onNotificationClick,
}: RightRailProps) {
  const {isVerified} = useVerifiedUsers();
  const [panelTab, setPanelTab] = useState<'chats' | 'notifications'>('chats');
  const onlineSet = new Set(onlineUserIds);
  const unreadNotifCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] shadow-[0_1px_2px_rgba(15,23,42,0.04)] rounded-2xl overflow-hidden flex flex-col max-h-[calc(100vh-6rem)]">
      {/* Switcher */}
      <div className="p-3 border-b border-[#E5E8EE] dark:border-[#252A34]">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F4F6F9] dark:bg-[#0E1014]">
          <button
            type="button"
            onClick={() => setPanelTab('chats')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              panelTab === 'chats'
                ? 'bg-white dark:bg-[#232732] text-[#0F172A] dark:text-white shadow-xs'
                : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            Chats
          </button>
          <button
            type="button"
            onClick={() => setPanelTab('notifications')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              panelTab === 'notifications'
                ? 'bg-white dark:bg-[#232732] text-[#0F172A] dark:text-white shadow-xs'
                : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            Alerts{unreadNotifCount > 0 ? ` (${unreadNotifCount})` : ''}
          </button>
        </div>
      </div>

      {/* Chats list */}
      {panelTab === 'chats' && (
        <div className="overflow-y-auto divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
          {conversations.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
              No contacts available yet.
            </div>
          ) : (
            conversations.map((conv) => (
              <button
                key={conv.user.id}
                type="button"
                onClick={() => onSelectChat(conv.user)}
                className="w-full px-3.5 py-3 flex items-center gap-3 hover:bg-[#F8FAFC] dark:hover:bg-[#1E222B] transition-colors text-left cursor-pointer"
              >
                <Avatar
                  src={conv.user.avatar_url}
                  name={conv.user.name}
                  size="sm"
                  online={onlineSet.has(conv.user.id)}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 min-w-0 text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      <span className="truncate">{conv.user.name}</span>
                      {isVerified(conv.user.uid, conv.user.id) && <VerifiedBadge size="xs" />}
                    </span>
                    {conv.last_message_at && (
                      <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums shrink-0">
                        {formatRelativeTime(conv.last_message_at)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] truncate">
                      {conv.last_message || 'Start a conversation'}
                    </p>
                    {conv.unread_count > 0 && (
                      <span className="text-[11px] font-bold text-[#1877F2] dark:text-[#60A5FA] tabular-nums shrink-0">
                        {conv.unread_count} new
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      )}

      {/* Notifications list */}
      {panelTab === 'notifications' && (
        <div className="flex flex-col min-h-0 flex-1">
          {unreadNotifCount > 0 && (
            <div className="px-3.5 py-2 border-b border-[#E5E8EE] dark:border-[#252A34] flex items-center justify-between">
              <span className="text-xs text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                {unreadNotifCount} unread
              </span>
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1877F2] dark:text-[#60A5FA] hover:underline cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark all read</span>
              </button>
            </div>
          )}

          <div className="overflow-y-auto divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
            {notifications.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                You are all caught up.
              </div>
            ) : (
              notifications.map((notif) => (
                <button
                  key={notif.id}
                  type="button"
                  onClick={() => onNotificationClick(notif)}
                  className={`w-full px-3.5 py-3 flex items-start gap-2.5 text-left hover:bg-[#F8FAFC] dark:hover:bg-[#1E222B] transition-colors cursor-pointer ${
                    !notif.read ? 'bg-[#1877F2]/5 dark:bg-[#3B82F6]/10' : ''
                  }`}
                >
                  {notif.actor_name ? (
                    <Avatar src={notif.actor_avatar} name={notif.actor_name} size="sm" />
                  ) : notif.type === 'verification_approved' ? (
                    <div className="w-9 h-9 rounded-full bg-[#EFF6FF] dark:bg-[#1E3A8A]/40 flex items-center justify-center shrink-0">
                      <VerifiedBadge size="md" />
                    </div>
                  ) : notif.type === 'verification_rejected' ? (
                    <div className="w-9 h-9 rounded-full bg-[#FEF2F2] dark:bg-[#3B181A] text-[#DC2626] dark:text-[#F87171] flex items-center justify-center shrink-0">
                      <AlertCircle className="w-4 h-4" />
                    </div>
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-[#1877F2]/12 text-[#1877F2] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
                      <Bell className="w-4 h-4" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-[#0F172A] dark:text-[#E2E8F0] leading-snug">
                      {notif.message}
                    </p>
                    <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1 block tabular-nums">
                      {formatRelativeTime(notif.created_at)}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface ChatWindowProps {
  peer: UserProfile;
  currentUser: UserProfile;
  messages: ChatMessage[];
  isPeerOnline: boolean;
  peerLastSeen?: string;
  isPeerTyping: boolean;
  onSendMessage: (peerId: number, payload: OutgoingChatPayload) => Promise<void>;
  onTyping: (peerId: number, isTyping: boolean) => void;
  onOpenProfile: (userId: number) => void;
  onStartCall?: (peer: UserProfile, type: CallType) => void;
  onClose?: () => void;
  compact?: boolean;
  forwardUsers?: UserProfile[];
  forwardGroups?: ChatGroupDoc[];
  messageBlockReason?: string | null;
  callBlockReason?: string | null;
}

export function ChatConversationWindow({
  peer,
  currentUser,
  messages,
  isPeerOnline,
  peerLastSeen,
  isPeerTyping,
  onSendMessage,
  onTyping,
  onOpenProfile,
  onStartCall,
  onClose,
  compact = false,
  forwardUsers = [],
  forwardGroups = [],
  messageBlockReason = null,
  callBlockReason = null,
}: ChatWindowProps) {
  const {isVerified} = useVerifiedUsers();
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const [forwardingMessage, setForwardingMessage] = useState<UnifiedBubbleMessage | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({behavior: 'smooth'});
  }, [messages.length, isPeerTyping]);

  async function handleDeleteDirectMessage(msg: UnifiedBubbleMessage) {
    if (!msg.docId) return;
    setActionError(null);
    try {
      await deleteMessagePermanent(msg.docId, msg.mediaUrl);
    } catch (err) {
      setActionError(formatFirestoreErrorMessage(err));
    }
  }

  const statusText = isPeerTyping
    ? 'Typing...'
    : isPeerOnline
      ? 'Active now'
      : peerLastSeen
        ? `Active ${formatRelativeTime(peerLastSeen)}`
        : 'Offline';

  return (
    <div
      className={`bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] flex flex-col overflow-hidden ${
        compact
          ? 'w-[350px] h-[470px] rounded-t-2xl shadow-xl shadow-slate-900/10 dark:shadow-black/40'
          : 'h-[620px] rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
      }`}
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[#E5E8EE] dark:border-[#252A34] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onOpenProfile(peer.id)}
          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
        >
          <Avatar src={peer.avatar_url} name={peer.name} size="sm" online={isPeerOnline} />
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1 max-w-full font-display font-semibold text-sm text-[#0F172A] dark:text-white hover:underline">
              <span className="truncate">{peer.name}</span>
              {isVerified(peer.uid, peer.id) && <VerifiedBadge size="xs" />}
            </span>
            <span
              className={`text-[11px] block truncate ${
                isPeerTyping
                  ? 'text-[#1877F2] dark:text-[#60A5FA] font-semibold'
                  : isPeerOnline
                    ? 'text-[#16A34A] dark:text-[#4ADE80]'
                    : 'text-[#64748B] dark:text-[#94A3B8]'
              }`}
            >
              {statusText}
            </span>
          </div>
        </button>

        {/* Messenger-style Audio Call, Video Call & Close icons */}
        <div className="flex items-center gap-1 shrink-0">
          {onStartCall && (
            <>
              <button
                type="button"
                disabled={Boolean(callBlockReason)}
                onClick={() => !callBlockReason && onStartCall(peer, 'audio')}
                title={callBlockReason || 'Start Audio Call'}
                aria-label={`Audio call ${peer.name}`}
                className="w-9 h-9 rounded-full text-[#1877F2] dark:text-[#60A5FA] hover:bg-[#1877F2]/10 dark:hover:bg-[#3B82F6]/15 flex items-center justify-center transition-colors disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
              >
                <Phone className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                disabled={Boolean(callBlockReason)}
                onClick={() => !callBlockReason && onStartCall(peer, 'video')}
                title={callBlockReason || 'Start Video Call'}
                aria-label={`Video call ${peer.name}`}
                className="w-9 h-9 rounded-full text-[#1877F2] dark:text-[#60A5FA] hover:bg-[#1877F2]/10 dark:hover:bg-[#3B82F6]/15 flex items-center justify-center transition-colors disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
              >
                <Video className="w-[19px] h-[19px]" />
              </button>
            </>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close chat"
              className="p-1.5 rounded-lg text-[#64748B] dark:text-[#94A3B8] hover:bg-[#F4F6F9] dark:hover:bg-[#232732] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Messages body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[#F8FAFC] dark:bg-[#101318]">
        {actionError && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-[#FEF2F2] dark:bg-[#3B181A] border border-[#FECACA] dark:border-[#7F1D1D] px-3 py-2 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
            <span className="flex items-center gap-1.5 min-w-0">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{actionError}</span>
            </span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6">
            <Avatar src={peer.avatar_url} name={peer.name} size="lg" />
            <p className="inline-flex items-center gap-1.5 font-display font-semibold text-sm text-[#0F172A] dark:text-white mt-3">
              <span>{peer.name}</span>
              {isVerified(peer.uid, peer.id) && <VerifiedBadge size="xs" />}
            </p>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
              Send text, emoji, photo, video, voice note, document, location, or start a call.
            </p>
          </div>
        ) : (
          messages.map((m) => (
            <ChatMessageBubble
              key={m.id}
              onCallBack={onStartCall ? (type) => onStartCall(peer, type) : undefined}
              onDeleteMessage={m.docId ? handleDeleteDirectMessage : undefined}
              onForwardMessage={(msg) => setForwardingMessage(msg)}
              message={{
                id: m.id,
                docId: m.docId,
                mine: m.sender_id === currentUser.id,
                content: m.content,
                messageType: m.message_type || 'text',
                mediaUrl: m.media_url,
                mediaName: m.media_name,
                mediaSize: m.media_size,
                voiceDurationSec: m.voice_duration_sec,
                locationLat: m.location_lat,
                locationLng: m.location_lng,
                locationLabel: m.location_label,
                callType: m.call_type,
                callStatus: m.call_status,
                read: m.read,
                showSeenTick: true,
                createdAt: m.created_at,
              }}
            />
          ))
        )}

        {isPeerTyping && (
          <div className="flex items-start">
            <div className="px-3.5 py-2 rounded-2xl bg-white dark:bg-[#1E222B] border border-[#E5E8EE] dark:border-[#252A34] text-xs font-medium text-[#1877F2] dark:text-[#60A5FA]">
              {peer.name.split(' ')[0]} is typing...
            </div>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Messenger-style Input: [Emoji] [Message] [Attach] [Camera] [Mic/Send] */}
      {messageBlockReason ? (
        <div className="px-4 py-3 border-t border-[#E5E8EE] dark:border-[#252A34] bg-[#F8FAFC] dark:bg-[#0E1014] text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
          {messageBlockReason}
        </div>
      ) : (
        <ChatInputBar
          chatId={
            currentUser.uid && peer.uid
              ? [currentUser.uid, peer.uid].sort().join('_')
              : `${currentUser.id}_${peer.id}`
          }
          uploadFolder={`direct_chats/${currentUser.uid || 'user'}`}
          placeholder="Message..."
          compact={compact}
          onSend={(payload) => onSendMessage(peer.id, payload)}
          onTypingChange={(typing) => onTyping(peer.id, typing)}
        />
      )}

      {forwardingMessage && (
        <ForwardMediaModal
          message={forwardingMessage}
          currentUser={currentUser}
          users={forwardUsers.length > 0 ? forwardUsers : [peer]}
          groups={forwardGroups}
          onClose={() => setForwardingMessage(null)}
        />
      )}
    </div>
  );
}

interface MessagesPageProps {
  currentUser: UserProfile;
  allUsers: UserProfile[];
  friends: UserProfile[];
  conversations: ConversationSummary[];
  groups: ChatGroupDoc[];
  activeGroupCalls?: GroupCallDoc[];
  activeGroupCallId?: string | null;
  activePeer: UserProfile | null;
  activeGroupId: string | null;
  messagesByPeer: Record<number, ChatMessage[]>;
  onlineUserIds: number[];
  presenceByUid: Record<string, PresenceRecord>;
  typingUsers: Record<number, boolean>;
  onSelectPeer: (peer: UserProfile) => void;
  onSelectGroup: (groupId: string | null) => void;
  onSendMessage: (peerId: number, payload: OutgoingChatPayload) => Promise<void>;
  onTyping: (peerId: number, isTyping: boolean) => void;
  onOpenProfile: (userId: number) => void;
  onStartCall?: (peer: UserProfile, type: CallType) => void;
  onStartGroupCall: (group: ChatGroupDoc, type: CallType) => void;
  onJoinGroupCall: (call: GroupCallDoc) => void;
  initialListMode?: 'direct' | 'groups';
}

export function MessagesPage({
  currentUser,
  allUsers,
  friends,
  conversations,
  groups,
  activeGroupCalls = [],
  activeGroupCallId = null,
  activePeer,
  activeGroupId,
  messagesByPeer,
  onlineUserIds,
  presenceByUid,
  typingUsers,
  onSelectPeer,
  onSelectGroup,
  onSendMessage,
  onTyping,
  onOpenProfile,
  onStartCall,
  onStartGroupCall,
  onJoinGroupCall,
  initialListMode,
}: MessagesPageProps) {
  const {isVerified} = useVerifiedUsers();
  const [listMode, setListMode] = useState<'direct' | 'groups'>(
    initialListMode || (activeGroupId ? 'groups' : 'direct'),
  );
  const [showCreateGroup, setShowCreateGroup] = useState(false);

  useEffect(() => {
    if (initialListMode) {
      setListMode(initialListMode);
    }
  }, [initialListMode]);

  const onlineSet = new Set(onlineUserIds);
  const selectedPeer = activePeer || conversations[0]?.user || null;
  const selectedGroup = groups.find((g) => g.id === activeGroupId) || groups[0] || null;

  const userByUid = new Map<string, UserProfile>();
  if (currentUser.uid) userByUid.set(currentUser.uid, currentUser);
  for (const u of allUsers) {
    if (u.uid) userByUid.set(u.uid, u);
  }

  const ongoingCallByGroupId = new Map<string, GroupCallDoc>();
  for (const c of activeGroupCalls) {
    if (c.status !== 'ended' && c.activeUids.length > 0 && !ongoingCallByGroupId.has(c.groupId)) {
      ongoingCallByGroupId.set(c.groupId, c);
    }
  }
  const hasAnyOngoingGroupCall = ongoingCallByGroupId.size > 0;

  // Prefer friends first when picking members for a new group, then other verified users
  const groupCandidates = [
    ...friends,
    ...allUsers.filter((u) => !friends.some((f) => f.uid === u.uid)),
  ];

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
        {/* Contacts & Groups Column */}
        <div className="md:col-span-5 bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] shadow-[0_1px_2px_rgba(15,23,42,0.04)] rounded-2xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#E5E8EE] dark:border-[#252A34] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h1 className="text-lg font-display font-bold text-[#0F172A] dark:text-white">
                  Messenger
                </h1>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Direct chats, groups, voice notes &amp; live calls
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateGroup(true)}
                className="inline-flex items-center gap-1.5 px-3 h-9 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Group</span>
              </button>
            </div>

            {/* Direct | Groups Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F4F6F9] dark:bg-[#0E1014]">
              <button
                type="button"
                onClick={() => {
                  setListMode('direct');
                  onSelectGroup(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  listMode === 'direct'
                    ? 'bg-white dark:bg-[#232732] text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                Direct ({conversations.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setListMode('groups');
                  if (!activeGroupId && groups[0]) {
                    onSelectGroup(groups[0].id);
                  }
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                  listMode === 'groups'
                    ? 'bg-white dark:bg-[#232732] text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {hasAnyOngoingGroupCall && (
                  <span className="w-2 h-2 rounded-full bg-[#22C55E] animate-pulse shrink-0" />
                )}
                <span>Groups ({groups.length})</span>
              </button>
            </div>
          </div>

          {listMode === 'direct' ? (
            <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34] max-h-[500px] overflow-y-auto">
              {conversations.length === 0 ? (
                <div className="p-6 text-center text-sm text-[#64748B] dark:text-[#94A3B8]">
                  No conversations yet.
                </div>
              ) : (
                conversations.map((conv) => {
                  const isActive = !activeGroupId && selectedPeer?.id === conv.user.id;
                  const isTyping = Boolean(typingUsers[conv.user.id]);
                  return (
                    <button
                      key={conv.user.id}
                      type="button"
                      onClick={() => {
                        onSelectGroup(null);
                        onSelectPeer(conv.user);
                      }}
                      className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#1877F2]/8 dark:bg-[#3B82F6]/15'
                          : 'hover:bg-[#F8FAFC] dark:hover:bg-[#1E222B]'
                      }`}
                    >
                      <Avatar
                        src={conv.user.avatar_url}
                        name={conv.user.name}
                        size="md"
                        online={onlineSet.has(conv.user.id)}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 min-w-0 text-sm font-semibold text-[#0F172A] dark:text-white">
                            <span className="truncate">{conv.user.name}</span>
                            {isVerified(conv.user.uid, conv.user.id) && <VerifiedBadge size="xs" />}
                          </span>
                          {conv.last_message_at && (
                            <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums shrink-0">
                              {formatRelativeTime(conv.last_message_at)}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <p
                            className={`text-xs truncate ${
                              isTyping
                                ? 'text-[#1877F2] dark:text-[#60A5FA] font-semibold'
                                : 'text-[#64748B] dark:text-[#94A3B8]'
                            }`}
                          >
                            {isTyping ? 'Typing...' : conv.last_message || 'Start chatting'}
                          </p>
                          {conv.unread_count > 0 && (
                            <span className="text-[11px] font-bold text-[#1877F2] dark:text-[#60A5FA] tabular-nums shrink-0">
                              {conv.unread_count}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          ) : (
            <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34] max-h-[500px] overflow-y-auto">
              {groups.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <Users className="w-8 h-8 mx-auto text-[#64748B] dark:text-[#94A3B8]" />
                  <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                    No group chats yet
                  </p>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    Create a group with your friends for real-time group chat and group video calls.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowCreateGroup(true)}
                    className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl bg-[#1877F2] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Create Group</span>
                  </button>
                </div>
              ) : (
                groups.map((grp) => {
                  const isActive =
                    activeGroupId === grp.id || (listMode === 'groups' && selectedGroup?.id === grp.id);
                  const liveCall = ongoingCallByGroupId.get(grp.id) || null;
                  const liveCount = liveCall ? liveCall.activeUids.length : 0;
                  const isInLiveCall = Boolean(liveCall && activeGroupCallId === liveCall.id);
                  return (
                    <div
                      key={grp.id}
                      className={`transition-colors ${
                        isActive
                          ? 'bg-[#1877F2]/8 dark:bg-[#3B82F6]/15'
                          : 'hover:bg-[#F8FAFC] dark:hover:bg-[#1E222B]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectGroup(grp.id)}
                        className="w-full px-4 py-3.5 flex items-center gap-3 text-left cursor-pointer"
                      >
                        <div className="relative shrink-0">
                          <Avatar src={grp.photoUrl} name={grp.name} size="md" />
                          {liveCall && (
                            <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#22C55E] ring-2 ring-white dark:ring-[#16191F] animate-pulse" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-[#0F172A] dark:text-white truncate">
                              {grp.name}
                            </span>
                            <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums shrink-0">
                              {formatRelativeTime(grp.lastMessageAt)}
                            </span>
                          </div>
                          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] truncate mt-0.5">
                            {grp.lastMessage || `${grp.memberUids.length} members`}
                          </p>
                        </div>
                      </button>

                      {/* Facebook-style Live Group Call Green Banner inside Group List */}
                      {liveCall && liveCount > 0 && (
                        <div className="mx-3 mb-3 rounded-xl bg-gradient-to-r from-[#15803D] to-[#16A34A] px-3 py-2 text-white shadow-sm">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 text-[11px] font-bold">
                                <span className="w-2 h-2 rounded-full bg-red-500 ring-1 ring-white/80 animate-pulse shrink-0" />
                                <span className="truncate">
                                  Group Call Choltese - {liveCount} jon ache
                                </span>
                              </div>
                              <p className="text-[10px] text-emerald-50/95 truncate mt-0.5">
                                {formatCallParticipantsSummary(
                                  liveCall.activeUids,
                                  userByUid,
                                  liveCall.hostName,
                                )}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectGroup(grp.id);
                                onJoinGroupCall(liveCall);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 h-7 rounded-full bg-white hover:bg-emerald-50 text-[#15803D] text-[11px] font-bold shrink-0 cursor-pointer"
                            >
                              {liveCall.type === 'video' ? (
                                <Video className="w-3 h-3" />
                              ) : (
                                <Phone className="w-3 h-3" />
                              )}
                              <span>{isInLiveCall ? 'In Call' : 'Join Call'}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Active Conversation or Active Group */}
        <div className="md:col-span-7">
          {listMode === 'groups' ? (
            selectedGroup ? (
              <GroupChatWindow
                group={selectedGroup}
                currentUser={currentUser}
                allUsers={allUsers}
                allGroups={groups}
                ongoingCall={ongoingCallByGroupId.get(selectedGroup.id) || null}
                isInThisCall={Boolean(
                  activeGroupCallId &&
                    ongoingCallByGroupId.get(selectedGroup.id)?.id === activeGroupCallId,
                )}
                onStartGroupCall={onStartGroupCall}
                onJoinGroupCall={onJoinGroupCall}
                onGroupLeftOrDeleted={() => onSelectGroup(null)}
              />
            ) : (
              <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-10 text-center space-y-3">
                <Users className="w-8 h-8 mx-auto text-[#64748B] dark:text-[#94A3B8]" />
                <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  Select or create a group
                </p>
                <button
                  type="button"
                  onClick={() => setShowCreateGroup(true)}
                  className="inline-flex items-center gap-1.5 px-4 h-9 rounded-xl bg-[#1877F2] text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create Group</span>
                </button>
              </div>
            )
          ) : selectedPeer ? (
            <ChatConversationWindow
              peer={selectedPeer}
              currentUser={currentUser}
              messages={messagesByPeer[selectedPeer.id] || []}
              isPeerOnline={onlineSet.has(selectedPeer.id)}
              peerLastSeen={
                selectedPeer.uid ? presenceByUid[selectedPeer.uid]?.lastSeen : undefined
              }
              isPeerTyping={Boolean(typingUsers[selectedPeer.id])}
              messageBlockReason={
                selectedPeer.message_privacy === 'nobody'
                  ? `${selectedPeer.name} is not accepting direct messages right now.`
                  : selectedPeer.message_privacy === 'friends' &&
                      !friends.some((f) => f.id === selectedPeer.id)
                    ? `Only friends can message ${selectedPeer.name}.`
                    : null
              }
              callBlockReason={
                selectedPeer.call_privacy === 'nobody'
                  ? `${selectedPeer.name} has disabled incoming calls.`
                  : selectedPeer.call_privacy === 'friends' &&
                      !friends.some((f) => f.id === selectedPeer.id)
                    ? `Only friends can call ${selectedPeer.name}.`
                    : null
              }
              onSendMessage={onSendMessage}
              onTyping={onTyping}
              onOpenProfile={onOpenProfile}
              onStartCall={onStartCall}
              forwardUsers={allUsers}
              forwardGroups={groups}
            />
          ) : (
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] shadow-[0_1px_2px_rgba(15,23,42,0.04)] rounded-2xl p-10 text-center">
              <MessageSquare className="w-8 h-8 mx-auto text-[#64748B] dark:text-[#94A3B8]" />
              <p className="text-sm font-medium text-[#0F172A] dark:text-white mt-3">
                Select a conversation
              </p>
            </div>
          )}
        </div>
      </div>

      {showCreateGroup && (
        <CreateGroupModal
          currentUser={currentUser}
          candidates={groupCandidates}
          onClose={() => setShowCreateGroup(false)}
          onCreated={(created) => {
            setShowCreateGroup(false);
            setListMode('groups');
            onSelectGroup(created.id);
          }}
        />
      )}
    </>
  );
}

interface NotificationsPageProps {
  notifications: NotificationItem[];
  onMarkAllRead: () => void;
  onNotificationClick: (notif: NotificationItem) => void;
}

export function NotificationsPage({
  notifications,
  onMarkAllRead,
  onNotificationClick,
}: NotificationsPageProps) {
  const unreadCount = notifications.filter((n) => !n.read).length;

  function renderTypeIcon(type: NotificationItem['type']) {
    switch (type) {
      case 'like':
        return <Heart className="w-4 h-4 text-[#E11D48]" />;
      case 'comment':
        return <MessageCircle className="w-4 h-4 text-[#1877F2]" />;
      case 'friend_request':
      case 'friend_accepted':
      case 'follow':
        return <UserPlus className="w-4 h-4 text-[#16A34A]" />;
      case 'verification_approved':
        return <VerifiedBadge size="md" />;
      case 'verification_rejected':
        return <AlertCircle className="w-4 h-4 text-[#DC2626]" />;
      default:
        return <Bell className="w-4 h-4 text-[#1877F2]" />;
    }
  }

  return (
    <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] shadow-[0_1px_2px_rgba(15,23,42,0.04)] rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-[#E5E8EE] dark:border-[#252A34] flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold text-[#0F172A] dark:text-white">
            Notifications
          </h1>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5 tabular-nums">
            {unreadCount === 0 ? 'All caught up' : `${unreadCount} unread updates`}
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342] text-xs font-semibold text-[#0F172A] dark:text-white transition-colors cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Mark all read</span>
          </button>
        )}
      </div>

      <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
        {notifications.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#64748B] dark:text-[#94A3B8]">
            No notifications yet. Activity from friends and posts will appear here in real time.
          </div>
        ) : (
          notifications.map((notif) => (
            <button
              key={notif.id}
              type="button"
              onClick={() => onNotificationClick(notif)}
              className={`w-full px-5 py-4 flex items-start gap-3.5 text-left hover:bg-[#F8FAFC] dark:hover:bg-[#1E222B] transition-colors cursor-pointer ${
                !notif.read ? 'bg-[#1877F2]/5 dark:bg-[#3B82F6]/10' : ''
              }`}
            >
              {notif.actor_name ? (
                <Avatar src={notif.actor_avatar} name={notif.actor_name} size="md" />
              ) : (
                <div className="w-10 h-10 rounded-full bg-[#F4F6F9] dark:bg-[#232732] flex items-center justify-center shrink-0">
                  {renderTypeIcon(notif.type)}
                </div>
              )}

              <div className="flex-1 min-w-0">
                <p className="text-sm text-[#0F172A] dark:text-[#F1F5F9] leading-snug">
                  {notif.message}
                </p>
                <div className="flex items-center gap-2 mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                  <span className="tabular-nums">{formatRelativeTime(notif.created_at)}</span>
                  {!notif.read && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-[#1877F2] dark:text-[#60A5FA]">Unread</span>
                    </>
                  )}
                </div>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
