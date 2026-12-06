import {
  type ApprovalStatus,
  type BenefitImage,
  type Brand,
  type CoatingCategory,
  type CoatingVariation,
  DEFAULT_COATING_CATEGORIES,
  mergeWithDefaultCoatingCategories,
} from '../types/lenschoose';

export const OFFLINE_AUTH_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days bounded offline window
const SNAPSHOT_KEY_PREFIX = 'lenschoose_offline_snapshot_v1_';
const DRAFT_KEY_PREFIX = 'lenschoose_calc_draft_v1_';
const IMAGE_CACHE_NAME = 'lenschoose-benefit-images-v1';
const IDB_NAME = 'lenschoose_offline_store_v1';
const IDB_STORE = 'snapshots';

export interface OfflineSnapshot {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  isActualAdmin: boolean;
  approvalStatus: ApprovalStatus;
  brands: Brand[];
  benefits: BenefitImage[];
  coatingCategories?: CoatingCategory[];
  coatingVariations?: CoatingVariation[];
  lastSyncedAt: number;
  authVerifiedAt: number;
}

function getSnapshotKey(uid: string): string {
  return `${SNAPSHOT_KEY_PREFIX}${uid}`;
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'uid' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function repairOfflineSnapshot(snapshot: OfflineSnapshot): { snapshot: OfflineSnapshot; repaired: boolean } {
  const rawCategories = Array.isArray(snapshot.coatingCategories) ? snapshot.coatingCategories : [];
  const mergedCategories = mergeWithDefaultCoatingCategories(rawCategories);
  const rawIds = new Set(rawCategories.map((c) => c.id));
  const repaired =
    !Array.isArray(snapshot.coatingCategories) ||
    mergedCategories.some((c) => !rawIds.has(c.id)) ||
    !Array.isArray(snapshot.coatingVariations);

  return {
    repaired,
    snapshot: {
      ...snapshot,
      coatingCategories: mergedCategories.length > 0 ? mergedCategories : DEFAULT_COATING_CATEGORIES,
      coatingVariations: Array.isArray(snapshot.coatingVariations) ? snapshot.coatingVariations : [],
    },
  };
}

export async function loadOfflineSnapshotAsync(uid: string): Promise<OfflineSnapshot | null> {
  const db = await openOfflineDb();
  if (db) {
    try {
      const rec = await new Promise<OfflineSnapshot | null>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const getReq = store.get(uid);
        getReq.onsuccess = () => resolve((getReq.result as OfflineSnapshot | undefined) ?? null);
        getReq.onerror = () => resolve(null);
      });
      if (rec && rec.uid === uid && Array.isArray(rec.brands) && Array.isArray(rec.benefits)) {
        const { snapshot, repaired } = repairOfflineSnapshot(rec);
        if (repaired) {
          saveOfflineSnapshot(snapshot);
        }
        return snapshot;
      }
    } catch {
      // Fall back to localStorage
    }
  }
  return loadOfflineSnapshot(uid);
}

export function loadOfflineSnapshot(uid: string): OfflineSnapshot | null {
  try {
    const raw = window.localStorage.getItem(getSnapshotKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineSnapshot>;
    if (!parsed || parsed.uid !== uid || !Array.isArray(parsed.brands) || !Array.isArray(parsed.benefits)) {
      return null;
    }
    const baseSnapshot: OfflineSnapshot = {
      uid: parsed.uid,
      email: String(parsed.email ?? ''),
      displayName: String(parsed.displayName ?? 'Optician'),
      photoURL: String(parsed.photoURL ?? ''),
      isActualAdmin: Boolean(parsed.isActualAdmin),
      approvalStatus: (parsed.approvalStatus as ApprovalStatus | undefined) ?? 'pending',
      brands: parsed.brands,
      benefits: parsed.benefits,
      coatingCategories: Array.isArray(parsed.coatingCategories)
        ? parsed.coatingCategories
        : DEFAULT_COATING_CATEGORIES,
      coatingVariations: Array.isArray(parsed.coatingVariations) ? parsed.coatingVariations : [],
      lastSyncedAt: Number(parsed.lastSyncedAt ?? 0),
      authVerifiedAt: Number(parsed.authVerifiedAt ?? 0),
    };
    const { snapshot, repaired } = repairOfflineSnapshot(baseSnapshot);
    if (repaired) {
      saveOfflineSnapshot(snapshot);
    }
    return snapshot;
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
  const normalizedSnapshot: OfflineSnapshot = {
    ...snapshot,
    coatingCategories: mergeWithDefaultCoatingCategories(snapshot.coatingCategories ?? []),
  };
  // Atomic persistence in IndexedDB (primary store for structured data + images)
  void openOfflineDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(normalizedSnapshot);
    } catch {
      // Ignore IDB write failures
    }
  });

  // Compact fallback in localStorage: avoid duplicating large data:image base64 strings
  try {
    const compactBenefits = normalizedSnapshot.benefits.map((b) =>
      b.imageUrl.startsWith('data:') && b.imageUrl.length > 4096
        ? { ...b, imageUrl: '' }
        : b,
    );
    window.localStorage.setItem(
      getSnapshotKey(normalizedSnapshot.uid),
      JSON.stringify({ ...normalizedSnapshot, benefits: compactBenefits }),
    );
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
 * so coating and design images render identically without internet access or Firebase quota.
 * Skips re-downloading URLs already present in CacheStorage.
 */
export async function cacheBenefitImagesForOffline(benefits: BenefitImage[]): Promise<BenefitImage[]> {
  if (typeof window === 'undefined' || benefits.length === 0) return benefits;

  const cache = 'caches' in window ? await caches.open(IMAGE_CACHE_NAME).catch(() => null) : null;
  const activeUrls = new Set(benefits.map((b) => b.imageUrl).filter((u) => u && !u.startsWith('data:')));

  const resolved = await Promise.all(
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

  // Evict obsolete image URLs no longer referenced by current benefits
  if (cache) {
    void cache.keys().then((requests) => {
      for (const req of requests) {
        if (!activeUrls.has(req.url) && !activeUrls.has(new URL(req.url).pathname)) {
          void cache.delete(req);
        }
      }
    }).catch(() => {});
  }

  return resolved;
}

export function loadCalculationDraft<T>(uid: string): T | null {
  try {
    const raw = window.localStorage.getItem(`${DRAFT_KEY_PREFIX}${uid}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function saveCalculationDraft<T>(uid: string, draft: T): void {
  try {
    window.localStorage.setItem(`${DRAFT_KEY_PREFIX}${uid}`, JSON.stringify(draft));
  } catch {
    // Ignore storage errors
  }
}

export function clearCalculationDraft(uid: string): void {
  try {
    window.localStorage.removeItem(`${DRAFT_KEY_PREFIX}${uid}`);
  } catch {
    // Ignore storage errors
  }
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
