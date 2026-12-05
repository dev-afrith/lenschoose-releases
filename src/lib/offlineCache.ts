import type { ApprovalStatus, BenefitImage, Brand } from '../types/lenschoose';

export const OFFLINE_AUTH_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days bounded offline window
const SNAPSHOT_KEY_PREFIX = 'lenschoose_offline_snapshot_v1_';
const IMAGE_CACHE_NAME = 'lenschoose-benefit-images-v1';

export interface OfflineSnapshot {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  isActualAdmin: boolean;
  approvalStatus: ApprovalStatus;
  brands: Brand[];
  benefits: BenefitImage[];
  lastSyncedAt: number;
  authVerifiedAt: number;
}

function getSnapshotKey(uid: string): string {
  return `${SNAPSHOT_KEY_PREFIX}${uid}`;
}

export function loadOfflineSnapshot(uid: string): OfflineSnapshot | null {
  try {
    const raw = window.localStorage.getItem(getSnapshotKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineSnapshot>;
    if (!parsed || parsed.uid !== uid || !Array.isArray(parsed.brands) || !Array.isArray(parsed.benefits)) {
      return null;
    }
    return {
      uid: parsed.uid,
      email: String(parsed.email ?? ''),
      displayName: String(parsed.displayName ?? 'Optician'),
      photoURL: String(parsed.photoURL ?? ''),
      isActualAdmin: Boolean(parsed.isActualAdmin),
      approvalStatus: (parsed.approvalStatus as ApprovalStatus | undefined) ?? 'pending',
      brands: parsed.brands,
      benefits: parsed.benefits,
      lastSyncedAt: Number(parsed.lastSyncedAt ?? 0),
      authVerifiedAt: Number(parsed.authVerifiedAt ?? 0),
    };
  } catch {
    return null;
  }
}

export function isOfflineAuthorizationValid(snapshot: OfflineSnapshot | null, now = Date.now()): boolean {
  if (!snapshot) return false;
  const authorized = snapshot.isActualAdmin || snapshot.approvalStatus === 'approved';
  if (!authorized || snapshot.authVerifiedAt <= 0) return false;
  return now - snapshot.authVerifiedAt <= OFFLINE_AUTH_MAX_AGE_MS;
}

export function saveOfflineSnapshot(snapshot: OfflineSnapshot): void {
  try {
    window.localStorage.setItem(getSnapshotKey(snapshot.uid), JSON.stringify(snapshot));
  } catch {
    // Ignore quota exceeded on localStorage
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Caches remote or local benefit image content as offline-safe data URLs (and in CacheStorage)
 * so coating and design images render identically without internet access.
 */
export async function cacheBenefitImagesForOffline(benefits: BenefitImage[]): Promise<BenefitImage[]> {
  if (typeof window === 'undefined' || benefits.length === 0) return benefits;

  const cache = 'caches' in window ? await caches.open(IMAGE_CACHE_NAME).catch(() => null) : null;

  return Promise.all(
    benefits.map(async (item) => {
      if (!item.imageUrl || item.imageUrl.startsWith('data:')) {
        return item;
      }
      try {
        let response: Response | undefined;
        if (cache) {
          response = await cache.match(item.imageUrl);
        }
        if (!response) {
          const fetched = await fetch(item.imageUrl);
          if (fetched.ok) {
            if (cache) {
              await cache.put(item.imageUrl, fetched.clone()).catch(() => {});
            }
            response = fetched;
          }
        }
        if (response) {
          const blob = await response.blob();
          const dataUrl = await blobToDataUrl(blob);
          if (dataUrl.startsWith('data:')) {
            return { ...item, imageUrl: dataUrl };
          }
        }
      } catch {
        // Keep original URL if offline fetch fails
      }
      return item;
    }),
  );
}

export function formatSyncTimestamp(ts: number | null): string {
  if (!ts || ts <= 0) return 'Not synced yet';
  try {
    return new Date(ts).toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Recently';
  }
}
