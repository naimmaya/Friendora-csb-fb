import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {ChangeEvent, FormEvent} from 'react';
import {
  AlertCircle,
  Bell,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Eye,
  FileImage,
  IdCard,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import {formatRelativeTime} from '../lib/api';
import {
  compressVerificationImageFile,
  fetchAdminVerificationRequestsApi,
  fetchMyVerificationStatusApi,
  fetchSecureVerificationDocBlobUrl,
  markVerificationNotificationsReadApi,
  reviewVerificationRequestApi,
  revokeVerifiedBadgeAdminApi,
  submitVerificationRequestApi,
  verifyMyselfAsOwnerApi,
} from '../lib/verificationApi';
import type {
  AdminVerificationOverview,
  MyVerificationStatus,
  UserProfile,
  VerificationCategory,
  VerificationRequestItem,
} from '../types';
import {Avatar} from './MediaImage';
import {useVerifiedUsers, VerifiedBadge} from './VerifiedBadge';

interface VerificationCenterViewProps {
  currentUser: UserProfile;
  initialTab?: 'request' | 'admin';
  onBack: () => void;
  onStatusChanged?: (status: MyVerificationStatus) => void;
}

const CATEGORIES: Array<{
  value: VerificationCategory;
  label: string;
  description: string;
  icon: typeof Users;
}> = [
  {
    value: 'Public Figure',
    label: 'Public Figure',
    description: 'Journalists, athletes, politicians, speakers, and recognized public voices',
    icon: Users,
  },
  {
    value: 'Creator',
    label: 'Creator',
    description: 'Content creators, artists, musicians, educators, and digital storytellers',
    icon: Sparkles,
  },
  {
    value: 'Business',
    label: 'Business',
    description: 'Official brands, organizations, startups, and verified local businesses',
    icon: Building2,
  },
];

const REJECTION_PRESETS = [
  'NID/Passport photo is blurry, cropped, or unreadable.',
  'Live selfie does not clearly show your face beside your NID/Passport.',
  'Full name does not match the submitted official ID document.',
  'Please provide stronger details explaining your public presence or brand authenticity.',
];

function formatDateLabel(iso?: string | null): string {
  if (!iso) return '—';
  const normalized = iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function SecureDocThumbnail({
  filename,
  label,
  onZoom,
}: {
  filename: string;
  label: string;
  onZoom: (blobUrl: string, label: string) => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(false);

    fetchSecureVerificationDocBlobUrl(filename)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setBlobUrl(url);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [filename]);

  return (
    <div className="rounded-xl border border-[#E5E8EE] dark:border-[#252A34] bg-[#F8FAFC] dark:bg-[#0E1014] overflow-hidden">
      <div className="px-3 py-2 border-b border-[#E5E8EE] dark:border-[#252A34] flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] truncate">
          {label}
        </span>
        {blobUrl && (
          <button
            type="button"
            onClick={() => onZoom(blobUrl, label)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1877F2] dark:text-[#60A5FA] hover:underline cursor-pointer shrink-0"
          >
            <ZoomIn className="w-3.5 h-3.5" />
            <span>Inspect</span>
          </button>
        )}
      </div>

      <div className="h-40 flex items-center justify-center relative">
        {loading && (
          <div className="flex items-center gap-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading secure photo...</span>
          </div>
        )}
        {!loading && error && (
          <div className="text-xs text-[#B91C1C] dark:text-[#FCA5A5] px-3 text-center">
            Unable to load document photo
          </div>
        )}
        {!loading && blobUrl && (
          <button
            type="button"
            onClick={() => onZoom(blobUrl, label)}
            className="w-full h-full group relative cursor-pointer overflow-hidden"
          >
            <img
              src={blobUrl}
              alt={label}
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
            />
            <span className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center">
              <span className="opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/75 text-white text-xs font-semibold">
                <Eye className="w-3.5 h-3.5" />
                <span>View Full Size</span>
              </span>
            </span>
          </button>
        )}
      </div>
    </div>
  );
}

export function VerificationCenterView({
  currentUser,
  initialTab = 'request',
  onBack,
  onStatusChanged,
}: VerificationCenterViewProps) {
  const {refreshBadges} = useVerifiedUsers();
  const [activeTab, setActiveTab] = useState<'request' | 'admin'>(initialTab);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<MyVerificationStatus | null>(null);
  const [banner, setBanner] = useState<{type: 'success' | 'error'; text: string} | null>(null);

  // Application form state
  const [fullName, setFullName] = useState(currentUser.name || '');
  const [category, setCategory] = useState<VerificationCategory>('Public Figure');
  const [idPhotoDataUrl, setIdPhotoDataUrl] = useState('');
  const [selfiePhotoDataUrl, setSelfiePhotoDataUrl] = useState('');
  const [reason, setReason] = useState('');
  const [preparingIdPhoto, setPreparingIdPhoto] = useState(false);
  const [preparingSelfieFile, setPreparingSelfieFile] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [ownerVerifying, setOwnerVerifying] = useState(false);

  // Live Camera (Selfie with NID) state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const idInputRef = useRef<HTMLInputElement | null>(null);
  const selfieFileInputRef = useRef<HTMLInputElement | null>(null);

  // Admin panel state
  const [adminOverview, setAdminOverview] = useState<AdminVerificationOverview | null>(null);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminFilter, setAdminFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>(
    'pending',
  );
  const [adminSearch, setAdminSearch] = useState('');
  const [reviewBusyId, setReviewBusyId] = useState<number | null>(null);
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [rejectReasonText, setRejectReasonText] = useState('');
  const [confirmRevokeUid, setConfirmRevokeUid] = useState<string | null>(null);
  const [revokingUid, setRevokingUid] = useState<string | null>(null);

  // Document Lightbox
  const [zoomDoc, setZoomDoc] = useState<{url: string; label: string} | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const loadMyStatus = useCallback(async () => {
    try {
      const data = await fetchMyVerificationStatusApi();
      setStatus(data);
      onStatusChanged?.(data);
      if (initialTab === 'admin' && data.isAdmin) {
        setActiveTab('admin');
      } else if (!data.isAdmin && activeTab === 'admin') {
        setActiveTab('request');
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not load verification status.',
      });
    } finally {
      setLoading(false);
    }
  }, [activeTab, initialTab, onStatusChanged]);

  const loadAdminOverview = useCallback(async () => {
    setAdminLoading(true);
    try {
      const overview = await fetchAdminVerificationRequestsApi('all');
      setAdminOverview(overview);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not load admin verification requests.',
      });
    } finally {
      setAdminLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMyStatus();
  }, [loadMyStatus]);

  useEffect(() => {
    if (status?.isAdmin) {
      loadAdminOverview();
    }
  }, [status?.isAdmin, loadAdminOverview]);

  useEffect(() => {
    if (activeTab !== 'request') {
      stopCamera();
    }
  }, [activeTab, stopCamera]);

  async function handleStartCamera() {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Live camera is not supported in this browser. Please use "Upload Selfie Photo" below.',
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: {ideal: 960},
          height: {ideal: 720},
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current && streamRef.current) {
          videoRef.current.srcObject = streamRef.current;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setCameraError(
        'Camera permission was denied or no camera was detected. You can still upload a clear selfie holding your NID/Passport.',
      );
    }
  }

  function handleCaptureLiveSelfie() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError('Camera is still initializing. Wait a second and tap Capture again.');
      return;
    }
    const maxSide = 1200;
    let w = video.videoWidth;
    let h = video.videoHeight;
    if (w > maxSide || h > maxSide) {
      if (w >= h) {
        h = Math.round((h * maxSide) / w);
        w = maxSide;
      } else {
        w = Math.round((w * maxSide) / h);
        h = maxSide;
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    setSelfiePhotoDataUrl(dataUrl);
    stopCamera();
  }

  async function handleIdFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBanner(null);
    setPreparingIdPhoto(true);
    try {
      const compressed = await compressVerificationImageFile(file);
      setIdPhotoDataUrl(compressed);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not process NID/Passport photo.',
      });
    } finally {
      setPreparingIdPhoto(false);
      if (idInputRef.current) idInputRef.current.value = '';
    }
  }

  async function handleSelfieFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBanner(null);
    setPreparingSelfieFile(true);
    try {
      const compressed = await compressVerificationImageFile(file);
      setSelfiePhotoDataUrl(compressed);
      stopCamera();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not process selfie photo.',
      });
    } finally {
      setPreparingSelfieFile(false);
      if (selfieFileInputRef.current) selfieFileInputRef.current.value = '';
    }
  }

  async function handleSubmitApplication(e: FormEvent) {
    e.preventDefault();
    setBanner(null);

    const cleanedName = fullName.trim();
    const cleanedReason = reason.trim();
    if (cleanedName.length < 2) {
      setBanner({type: 'error', text: 'Please enter your full legal name as shown on your ID.'});
      return;
    }
    if (!idPhotoDataUrl) {
      setBanner({type: 'error', text: 'Please upload a clear photo of your NID or Passport.'});
      return;
    }
    if (!selfiePhotoDataUrl) {
      setBanner({
        type: 'error',
        text: 'Please capture or upload a live selfie holding your NID/Passport.',
      });
      return;
    }
    if (cleanedReason.length < 15) {
      setBanner({
        type: 'error',
        text: 'Please describe your reason for verification (at least 15 characters).',
      });
      return;
    }

    setSubmitting(true);
    try {
      await submitVerificationRequestApi({
        fullName: cleanedName,
        category,
        idPhotoDataUrl,
        selfiePhotoDataUrl,
        reason: cleanedReason,
        numericId: currentUser.id,
        avatarUrl: currentUser.avatar_url || '',
      });
      setIdPhotoDataUrl('');
      setSelfiePhotoDataUrl('');
      setReason('');
      setBanner({
        type: 'success',
        text: 'Verification request submitted! An admin will review your NID/Passport and Live Selfie shortly.',
      });
      await loadMyStatus();
      if (status?.isAdmin) {
        await loadAdminOverview();
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to submit verification request.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOwnerVerifySelf() {
    setBanner(null);
    setOwnerVerifying(true);
    try {
      await verifyMyselfAsOwnerApi({
        fullName: currentUser.name,
        category: 'Public Figure',
        numericId: currentUser.id,
      });
      await refreshBadges();
      await loadMyStatus();
      await loadAdminOverview().catch(() => {});
      setBanner({
        type: 'success',
        text: 'Your ID is now Blue Verified! Your Facebook-style blue tick is live everywhere.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not verify your ID.',
      });
    } finally {
      setOwnerVerifying(false);
    }
  }

  async function handleMarkNotificationsRead() {
    try {
      await markVerificationNotificationsReadApi();
      await loadMyStatus();
    } catch {
      // Ignore silent read error
    }
  }

  async function handleApproveRequest(reqItem: VerificationRequestItem) {
    setBanner(null);
    setReviewBusyId(reqItem.id);
    try {
      await reviewVerificationRequestApi(reqItem.id, 'approve');
      setRejectingId(null);
      setRejectReasonText('');
      await Promise.all([refreshBadges(), loadAdminOverview(), loadMyStatus()]);
      setBanner({
        type: 'success',
        text: `Approved ${reqItem.fullName}. Their Blue Verified badge is now live everywhere.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to approve request.',
      });
    } finally {
      setReviewBusyId(null);
    }
  }

  async function handleRejectRequest(reqItem: VerificationRequestItem) {
    setBanner(null);
    const cleaned = rejectReasonText.trim();
    if (cleaned.length < 5) {
      setBanner({
        type: 'error',
        text: 'Please provide a clear rejection reason (at least 5 characters).',
      });
      return;
    }
    setReviewBusyId(reqItem.id);
    try {
      await reviewVerificationRequestApi(reqItem.id, 'reject', cleaned);
      setRejectingId(null);
      setRejectReasonText('');
      await Promise.all([loadAdminOverview(), loadMyStatus()]);
      setBanner({
        type: 'success',
        text: `Rejected ${reqItem.fullName}'s request. They have been notified with your reason and a 30-day reapply cooldown.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to reject request.',
      });
    } finally {
      setReviewBusyId(null);
    }
  }

  async function handleRevokeBadge(uid: string, name: string) {
    setBanner(null);
    setRevokingUid(uid);
    try {
      await revokeVerifiedBadgeAdminApi(uid);
      setConfirmRevokeUid(null);
      await Promise.all([refreshBadges(), loadAdminOverview(), loadMyStatus()]);
      setBanner({
        type: 'success',
        text: `Removed Blue Verified badge from ${name}.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to revoke badge.',
      });
    } finally {
      setRevokingUid(null);
    }
  }

  const filteredAdminRequests = useMemo(() => {
    const list = adminOverview?.requests || [];
    const q = adminSearch.trim().toLowerCase();
    return list.filter((item) => {
      if (adminFilter !== 'all' && item.status !== adminFilter) return false;
      if (!q) return true;
      return (
        item.fullName.toLowerCase().includes(q) ||
        item.applicantEmail.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.reason.toLowerCase().includes(q)
      );
    });
  }, [adminOverview, adminFilter, adminSearch]);

  const unreadNotifCount = useMemo(
    () => (status?.notifications || []).filter((n) => !n.read).length,
    [status],
  );

  const hasPendingRequest = Boolean(status?.latestRequest?.status === 'pending');

  const canShowApplyForm = Boolean(
    status && !status.isVerified && !hasPendingRequest && !status.cooldownActive,
  );

  return (
    <div className="space-y-4 pb-8">
      {/* Top Header Bar */}
      <section className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="w-9 h-9 rounded-xl bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342] text-[#0F172A] dark:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <VerifiedBadge size="md" />
                <h1 className="text-xl sm:text-2xl font-display font-bold text-[#0F172A] dark:text-white tracking-tight truncate">
                  Blue Verification Center
                </h1>
              </div>
              <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                Official identity verification badge displayed across Profile, Posts, Comments, Search, and Chat
              </p>
            </div>
          </div>

          {/* Tab Switcher */}
          <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#F4F6F9] dark:bg-[#0E1014] border border-[#E5E8EE] dark:border-[#252A34] shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('request')}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                activeTab === 'request'
                  ? 'bg-white dark:bg-[#1E232D] text-[#1877F2] dark:text-[#60A5FA] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              Request Verification
            </button>
            {status?.isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('admin');
                  loadAdminOverview();
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  activeTab === 'admin'
                    ? 'bg-white dark:bg-[#1E232D] text-[#1877F2] dark:text-[#60A5FA] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                    : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Admin Panel</span>
                {(adminOverview?.counts.pending || 0) > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#1877F2] text-white text-[11px] font-bold tabular-nums inline-flex items-center justify-center">
                    {adminOverview?.counts.pending}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>
      </section>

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

      {loading ? (
        <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-10 flex items-center justify-center gap-2.5 text-sm text-[#64748B] dark:text-[#94A3B8]">
          <Loader2 className="w-5 h-5 animate-spin text-[#1877F2]" />
          <span>Loading verification details...</span>
        </div>
      ) : activeTab === 'request' ? (
        <div className="space-y-4">
          {/* Owner / Admin Direct Verification Shortcut */}
          {status && !status.isVerified && (status.isAdmin || status.canClaimOwner) && (
            <section className="bg-[#EFF6FF] dark:bg-[#172554]/45 border border-[#BFDBFE] dark:border-[#1E40AF] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="w-10 h-10 rounded-xl bg-white dark:bg-[#1E3A8A]/60 flex items-center justify-center shrink-0">
                  <VerifiedBadge size="lg" />
                </span>
                <div>
                  <h2 className="font-display font-bold text-base text-[#0F172A] dark:text-white">
                    Owner / Admin Direct Verification
                  </h2>
                  <p className="text-xs sm:text-sm text-[#334155] dark:text-[#CBD5E1] mt-0.5">
                    As the platform Owner/Admin, you can verify your own ID immediately with a single click.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={ownerVerifying}
                onClick={handleOwnerVerifySelf}
                className="inline-flex items-center justify-center gap-2 px-4 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold whitespace-nowrap disabled:opacity-60 transition-colors cursor-pointer shrink-0"
              >
                {ownerVerifying ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UserCheck className="w-4 h-4" />
                )}
                <span>{ownerVerifying ? 'Verifying...' : 'Verify My ID'}</span>
              </button>
            </section>
          )}

          {/* Verified Account Card */}
          {status?.isVerified && status.badge && (
            <section className="bg-white dark:bg-[#16191F] border border-[#BFDBFE] dark:border-[#1E3A8A] rounded-2xl p-5 sm:p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="relative shrink-0">
                    <Avatar src={currentUser.avatar_url} name={currentUser.name} size="lg" />
                    <span className="absolute -bottom-1 -right-1 rounded-full bg-white dark:bg-[#16191F] p-0.5">
                      <VerifiedBadge size="md" />
                    </span>
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="font-display font-bold text-xl text-[#0F172A] dark:text-white">
                        {currentUser.name}
                      </h2>
                      <VerifiedBadge size="lg" />
                    </div>
                    <p className="text-sm font-semibold text-[#1877F2] dark:text-[#60A5FA] mt-0.5">
                      Verified Account · {status.badge.category}
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1 tabular-nums">
                      Verified on {formatDateLabel(status.badge.verifiedAt)}
                      {status.badge.isOwnerVerified ? ' · Verified directly as Owner/Admin' : ''}
                    </p>
                  </div>
                </div>
              </div>
              <div className="mt-4 pt-4 border-t border-[#E5E8EE] dark:border-[#252A34] grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-[#475569] dark:text-[#CBD5E1]">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#1877F2] shrink-0" />
                  <span>Active on Profile &amp; Verified Account banner</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#1877F2] shrink-0" />
                  <span>Visible next to your name on Posts &amp; Comments</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#1877F2] shrink-0" />
                  <span>Displayed across Search, Friends &amp; Chat</span>
                </div>
              </div>
            </section>
          )}

          {/* Pending Review Card */}
          {status && !status.isVerified && hasPendingRequest && status.latestRequest && (
            <section className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="flex items-start gap-3">
                  <span className="w-10 h-10 rounded-xl bg-[#EFF6FF] dark:bg-[#1E3A8A]/40 text-[#1877F2] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5" />
                  </span>
                  <div>
                    <h2 className="font-display font-bold text-lg text-[#0F172A] dark:text-white">
                      Verification Request Under Review
                    </h2>
                    <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                      Submitted {formatRelativeTime(status.latestRequest.createdAt)} · Our verification team is reviewing your official documents.
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#1877F2] dark:text-[#60A5FA] tabular-nums">
                  Request #{status.latestRequest.id}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#E5E8EE] dark:border-[#252A34] text-sm">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                    Full Name
                  </p>
                  <p className="font-semibold text-[#0F172A] dark:text-white mt-0.5">
                    {status.latestRequest.fullName}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                    Category
                  </p>
                  <p className="font-semibold text-[#0F172A] dark:text-white mt-0.5">
                    {status.latestRequest.category}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                    Reason for Verification
                  </p>
                  <p className="text-[#334155] dark:text-[#CBD5E1] mt-0.5 whitespace-pre-wrap">
                    {status.latestRequest.reason}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <SecureDocThumbnail
                  filename={status.latestRequest.idDocFile}
                  label="Submitted NID / Passport"
                  onZoom={(url, label) => setZoomDoc({url, label})}
                />
                <SecureDocThumbnail
                  filename={status.latestRequest.selfieDocFile}
                  label="Submitted Live Selfie with NID"
                  onZoom={(url, label) => setZoomDoc({url, label})}
                />
              </div>
            </section>
          )}

          {/* Rejected + 30-Day Cooldown Card */}
          {status && !status.isVerified && !hasPendingRequest && status.cooldownActive && (
            <section className="bg-[#FEF2F2] dark:bg-[#2C1215] border border-[#FECACA] dark:border-[#7F1D1D] rounded-2xl p-5 sm:p-6 space-y-3">
              <div className="flex items-start gap-3">
                <span className="w-10 h-10 rounded-xl bg-white/80 dark:bg-[#451A1F] text-[#DC2626] dark:text-[#F87171] flex items-center justify-center shrink-0">
                  <XCircle className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-display font-bold text-lg text-[#991B1B] dark:text-[#FECACA]">
                    Verification Request Not Approved
                  </h2>
                  <p className="text-xs sm:text-sm text-[#B91C1C] dark:text-[#FCA5A5] mt-1">
                    <strong>Reason:</strong>{' '}
                    {status.latestRequest?.rejectionReason ||
                      'Your documents could not be verified at this time.'}
                  </p>
                  <p className="text-xs sm:text-sm text-[#7F1D1D] dark:text-[#FECACA]/90 mt-2 tabular-nums">
                    You can submit a new verification request in{' '}
                    <strong>
                      {status.cooldownDaysLeft}{' '}
                      {status.cooldownDaysLeft === 1 ? 'day' : 'days'}
                    </strong>{' '}
                    (available on <strong>{formatDateLabel(status.reapplyAfter)}</strong>).
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Request Verification Application Form */}
          {canShowApplyForm && (
            <form
              onSubmit={handleSubmitApplication}
              className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 sm:p-6 space-y-6"
            >
              <div className="border-b border-[#E5E8EE] dark:border-[#252A34] pb-4">
                <h2 className="font-display font-bold text-lg text-[#0F172A] dark:text-white flex items-center gap-2">
                  <VerifiedBadge size="md" />
                  <span>Apply for Blue Verification</span>
                </h2>
                <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#94A3B8] mt-1">
                  Confirm your authenticity by providing your official ID document and a live selfie holding your NID/Passport. Documents are stored privately and visible only to verification admins.
                </p>
              </div>

              {/* Step 1: Full Name */}
              <div className="space-y-1.5">
                <label
                  htmlFor="verify-full-name"
                  className="block text-sm font-semibold text-[#0F172A] dark:text-white"
                >
                  Full Legal Name (must match NID / Passport)
                </label>
                <input
                  id="verify-full-name"
                  type="text"
                  required
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full legal name"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
                />
              </div>

              {/* Step 2: Category Selector */}
              <div className="space-y-2">
                <span className="block text-sm font-semibold text-[#0F172A] dark:text-white">
                  Account Category
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {CATEGORIES.map((cat) => {
                    const Icon = cat.icon;
                    const selected = category === cat.value;
                    return (
                      <button
                        key={cat.value}
                        type="button"
                        onClick={() => setCategory(cat.value)}
                        className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                          selected
                            ? 'bg-[#EFF6FF] dark:bg-[#1E3A8A]/30 border-[#1877F2] ring-1 ring-[#1877F2]'
                            : 'bg-[#F8FAFC] dark:bg-[#0E1014] border-[#E5E8EE] dark:border-[#252A34] hover:border-[#CBD5E1] dark:hover:border-[#3B4252]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                              selected
                                ? 'bg-[#1877F2] text-white'
                                : 'bg-white dark:bg-[#16191F] text-[#475569] dark:text-[#94A3B8] border border-[#E5E8EE] dark:border-[#252A34]'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
                          {selected && <Check className="w-4 h-4 text-[#1877F2] dark:text-[#60A5FA]" />}
                        </div>
                        <p className="font-display font-semibold text-sm text-[#0F172A] dark:text-white mt-2.5">
                          {cat.label}
                        </p>
                        <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5 leading-snug">
                          {cat.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 3 & 4: NID/Passport + Live Selfie Side by Side */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* NID / Passport Photo Upload */}
                <div className="rounded-xl border border-[#E5E8EE] dark:border-[#252A34] bg-[#F8FAFC] dark:bg-[#0E1014] p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <IdCard className="w-4 h-4 text-[#1877F2]" />
                      <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                        NID / Passport Photo
                      </h3>
                    </div>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                      Upload a clear, uncropped photo of your government-issued National ID card or Passport.
                    </p>
                  </div>

                  <input
                    ref={idInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleIdFileChange}
                    className="hidden"
                  />

                  {idPhotoDataUrl ? (
                    <div className="space-y-2">
                      <div className="relative h-44 rounded-xl overflow-hidden border border-[#CBD5E1] dark:border-[#334155] bg-black/5">
                        <img
                          src={idPhotoDataUrl}
                          alt="NID or Passport preview"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => idInputRef.current?.click()}
                          className="flex-1 h-9 px-3 rounded-lg bg-white dark:bg-[#16191F] border border-[#CBD5E1] dark:border-[#334155] text-xs font-semibold text-[#0F172A] dark:text-white hover:bg-[#F1F5F9] dark:hover:bg-[#1E232D] cursor-pointer"
                        >
                          Replace Photo
                        </button>
                        <button
                          type="button"
                          onClick={() => setIdPhotoDataUrl('')}
                          aria-label="Remove NID photo"
                          className="h-9 px-2.5 rounded-lg bg-white dark:bg-[#16191F] border border-[#FECACA] dark:border-[#7F1D1D] text-[#DC2626] dark:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#3B181A] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={preparingIdPhoto}
                      onClick={() => idInputRef.current?.click()}
                      className="h-44 rounded-xl border-2 border-dashed border-[#CBD5E1] dark:border-[#334155] hover:border-[#1877F2] dark:hover:border-[#60A5FA] bg-white dark:bg-[#16191F] flex flex-col items-center justify-center gap-2 text-center p-4 transition-colors cursor-pointer"
                    >
                      {preparingIdPhoto ? (
                        <Loader2 className="w-6 h-6 animate-spin text-[#1877F2]" />
                      ) : (
                        <FileImage className="w-7 h-7 text-[#1877F2]" />
                      )}
                      <span className="text-xs font-semibold text-[#0F172A] dark:text-white">
                        {preparingIdPhoto ? 'Preparing photo...' : 'Upload NID or Passport Photo'}
                      </span>
                      <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        JPG, PNG, or WebP · Max 8 MB
                      </span>
                    </button>
                  )}
                </div>

                {/* Live Selfie with NID */}
                <div className="rounded-xl border border-[#E5E8EE] dark:border-[#252A34] bg-[#F8FAFC] dark:bg-[#0E1014] p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Camera className="w-4 h-4 text-[#1877F2]" />
                      <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                        Live Selfie with NID
                      </h3>
                    </div>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                      Take a live selfie holding your NID/Passport right next to your face so both are clearly visible.
                    </p>
                  </div>

                  <input
                    ref={selfieFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="user"
                    onChange={handleSelfieFileChange}
                    className="hidden"
                  />

                  {cameraError && (
                    <div className="p-2.5 rounded-lg bg-[#FEF2F2] dark:bg-[#3B181A] border border-[#FECACA] dark:border-[#7F1D1D] text-[11px] text-[#B91C1C] dark:text-[#FCA5A5]">
                      {cameraError}
                    </div>
                  )}

                  {cameraOpen ? (
                    <div className="space-y-2">
                      <div className="relative h-44 rounded-xl overflow-hidden bg-black border border-[#1877F2]">
                        <video
                          ref={videoRef}
                          autoPlay
                          playsInline
                          muted
                          className="w-full h-full object-cover scale-x-[-1]"
                        />
                        <div className="absolute inset-x-2 bottom-2 px-2.5 py-1 rounded-lg bg-black/65 text-white text-[11px] text-center">
                          Hold your NID/Passport beside your face
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleCaptureLiveSelfie}
                          className="flex-1 h-9 px-3 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>Capture Live Selfie</span>
                        </button>
                        <button
                          type="button"
                          onClick={stopCamera}
                          className="h-9 px-3 rounded-lg bg-white dark:bg-[#16191F] border border-[#CBD5E1] dark:border-[#334155] text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : selfiePhotoDataUrl ? (
                    <div className="space-y-2">
                      <div className="relative h-44 rounded-xl overflow-hidden border border-[#CBD5E1] dark:border-[#334155] bg-black/5">
                        <img
                          src={selfiePhotoDataUrl}
                          alt="Live selfie with NID preview"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleStartCamera}
                          className="flex-1 h-9 px-3 rounded-lg bg-white dark:bg-[#16191F] border border-[#CBD5E1] dark:border-[#334155] text-xs font-semibold text-[#0F172A] dark:text-white hover:bg-[#F1F5F9] dark:hover:bg-[#1E232D] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Retake Live</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => selfieFileInputRef.current?.click()}
                          className="h-9 px-3 rounded-lg bg-white dark:bg-[#16191F] border border-[#CBD5E1] dark:border-[#334155] text-xs font-semibold text-[#0F172A] dark:text-white cursor-pointer"
                        >
                          Upload
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelfiePhotoDataUrl('')}
                          aria-label="Remove selfie"
                          className="h-9 px-2.5 rounded-lg bg-white dark:bg-[#16191F] border border-[#FECACA] dark:border-[#7F1D1D] text-[#DC2626] dark:text-[#F87171] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="h-44 rounded-xl border-2 border-dashed border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#16191F] flex flex-col items-center justify-center gap-2.5 p-4 text-center">
                      <button
                        type="button"
                        onClick={handleStartCamera}
                        className="inline-flex items-center gap-2 px-4 h-9 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        <span>Open Live Camera</span>
                      </button>
                      <button
                        type="button"
                        disabled={preparingSelfieFile}
                        onClick={() => selfieFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1877F2] dark:text-[#60A5FA] hover:underline cursor-pointer"
                      >
                        {preparingSelfieFile ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Upload className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {preparingSelfieFile ? 'Preparing photo...' : 'Or upload selfie photo'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Step 5: Reason for Verification */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="verify-reason"
                    className="block text-sm font-semibold text-[#0F172A] dark:text-white"
                  >
                    Reason for Verification
                  </label>
                  <span className="text-xs text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                    {reason.trim().length} / 1000
                  </span>
                </div>
                <textarea
                  id="verify-reason"
                  required
                  rows={4}
                  maxLength={1000}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Explain why your account should be verified (e.g., public figure profile, creator channel, official business presence, or notable work)..."
                  className="w-full p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2] resize-y"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#E5E8EE] dark:border-[#252A34]">
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  If rejected, you will be notified with the reason and may reapply after 30 days.
                </p>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 px-5 h-11 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold disabled:opacity-60 transition-colors cursor-pointer shrink-0"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <VerifiedBadge size="sm" />
                  )}
                  <span>{submitting ? 'Submitting Request...' : 'Submit Verification Request'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Verification Notifications History */}
          {status && status.notifications.length > 0 && (
            <section className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-[#1877F2]" />
                  <h2 className="font-display font-bold text-base text-[#0F172A] dark:text-white">
                    Verification Updates
                  </h2>
                </div>
                {unreadNotifCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkNotificationsRead}
                    className="text-xs font-semibold text-[#1877F2] dark:text-[#60A5FA] hover:underline cursor-pointer"
                  >
                    Mark all as read ({unreadNotifCount})
                  </button>
                )}
              </div>

              <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
                {status.notifications.map((notif) => (
                  <div
                    key={notif.id}
                    className={`py-3 flex items-start gap-3 ${
                      !notif.read ? 'bg-[#EFF6FF]/40 dark:bg-[#1E3A8A]/15 -mx-3 px-3 rounded-xl' : ''
                    }`}
                  >
                    <span className="mt-0.5 shrink-0">
                      {notif.type === 'verification_approved' ? (
                        <VerifiedBadge size="sm" />
                      ) : notif.type === 'verification_rejected' ? (
                        <XCircle className="w-4 h-4 text-[#DC2626] dark:text-[#F87171]" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-[#D97706] dark:text-[#FBBF24]" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                        {notif.title}
                      </p>
                      <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-0.5">
                        {notif.message}
                      </p>
                      {notif.reason && (
                        <p className="text-xs text-[#B91C1C] dark:text-[#FCA5A5] mt-1">
                          Reason: {notif.reason}
                        </p>
                      )}
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1 tabular-nums">
                        {formatRelativeTime(notif.createdAt)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        /* ======================== ADMIN VERIFICATION PANEL ======================== */
        <div className="space-y-4">
          {/* 4-Card Summary KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-4">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">Pending Review</p>
              <p className="text-2xl font-display font-bold text-[#1877F2] dark:text-[#60A5FA] mt-1 tabular-nums">
                {adminOverview?.counts.pending ?? 0}
              </p>
            </div>
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-4">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">Approved</p>
              <p className="text-2xl font-display font-bold text-[#16A34A] dark:text-[#4ADE80] mt-1 tabular-nums">
                {adminOverview?.counts.approved ?? 0}
              </p>
            </div>
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-4">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">Rejected</p>
              <p className="text-2xl font-display font-bold text-[#DC2626] dark:text-[#F87171] mt-1 tabular-nums">
                {adminOverview?.counts.rejected ?? 0}
              </p>
            </div>
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-4">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                Active Verified IDs
              </p>
              <p className="text-2xl font-display font-bold text-[#0F172A] dark:text-white mt-1 tabular-nums">
                {adminOverview?.verifiedAccounts.length ?? 0}
              </p>
            </div>
          </div>

          {/* Filter & Search Bar */}
          <section className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(['pending', 'approved', 'rejected', 'all'] as const).map((tab) => {
                const counts = adminOverview?.counts;
                const count =
                  tab === 'all'
                    ? (counts?.pending ?? 0) + (counts?.approved ?? 0) + (counts?.rejected ?? 0)
                    : counts?.[tab] ?? 0;
                const active = adminFilter === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setAdminFilter(tab)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer tabular-nums ${
                      active
                        ? 'bg-[#1877F2] text-white'
                        : 'bg-[#F4F6F9] dark:bg-[#232732] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342]'
                    }`}
                  >
                    {tab} ({count})
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1 md:w-64">
                <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={adminSearch}
                  onChange={(e) => setAdminSearch(e.target.value)}
                  placeholder="Search applicant name, email..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#E5E8EE] dark:border-[#252A34] text-xs text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:border-[#1877F2]"
                />
              </div>
              <button
                type="button"
                onClick={loadAdminOverview}
                disabled={adminLoading}
                aria-label="Refresh requests"
                className="h-9 px-3 rounded-lg bg-[#F4F6F9] dark:bg-[#232732] hover:bg-[#E5E8EE] dark:hover:bg-[#2D3342] text-[#0F172A] dark:text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${adminLoading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            </div>
          </section>

          {/* Requests Queue */}
          {adminLoading && !adminOverview ? (
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-8 flex items-center justify-center gap-2 text-sm text-[#64748B]">
              <Loader2 className="w-5 h-5 animate-spin text-[#1877F2]" />
              <span>Loading verification requests...</span>
            </div>
          ) : filteredAdminRequests.length === 0 ? (
            <div className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-8 text-center">
              <p className="font-display font-semibold text-base text-[#0F172A] dark:text-white">
                No {adminFilter === 'all' ? '' : adminFilter} verification requests
              </p>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                New verification applications submitted by users will appear here with their NID/Passport and Live Selfie.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredAdminRequests.map((reqItem) => {
                const isBusy = reviewBusyId === reqItem.id;
                const isRejecting = rejectingId === reqItem.id;

                return (
                  <article
                    key={reqItem.id}
                    className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-4 sm:p-5 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar
                          src={reqItem.applicantAvatar || null}
                          name={reqItem.fullName}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h3 className="font-display font-bold text-base text-[#0F172A] dark:text-white truncate">
                              {reqItem.fullName}
                            </h3>
                            {reqItem.status === 'approved' && <VerifiedBadge size="sm" />}
                          </div>
                          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] truncate">
                            {reqItem.applicantEmail || reqItem.uid} · {reqItem.category}
                          </p>
                          <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5 tabular-nums">
                            Request #{reqItem.id} · Submitted {formatRelativeTime(reqItem.createdAt)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-bold uppercase tracking-wide ${
                            reqItem.status === 'approved'
                              ? 'text-[#16A34A] dark:text-[#4ADE80]'
                              : reqItem.status === 'rejected'
                                ? 'text-[#DC2626] dark:text-[#F87171]'
                                : 'text-[#1877F2] dark:text-[#60A5FA]'
                          }`}
                        >
                          {reqItem.status}
                        </span>
                      </div>
                    </div>

                    {/* Reason */}
                    <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0E1014] border border-[#E5E8EE] dark:border-[#252A34]">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                        Reason for Verification
                      </p>
                      <p className="text-sm text-[#1E293B] dark:text-[#E2E8F0] mt-1 whitespace-pre-wrap">
                        {reqItem.reason}
                      </p>
                    </div>

                    {/* Private Documents Side-by-Side */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <SecureDocThumbnail
                        filename={reqItem.idDocFile}
                        label="NID / Passport Photo"
                        onZoom={(url, label) => setZoomDoc({url, label})}
                      />
                      <SecureDocThumbnail
                        filename={reqItem.selfieDocFile}
                        label="Live Selfie with NID"
                        onZoom={(url, label) => setZoomDoc({url, label})}
                      />
                    </div>

                    {/* Review Metadata (for already reviewed items) */}
                    {reqItem.status === 'rejected' && reqItem.rejectionReason && (
                      <div className="p-3 rounded-xl bg-[#FEF2F2] dark:bg-[#3B181A]/60 border border-[#FECACA] dark:border-[#7F1D1D] text-xs text-[#991B1B] dark:text-[#FCA5A5]">
                        <strong>Rejection reason:</strong> {reqItem.rejectionReason}
                        {reqItem.reapplyAfter && (
                          <span className="block mt-1 tabular-nums">
                            30-day reapply unlock: {formatDateLabel(reqItem.reapplyAfter)}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Action Controls for Pending Requests */}
                    {reqItem.status === 'pending' && (
                      <div className="pt-2 border-t border-[#E5E8EE] dark:border-[#252A34] space-y-3">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleApproveRequest(reqItem)}
                            className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs sm:text-sm font-semibold disabled:opacity-60 transition-colors cursor-pointer"
                          >
                            {isBusy ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Check className="w-4 h-4" />
                            )}
                            <span>Approve &amp; Grant Blue Tick</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              if (isRejecting) {
                                setRejectingId(null);
                                setRejectReasonText('');
                              } else {
                                setRejectingId(reqItem.id);
                                setRejectReasonText('');
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-white dark:bg-[#1E222B] border border-[#FECACA] dark:border-[#7F1D1D] text-[#DC2626] dark:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#3B181A] text-xs sm:text-sm font-semibold disabled:opacity-60 transition-colors cursor-pointer"
                          >
                            <XCircle className="w-4 h-4" />
                            <span>{isRejecting ? 'Cancel Rejection' : 'Reject with Reason'}</span>
                          </button>
                        </div>

                        {isRejecting && (
                          <div className="p-3.5 rounded-xl bg-[#FEF2F2]/60 dark:bg-[#2C1215]/70 border border-[#FECACA] dark:border-[#7F1D1D] space-y-2.5">
                            <p className="text-xs font-semibold text-[#991B1B] dark:text-[#FECACA]">
                              Select or write rejection reason (user will receive a notification and 30-day reapply cooldown):
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {REJECTION_PRESETS.map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => setRejectReasonText(preset)}
                                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#334155] text-[11px] text-[#334155] dark:text-[#CBD5E1] hover:border-[#DC2626] text-left cursor-pointer"
                                >
                                  {preset}
                                </button>
                              ))}
                            </div>
                            <textarea
                              rows={2}
                              value={rejectReasonText}
                              onChange={(e) => setRejectReasonText(e.target.value)}
                              placeholder="Enter specific reason for rejecting this verification request..."
                              className="w-full p-2.5 rounded-lg bg-white dark:bg-[#16191F] border border-[#CBD5E1] dark:border-[#334155] text-xs text-[#0F172A] dark:text-white focus:outline-none focus:border-[#DC2626]"
                            />
                            <div className="flex justify-end">
                              <button
                                type="button"
                                disabled={isBusy || rejectReasonText.trim().length < 5}
                                onClick={() => handleRejectRequest(reqItem)}
                                className="inline-flex items-center gap-1.5 px-4 h-9 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                              >
                                {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                <span>Confirm Rejection (30-Day Cooldown)</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {/* Active Verified Accounts Management */}
          {adminOverview && adminOverview.verifiedAccounts.length > 0 && (
            <section className="bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <VerifiedBadge size="sm" />
                  <h2 className="font-display font-bold text-base text-[#0F172A] dark:text-white">
                    Currently Verified Accounts ({adminOverview.verifiedAccounts.length})
                  </h2>
                </div>
              </div>

              <div className="divide-y divide-[#E5E8EE] dark:divide-[#252A34]">
                {adminOverview.verifiedAccounts.map((acc) => {
                  const isConfirming = confirmRevokeUid === acc.uid;
                  const isRevoking = revokingUid === acc.uid;
                  return (
                    <div
                      key={acc.uid}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-sm text-[#0F172A] dark:text-white truncate">
                            {acc.fullName || acc.uid}
                          </span>
                          <VerifiedBadge size="sm" />
                        </div>
                        <p className="text-xs text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                          {acc.category} · Verified {formatDateLabel(acc.verifiedAt)}
                          {acc.isOwnerVerified ? ' · Owner Verified' : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isConfirming ? (
                          <>
                            <button
                              type="button"
                              disabled={isRevoking}
                              onClick={() => handleRevokeBadge(acc.uid, acc.fullName || acc.uid)}
                              className="px-3 h-8 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-60 cursor-pointer"
                            >
                              {isRevoking && <Loader2 className="w-3 h-3 animate-spin" />}
                              <span>Confirm Revoke</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeUid(null)}
                              className="px-2.5 h-8 rounded-lg bg-[#F4F6F9] dark:bg-[#232732] text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRevokeUid(acc.uid)}
                            className="px-3 h-8 rounded-lg border border-[#E5E8EE] dark:border-[#334155] hover:border-[#DC2626] text-xs font-semibold text-[#64748B] hover:text-[#DC2626] dark:text-[#94A3B8] dark:hover:text-[#F87171] transition-colors cursor-pointer"
                          >
                            Revoke Badge
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Full-Size Secure Document Lightbox */}
      {zoomDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={zoomDoc.label}
          onClick={() => setZoomDoc(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs p-4 flex items-center justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-3xl w-full bg-white dark:bg-[#16191F] border border-[#E5E8EE] dark:border-[#252A34] rounded-2xl overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-[#E5E8EE] dark:border-[#252A34] flex items-center justify-between gap-3">
              <p className="font-display font-semibold text-sm text-[#0F172A] dark:text-white">
                {zoomDoc.label}
              </p>
              <button
                type="button"
                onClick={() => setZoomDoc(null)}
                aria-label="Close document preview"
                className="w-8 h-8 rounded-lg hover:bg-[#F4F6F9] dark:hover:bg-[#232732] flex items-center justify-center text-[#475569] dark:text-[#CBD5E1] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-[#0E1014] flex items-center justify-center max-h-[75vh] overflow-auto">
              <img
                src={zoomDoc.url}
                alt={zoomDoc.label}
                className="max-w-full max-h-[68vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
