import {auth} from './firebase';
import type {
  AdminVerificationOverview,
  MyVerificationStatus,
  VerificationCategory,
  VerificationRequestItem,
  VerifiedBadgeInfo,
} from '../types';

async function getAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to continue.');
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    ...(extra || {}),
  };
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(res.ok ? 'Invalid server response.' : `Request failed (${res.status}).`);
    }
  }
  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data && 'error' in data
        ? String((data as {error?: unknown}).error || '')
        : '';
    throw new Error(errMsg || `Request failed (${res.status}).`);
  }
  return data as T;
}

export async function fetchVerifiedBadgesApi(): Promise<VerifiedBadgeInfo[]> {
  const res = await fetch('/api/verification/badges', {
    method: 'GET',
    cache: 'no-store',
  });
  const data = await parseJsonResponse<{badges: VerifiedBadgeInfo[]}>(res);
  return Array.isArray(data.badges) ? data.badges : [];
}

export async function fetchMyVerificationStatusApi(): Promise<MyVerificationStatus> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/verification/me', {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  return parseJsonResponse<MyVerificationStatus>(res);
}

export async function submitVerificationRequestApi(payload: {
  fullName: string;
  category: VerificationCategory;
  idPhotoDataUrl: string;
  selfiePhotoDataUrl: string;
  reason: string;
  numericId?: number;
  avatarUrl?: string;
}): Promise<{ok: boolean; message?: string; status?: MyVerificationStatus}> {
  const headers = await getAuthHeaders({'Content-Type': 'application/json'});
  const res = await fetch('/api/verification/apply', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      fullName: payload.fullName,
      category: payload.category,
      idDocDataUrl: payload.idPhotoDataUrl,
      selfieDataUrl: payload.selfiePhotoDataUrl,
      reason: payload.reason,
      numericId: payload.numericId,
      applicantAvatar: payload.avatarUrl || '',
    }),
  });
  return parseJsonResponse<{ok: boolean; message?: string; status?: MyVerificationStatus}>(res);
}

export async function verifyMyselfAsOwnerApi(payload: {
  fullName?: string;
  category?: VerificationCategory;
  numericId?: number;
}): Promise<{ok: boolean; verified: boolean; badge: VerifiedBadgeInfo}> {
  const headers = await getAuthHeaders({'Content-Type': 'application/json'});
  const res = await fetch('/api/verification/owner-verify-self', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ok: boolean; verified: boolean; badge: VerifiedBadgeInfo}>(res);
}

export async function markVerificationNotificationsReadApi(): Promise<{ok: boolean}> {
  const headers = await getAuthHeaders({'Content-Type': 'application/json'});
  const res = await fetch('/api/verification/notifications/read-all', {
    method: 'POST',
    headers,
    body: JSON.stringify({}),
  });
  return parseJsonResponse<{ok: boolean}>(res);
}

export async function fetchAdminVerificationRequestsApi(
  status: 'all' | 'pending' | 'approved' | 'rejected' = 'all',
): Promise<AdminVerificationOverview> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/verification/admin/requests?status=${encodeURIComponent(status)}`,
    {
      method: 'GET',
      headers,
      cache: 'no-store',
    },
  );
  return parseJsonResponse<AdminVerificationOverview>(res);
}

export async function reviewVerificationRequestApi(
  requestId: number,
  action: 'approve' | 'reject',
  rejectionReason?: string,
): Promise<{ok: boolean; status: 'approved' | 'rejected'; request: VerificationRequestItem}> {
  const headers = await getAuthHeaders({'Content-Type': 'application/json'});
  const res = await fetch(`/api/verification/admin/requests/${requestId}/review`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action,
      rejectionReason: rejectionReason || '',
    }),
  });
  return parseJsonResponse<{
    ok: boolean;
    status: 'approved' | 'rejected';
    request: VerificationRequestItem;
  }>(res);
}

export async function revokeVerifiedBadgeAdminApi(uid: string): Promise<{ok: boolean}> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/verification/admin/badges/${encodeURIComponent(uid)}`, {
    method: 'DELETE',
    headers,
  });
  return parseJsonResponse<{ok: boolean}>(res);
}

export async function fetchSecureVerificationDocBlobUrl(filename: string): Promise<string> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/verification/documents/${encodeURIComponent(filename)}`, {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Could not load document (${res.status}).`);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

/**
 * Resize and compress uploaded NID/Passport or selfie photos to a crisp JPEG data URL
 * so document text stays readable while staying well under the 8 MB server limit.
 */
export function compressVerificationImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type.toLowerCase())) {
      reject(new Error('Please select a JPG, PNG, or WebP photo.'));
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      reject(new Error('Image file is too large (max 15 MB before compression).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        reject(new Error('Selected image appears empty.'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxSide = 1400;
        let {width, height} = img;
        if (width > maxSide || height > maxSide) {
          if (width >= height) {
            height = Math.round((height * maxSide) / width);
            width = maxSide;
          } else {
            width = Math.round((width * maxSide) / height);
            height = maxSide;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL('image/jpeg', 0.86);
        resolve(compressed);
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}
