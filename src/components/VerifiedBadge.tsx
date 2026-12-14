import {createContext, useCallback, useContext, useEffect, useMemo, useState} from 'react';
import type {ReactNode} from 'react';
import {fetchVerifiedBadgesApi} from '../lib/verificationApi';
import type {VerifiedBadgeInfo} from '../types';

type BadgeSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<BadgeSize, string> = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-[18px] h-[18px]',
  lg: 'w-5 h-5 sm:w-[22px] sm:h-[22px]',
  xl: 'w-7 h-7',
};

interface VerifiedBadgeProps {
  size?: BadgeSize;
  className?: string;
  title?: string;
}

/**
 * Exact Facebook Blue Verified Tick (#1877F2 solid circle + crisp white checkmark).
 */
export function VerifiedBadge({
  size = 'sm',
  className = '',
  title = 'Verified Account',
}: VerifiedBadgeProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      role="img"
      aria-label={title}
      className={`inline-block shrink-0 align-middle select-none ${SIZE_CLASSES[size]} ${className}`}
    >
      <title>{title}</title>
      <circle cx="12" cy="12" r="11" fill="#1877F2" />
      <path
        d="M9.95 16.55L6.1 12.7L7.62 11.18L9.95 13.51L16.38 7.08L17.9 8.6L9.95 16.55Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

interface VerifiedUsersContextValue {
  badges: VerifiedBadgeInfo[];
  loading: boolean;
  isVerified: (uid?: string | null, numericId?: number | null) => boolean;
  getBadge: (uid?: string | null, numericId?: number | null) => VerifiedBadgeInfo | null;
  refreshBadges: () => Promise<void>;
}

const VerifiedUsersContext = createContext<VerifiedUsersContextValue>({
  badges: [],
  loading: false,
  isVerified: () => false,
  getBadge: () => null,
  refreshBadges: async () => {},
});

export function VerifiedUsersProvider({children}: {children: ReactNode}) {
  const [badges, setBadges] = useState<VerifiedBadgeInfo[]>([]);
  const [loading, setLoading] = useState(true);

  const refreshBadges = useCallback(async () => {
    try {
      const list = await fetchVerifiedBadgesApi();
      setBadges(list);
    } catch {
      // Keep last known badges if network request momentarily fails
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshBadges();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshBadges();
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [refreshBadges]);

  const {byUid, byNumericId} = useMemo(() => {
    const uidMap = new Map<string, VerifiedBadgeInfo>();
    const numMap = new Map<number, VerifiedBadgeInfo>();
    for (const badge of badges) {
      if (badge.uid) {
        uidMap.set(badge.uid, badge);
      }
      if (typeof badge.numericId === 'number' && badge.numericId > 0) {
        numMap.set(badge.numericId, badge);
      }
    }
    return {byUid: uidMap, byNumericId: numMap};
  }, [badges]);

  const getBadge = useCallback(
    (uid?: string | null, numericId?: number | null): VerifiedBadgeInfo | null => {
      if (uid && byUid.has(uid)) {
        return byUid.get(uid) || null;
      }
      if (typeof numericId === 'number' && numericId > 0 && byNumericId.has(numericId)) {
        return byNumericId.get(numericId) || null;
      }
      return null;
    },
    [byUid, byNumericId],
  );

  const isVerified = useCallback(
    (uid?: string | null, numericId?: number | null): boolean => {
      return getBadge(uid, numericId) !== null;
    },
    [getBadge],
  );

  const value = useMemo<VerifiedUsersContextValue>(
    () => ({
      badges,
      loading,
      isVerified,
      getBadge,
      refreshBadges,
    }),
    [badges, loading, isVerified, getBadge, refreshBadges],
  );

  return <VerifiedUsersContext.Provider value={value}>{children}</VerifiedUsersContext.Provider>;
}

export function useVerifiedUsers(): VerifiedUsersContextValue {
  return useContext(VerifiedUsersContext);
}
