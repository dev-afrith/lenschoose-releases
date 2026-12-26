import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import {
  browserLocalPersistence,
  getRedirectResult,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  inMemoryPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  seedDefaultsIfAdmin,
} from '../lib/firebase';
import {
  cacheBenefitImagesForOffline,
  isOfflineAuthorizationValid,
  loadOfflineSnapshot,
  loadOfflineSnapshotAsync,
  saveOfflineSnapshot,
} from '../lib/offlineCache';
import { clearAllBrandMediaCache } from '../lib/brandMediaStorage';
import {
  type ApprovalStatus,
  type BenefitImage,
  type Brand,
  type BrandMediaItem,
  type BrandMediaStorageProvider,
  type BrandMediaType,
  type CoatingCategory,
  type CoatingVariation,
  DEFAULT_COATING_CATEGORIES,
  type LegacyCoatingKey,
  mergeWithDefaultCoatingCategories,
  sortBrandMedia,
  sortBrandsByPriority,
  sortCoatingCategories,
  sortCoatingVariations,
  type UserRole,
} from '../types/lenschoose';

export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'quota-limited' | 'error';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  isActualAdmin: boolean;
  approvalStatus: ApprovalStatus | null;
  effectiveRole: UserRole;
  previewAsUser: boolean;
  setPreviewAsUser: (val: boolean) => void;
  brands: Brand[];
  activeBrands: Brand[];
  brandMedia: BrandMediaItem[];
  brandMediaByBrandId: Map<string, { images: BrandMediaItem[]; videos: BrandMediaItem[] }>;
  benefits: BenefitImage[];
  coatingCategories: CoatingCategory[];
  activeCoatingCategories: CoatingCategory[];
  coatingVariations: CoatingVariation[];
  activeCoatingVariations: CoatingVariation[];
  dataLoading: boolean;
  signingIn: boolean;
  authError: string | null;
  syncNotice: string | null;
  isOnline: boolean;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  signInWithGoogle: () => Promise<void>;
  clearAuthError: () => void;
  retryProfileSync: () => Promise<void>;
  refreshData: () => Promise<'synced' | 'offline'>;
  logout: () => Promise<void>;
  updateThemePreference: (theme: string) => Promise<void>;
  showLastActive: boolean;
  updateShowLastActive: (enabled: boolean) => Promise<void>;
  mutateCoatingCategoriesLocal: (updater: (prev: CoatingCategory[]) => CoatingCategory[]) => void;
  mutateCoatingVariationsLocal: (updater: (prev: CoatingVariation[]) => CoatingVariation[]) => void;
}

function formatAuthError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const code = (error as { code?: string } | null)?.code ?? '';
  const lower = `${code} ${raw}`.toLowerCase();

  if (
    lower.includes('popup-closed-by-user') ||
    lower.includes('cancelled-popup-request') ||
    lower.includes('cancel') ||
    lower.includes('12501')
  ) {
    return 'Sign-in was cancelled. Tap "Continue with Google" to try again.';
  }
  if (lower.includes('network-request-failed') || lower.includes('network error')) {
    return 'Network error while signing in. Please check your internet connection and try again.';
  }
  if (lower.includes('nocredential') || lower.includes('no credential')) {
    return 'No Google account was found on this device. Please add a Google account in device Settings and try again.';
  }
  if (lower.includes('unauthorized-domain')) {
    return 'This web domain is not authorized for Google Sign-In in Firebase Console.';
  }
  if (lower.includes('popup-blocked')) {
    return 'Browser blocked the Google Sign-In popup. Please allow popups for this site and try again.';
  }
  if (lower.includes('web-storage-unsupported') || lower.includes('operation-not-supported-in-this-environment')) {
    return 'Browser storage or third-party cookies are restricted on this device. Enable site cookies/storage or try another browser.';
  }
  if (lower.includes('invalid-credential') || lower.includes('developer_error')) {
    return 'Google Sign-In configuration mismatch. Please verify Firebase OAuth and SHA-1 settings.';
  }
  return raw || 'Sign-in failed. Please try again.';
}

function isIOSStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const isIOS = /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  const isStandalone = nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
  return Boolean(isIOS && isStandalone);
}

function formatFirebaseSyncError(error: unknown): string {
  const code = String((error as { code?: string } | null)?.code ?? '').trim();
  const msg = error instanceof Error ? error.message : String(error ?? 'Unable to sync right now.');
  if (code && !msg.toLowerCase().includes(code.toLowerCase())) {
    return `[${code}] ${msg}`;
  }
  return msg;
}

function isQuotaOrNetworkError(error: unknown): 'quota' | 'network' | null {
  const msg = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  const code = ((error as { code?: string } | null)?.code ?? '').toLowerCase();
  if (code.includes('resource-exhausted') || msg.includes('resource-exhausted') || msg.includes('quota')) {
    return 'quota';
  }
  if (
    code.includes('unavailable') ||
    msg.includes('unavailable') ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('failed to fetch')
  ) {
    return 'network';
  }
  return null;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isActualAdmin, setIsActualAdmin] = useState(false);
  const [approvalStatus, setApprovalStatus] = useState<ApprovalStatus | null>(null);
  const [showLastActive, setShowLastActive] = useState(true);
  const [previewAsUser, setPreviewAsUser] = useState(false);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandMedia, setBrandMedia] = useState<BrandMediaItem[]>([]);
  const [benefits, setBenefits] = useState<BenefitImage[]>([]);
  const [coatingCategories, setCoatingCategories] = useState<CoatingCategory[]>(DEFAULT_COATING_CATEGORIES);
  const [coatingVariations, setCoatingVariations] = useState<CoatingVariation[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'syncing',
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const brandsRef = React.useRef<Brand[]>([]);
  const benefitsRef = React.useRef<BenefitImage[]>([]);
  const categoriesRef = React.useRef<CoatingCategory[]>(DEFAULT_COATING_CATEGORIES);
  const variationsRef = React.useRef<CoatingVariation[]>([]);
  const retryTimerRef = React.useRef<number | null>(null);
  const refreshInFlightRef = React.useRef<Promise<'synced' | 'offline'> | null>(null);
  const serverSyncedBenefitsRef = React.useRef(false);
  const serverSyncedCategoriesRef = React.useRef(false);
  const serverSyncedVariationsRef = React.useRef(false);

  useEffect(() => {
    brandsRef.current = brands;
  }, [brands]);

  useEffect(() => {
    benefitsRef.current = benefits;
  }, [benefits]);

  useEffect(() => {
    categoriesRef.current = coatingCategories;
  }, [coatingCategories]);

  useEffect(() => {
    variationsRef.current = coatingVariations;
  }, [coatingVariations]);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    let cancelled = false;
    void getRedirectResult(auth).catch((error) => {
      if (!cancelled) {
        setAuthError(formatAuthError(error));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const syncUserProfile = async (firebaseUser: User) => {
    let adminDocExists = false;
    if (firebaseUser.emailVerified) {
      try {
        const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid));
        adminDocExists = adminSnap.exists();
      } catch (err) {
        const cached = loadOfflineSnapshot(firebaseUser.uid);
        if (cached && isOfflineAuthorizationValid(cached)) {
          adminDocExists = cached.isActualAdmin;
        } else if (isQuotaOrNetworkError(err)) {
          throw err;
        }
      }
    }

    const adminStatus = adminDocExists;
    setIsActualAdmin(adminStatus);

    const userRef = doc(db, 'users', firebaseUser.uid);
    let existingUser;
    try {
      existingUser = await getDocFromServer(userRef);
    } catch {
      existingUser = await getDoc(userRef);
    }

    const safeName = (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Optician').slice(0, 120);
    const safeEmail = (firebaseUser.email || 'unknown@lenschoose.app').slice(0, 200);
    const providerPhoto =
      firebaseUser.photoURL ||
      firebaseUser.providerData?.find((p) => Boolean(p?.photoURL))?.photoURL ||
      '';

    if (!existingUser.exists()) {
      const initialApproval: ApprovalStatus = adminStatus ? 'approved' : 'pending';
      await setDoc(userRef, {
        uid: firebaseUser.uid,
        email: safeEmail,
        displayName: safeName,
        photoURL: providerPhoto,
        role: adminStatus ? 'admin' : 'user',
        approvalStatus: initialApproval,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setApprovalStatus(initialApproval);
    } else {
      const existingData = existingUser.data();
      const persistedShowLastActive =
        typeof existingData.showLastActive === 'boolean' ? existingData.showLastActive : true;
      setShowLastActive(persistedShowLastActive);
      const currentApproval: ApprovalStatus = adminStatus
        ? 'approved'
        : (existingData.approvalStatus as ApprovalStatus | undefined) ?? 'approved';
      setApprovalStatus(currentApproval);
      const nextPhoto = providerPhoto || (typeof existingData.photoURL === 'string' ? existingData.photoURL : '');
      const profileChanged =
        existingData.displayName !== safeName ||
        existingData.email !== safeEmail ||
        (existingData.photoURL || '') !== nextPhoto;
      if (profileChanged) {
        await setDoc(
          userRef,
          {
            displayName: safeName,
            email: safeEmail,
            photoURL: nextPhoto,
            ...(persistedShowLastActive ? { updatedAt: serverTimestamp() } : {}),
          },
          { merge: true },
        );
      }
    }

    if (adminStatus) {
      await seedDefaultsIfAdmin(firebaseUser.uid);
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setAuthError(null);
      if (!firebaseUser) {
        clearAllBrandMediaCache();
        setUser(null);
        setIsActualAdmin(false);
        setApprovalStatus(null);
        setPreviewAsUser(false);
        setBrands([]);
        setBrandMedia([]);
        setBenefits([]);
        setCoatingCategories(DEFAULT_COATING_CATEGORIES);
        setCoatingVariations([]);
        setLastSyncedAt(null);
        serverSyncedBenefitsRef.current = false;
        serverSyncedCategoriesRef.current = false;
        serverSyncedVariationsRef.current = false;
        setDataLoading(false);
        setAuthReady(true);
        return;
      }

      serverSyncedBenefitsRef.current = false;
      serverSyncedCategoriesRef.current = false;
      serverSyncedVariationsRef.current = false;
      setUser(firebaseUser);
      setDataLoading(true);

      // Hydrate last-known-good offline snapshot immediately (sync localStorage + async IndexedDB)
      const cached = loadOfflineSnapshot(firebaseUser.uid);
      if (cached && isOfflineAuthorizationValid(cached)) {
        setIsActualAdmin(cached.isActualAdmin);
        setApprovalStatus(cached.approvalStatus);
        if (cached.brands.length > 0) setBrands(sortBrandsByPriority(cached.brands));
        if (cached.benefits.length > 0) setBenefits(cached.benefits);
        if (cached.coatingCategories && cached.coatingCategories.length > 0) {
          setCoatingCategories(mergeWithDefaultCoatingCategories(cached.coatingCategories));
        }
        if (cached.coatingVariations) setCoatingVariations(cached.coatingVariations);
        if (cached.lastSyncedAt > 0) setLastSyncedAt(cached.lastSyncedAt);
      }

      void loadOfflineSnapshotAsync(firebaseUser.uid).then((idbSnap) => {
        if (idbSnap && isOfflineAuthorizationValid(idbSnap)) {
          if (idbSnap.brands.length > 0 && brandsRef.current.length === 0) {
            setBrands(sortBrandsByPriority(idbSnap.brands));
          }
          if (idbSnap.benefits.length > 0 && !serverSyncedBenefitsRef.current) {
            setBenefits(idbSnap.benefits);
          }
          if (
            idbSnap.coatingCategories &&
            idbSnap.coatingCategories.length > 0 &&
            !serverSyncedCategoriesRef.current
          ) {
            setCoatingCategories(mergeWithDefaultCoatingCategories(idbSnap.coatingCategories));
          }
          if (idbSnap.coatingVariations && variationsRef.current.length === 0) {
            setCoatingVariations(idbSnap.coatingVariations);
          }
        }
      });

      try {
        setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
        await syncUserProfile(firebaseUser);
      } catch (error) {
        const kind = isQuotaOrNetworkError(error);
        if (kind && cached && isOfflineAuthorizationValid(cached)) {
          setSyncStatus(kind === 'quota' ? 'quota-limited' : 'offline');
          setDataLoading(false);
        } else {
          console.error('User sync error:', error);
          setSyncStatus('error');
          setAuthError(error instanceof Error ? error.message : 'Unable to sync user profile.');
        }
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  const retryProfileSync = async () => {
    if (!auth.currentUser) return;
    setAuthError(null);
    await syncUserProfile(auth.currentUser);
  };

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      return;
    }

    const unsubProfile = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (snap.exists()) {
          const snapData = snap.data();
          if (typeof snapData.showLastActive === 'boolean') {
            setShowLastActive(snapData.showLastActive);
          }
        }
        if (isActualAdmin) {
          setApprovalStatus('approved');
          return;
        }
        if (!snap.exists()) {
          setApprovalStatus('pending');
          return;
        }
        const data = snap.data();
        const status = (data.approvalStatus as ApprovalStatus | undefined) ?? 'approved';
        setApprovalStatus(status);
      },
      (error) => {
        console.error('User profile listener error:', error);
      },
    );

    return () => {
      unsubProfile();
    };
  }, [authReady, user, isActualAdmin]);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      return;
    }

    if (!isActualAdmin && approvalStatus !== 'approved') {
      clearAllBrandMediaCache();
      setBrands([]);
      setBrandMedia([]);
      setBenefits([]);
      setCoatingCategories(DEFAULT_COATING_CATEGORIES);
      setCoatingVariations([]);
      setDataLoading(false);
      return;
    }

    const brandsQuery = isActualAdmin
      ? query(collection(db, 'brands'))
      : query(collection(db, 'brands'), where('isActive', '==', true));

    const benefitsQuery = isActualAdmin
      ? query(collection(db, 'benefitImages'))
      : query(collection(db, 'benefitImages'), where('isActive', '==', true));

    const categoriesQuery = isActualAdmin
      ? query(collection(db, 'coatingCategories'))
      : query(collection(db, 'coatingCategories'), where('isActive', '==', true));

    const variationsQuery = isActualAdmin
      ? query(collection(db, 'coatingVariations'))
      : query(collection(db, 'coatingVariations'), where('isActive', '==', true));

    let brandsLoaded = false;
    let benefitsLoaded = false;
    const persistGoodSnapshot = async (
      nextBrands: Brand[],
      nextBenefits: BenefitImage[],
      nextCategories: CoatingCategory[] = categoriesRef.current,
      nextVariations: CoatingVariation[] = variationsRef.current,
    ) => {
      if (!user) return;
      const now = Date.now();
      const cachedBenefits = await cacheBenefitImagesForOffline(nextBenefits);
      if (cachedBenefits !== nextBenefits) {
        setBenefits(cachedBenefits);
      }
      saveOfflineSnapshot({
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || 'Optician',
        photoURL: user.photoURL || '',
        isActualAdmin,
        approvalStatus: isActualAdmin ? 'approved' : (approvalStatus ?? 'approved'),
        brands: nextBrands,
        benefits: cachedBenefits,
        coatingCategories: nextCategories,
        coatingVariations: nextVariations,
        lastSyncedAt: now,
        authVerifiedAt: now,
      });
      setLastSyncedAt(now);
      setSyncStatus(navigator.onLine ? 'synced' : 'offline');
    };

    const checkLoaded = () => {
      if (brandsLoaded && benefitsLoaded) {
        setDataLoading(false);
      }
    };

    let lastActiveBrandKey = '';
    const unsubBrands = onSnapshot(
      brandsQuery,
      (snapshot) => {
        if (snapshot.empty && brandsRef.current.length > 0 && snapshot.metadata.fromCache) {
          brandsLoaded = true;
          checkLoaded();
          return;
        }
        const list: Brand[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name ?? ''),
            baseCost: Number(data.baseCost ?? 0),
            description: String(data.description ?? ''),
            isActive: Boolean(data.isActive),
            priorityOrder:
              typeof data.priorityOrder === 'number' && Number.isFinite(data.priorityOrder)
                ? data.priorityOrder
                : undefined,
            createdBy: String(data.createdBy ?? ''),
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          };
        });
        const sorted = sortBrandsByPriority(list);
        if (brandsLoaded && !snapshot.metadata.fromCache) {
          setSyncNotice('Lens data updated in real time by Admin.');
          setTimeout(() => setSyncNotice(null), 3500);
        }
        setBrands(sorted);
        if (!isActualAdmin) {
          const nextIds = sorted.filter((b) => b.isActive).map((b) => b.id);
          const nextKey = nextIds.join(',');
          if (nextKey !== lastActiveBrandKey) {
            lastActiveBrandKey = nextKey;
            subscribeBrandMedia(nextIds);
          }
        }
        brandsLoaded = true;
        checkLoaded();
        if (!snapshot.metadata.fromCache && sorted.length > 0) {
          void persistGoodSnapshot(sorted, benefitsRef.current);
        }
      },
      (error) => {
        const kind = isQuotaOrNetworkError(error);
        if (kind || brandsRef.current.length > 0) {
          setSyncStatus(kind === 'quota' ? 'quota-limited' : 'offline');
          brandsLoaded = true;
          checkLoaded();
          return;
        }
        handleFirestoreError(error, OperationType.LIST, 'brands');
      },
    );

    const unsubBenefits = onSnapshot(
      benefitsQuery,
      (snapshot) => {
        if (snapshot.empty && benefitsRef.current.length > 0 && snapshot.metadata.fromCache) {
          benefitsLoaded = true;
          checkLoaded();
          return;
        }
        const list: BenefitImage[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            category: data.category === 'design' ? 'design' : 'coating',
            title: String(data.title ?? ''),
            subtitle: String(data.subtitle ?? ''),
            imageUrl: String(data.imageUrl ?? ''),
            sortOrder: Number(data.sortOrder ?? 0),
            isActive: Boolean(data.isActive),
            createdBy: String(data.createdBy ?? ''),
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          };
        });
        list.sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
        setBenefits(list);
        benefitsLoaded = true;
        checkLoaded();
        if (!snapshot.metadata.fromCache && list.length > 0) {
          serverSyncedBenefitsRef.current = true;
          void persistGoodSnapshot(brandsRef.current, list);
        }
      },
      (error) => {
        const kind = isQuotaOrNetworkError(error);
        if (kind || benefitsRef.current.length > 0) {
          setSyncStatus(kind === 'quota' ? 'quota-limited' : 'offline');
          benefitsLoaded = true;
          checkLoaded();
          return;
        }
        handleFirestoreError(error, OperationType.LIST, 'benefitImages');
      },
    );

    const unsubCategories = onSnapshot(
      categoriesQuery,
      (snapshot) => {
        if (
          snapshot.metadata.fromCache &&
          !snapshot.metadata.hasPendingWrites &&
          serverSyncedCategoriesRef.current
        ) {
          return;
        }
        if (snapshot.empty) {
          setCoatingCategories(mergeWithDefaultCoatingCategories([]));
          return;
        }
        if (
          snapshot.metadata.fromCache &&
          !snapshot.metadata.hasPendingWrites &&
          categoriesRef.current.length > 0 &&
          snapshot.docs.length < categoriesRef.current.length
        ) {
          // Do not let a partial local cache snapshot shrink the synced category list
          return;
        }
        const list: CoatingCategory[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title ?? ''),
            legacyKey: (data.legacyKey as LegacyCoatingKey | null | undefined) ?? null,
            sortOrder: Number(data.sortOrder ?? 0),
            isActive: Boolean(data.isActive),
            allowManualPricing:
              typeof data.allowManualPricing === 'boolean' ? data.allowManualPricing : undefined,
            createdBy: String(data.createdBy ?? ''),
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          };
        });
        const merged = mergeWithDefaultCoatingCategories(list);
        if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
          serverSyncedCategoriesRef.current = true;
        }
        setCoatingCategories(merged);
        if (!snapshot.metadata.fromCache && list.length > 0) {
          void persistGoodSnapshot(brandsRef.current, benefitsRef.current, merged, variationsRef.current);
        }
      },
      (error) => {
        const kind = isQuotaOrNetworkError(error);
        if (kind) {
          setSyncStatus(kind === 'quota' ? 'quota-limited' : 'offline');
        }
      },
    );

    const unsubVariations = onSnapshot(
      variationsQuery,
      (snapshot) => {
        if (
          snapshot.metadata.fromCache &&
          !snapshot.metadata.hasPendingWrites &&
          serverSyncedVariationsRef.current
        ) {
          return;
        }
        if (
          snapshot.empty &&
          variationsRef.current.length > 0 &&
          snapshot.metadata.fromCache &&
          !snapshot.metadata.hasPendingWrites
        ) {
          return;
        }
        const list: CoatingVariation[] = sortCoatingVariations(
          snapshot.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              categoryId: String(data.categoryId ?? ''),
              title: String(data.title ?? ''),
              price: Number(data.price ?? 0),
              sortOrder:
                typeof data.sortOrder === 'number' && Number.isFinite(data.sortOrder)
                  ? data.sortOrder
                  : undefined,
              appliesToAllBrands: Boolean(data.appliesToAllBrands),
              brandIds: Array.isArray(data.brandIds) ? data.brandIds.map(String) : [],
              brandPriceOverrides:
                data.brandPriceOverrides && typeof data.brandPriceOverrides === 'object'
                  ? (data.brandPriceOverrides as Record<string, number>)
                  : undefined,
              isActive: Boolean(data.isActive),
              createdBy: String(data.createdBy ?? ''),
              createdAt: data.createdAt,
              updatedAt: data.updatedAt,
            };
          }),
        );
        if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
          serverSyncedVariationsRef.current = true;
        }
        setCoatingVariations(list);
        if (!snapshot.metadata.fromCache) {
          void persistGoodSnapshot(brandsRef.current, benefitsRef.current, categoriesRef.current, list);
        }
      },
      (error) => {
        const kind = isQuotaOrNetworkError(error);
        if (kind) {
          setSyncStatus(kind === 'quota' ? 'quota-limited' : 'offline');
        }
      },
    );

    let unsubBrandMedia: () => void = () => {};
    let currentMediaUnsubList: (() => void)[] = [];
    const clearMediaSubs = () => {
      for (const fn of currentMediaUnsubList) fn();
      currentMediaUnsubList = [];
    };

    const subscribeBrandMedia = (activeBrandIds: string[]) => {
      clearMediaSubs();
      if (isActualAdmin) {
        const q = query(collection(db, 'brandMedia'));
        const unsub = onSnapshot(
          q,
          (snapshot) => {
            setBrandMedia(
              sortBrandMedia(
                snapshot.docs.map((d) => {
                  const data = d.data();
                  return {
                    id: d.id,
                    brandId: String(data.brandId ?? ''),
                    type: (data.type === 'video' ? 'video' : 'image') as BrandMediaType,
                    title: String(data.title ?? ''),
                    mimeType: String(data.mimeType ?? ''),
                    sizeBytes: Number(data.sizeBytes ?? 0),
                    width: typeof data.width === 'number' ? data.width : undefined,
                    height: typeof data.height === 'number' ? data.height : undefined,
                    durationSeconds:
                      typeof data.durationSeconds === 'number' ? data.durationSeconds : undefined,
                    storageProvider: (data.storageProvider as BrandMediaStorageProvider) || 'local-test',
                    storagePath: String(data.storagePath ?? ''),
                    downloadUrl: typeof data.downloadUrl === 'string' ? data.downloadUrl : undefined,
                    thumbnailUrl: typeof data.thumbnailUrl === 'string' ? data.thumbnailUrl : undefined,
                    sortOrder: Number(data.sortOrder ?? 0),
                    isActive: Boolean(data.isActive),
                    createdBy: String(data.createdBy ?? ''),
                    createdAt: data.createdAt,
                    updatedAt: data.updatedAt,
                  };
                }),
              ),
            );
          },
          () => setBrandMedia([]),
        );
        currentMediaUnsubList.push(unsub);
        return;
      }

      if (activeBrandIds.length === 0) {
        setBrandMedia([]);
        return;
      }

      // Brand-scoped listeners (max 30 IDs per Firestore 'in' filter) so server-side
      // `allow list` parent-brand check never triggers permission-denied for staff.
      const chunkMap = new Map<number, BrandMediaItem[]>();
      const emitMerged = () => {
        const merged: BrandMediaItem[] = [];
        for (const items of chunkMap.values()) merged.push(...items);
        setBrandMedia(sortBrandMedia(merged));
      };
      for (let i = 0; i < activeBrandIds.length; i += 30) {
        const chunkIdx = i / 30;
        const chunk = activeBrandIds.slice(i, i + 30);
        const q = query(
          collection(db, 'brandMedia'),
          where('brandId', 'in', chunk),
          where('isActive', '==', true),
        );
        const unsub = onSnapshot(
          q,
          (snapshot) => {
            chunkMap.set(
              chunkIdx,
              snapshot.docs.map((d) => {
                const data = d.data();
                return {
                  id: d.id,
                  brandId: String(data.brandId ?? ''),
                  type: (data.type === 'video' ? 'video' : 'image') as BrandMediaType,
                  title: String(data.title ?? ''),
                  mimeType: String(data.mimeType ?? ''),
                  sizeBytes: Number(data.sizeBytes ?? 0),
                  width: typeof data.width === 'number' ? data.width : undefined,
                  height: typeof data.height === 'number' ? data.height : undefined,
                  durationSeconds:
                    typeof data.durationSeconds === 'number' ? data.durationSeconds : undefined,
                  storageProvider: (data.storageProvider as BrandMediaStorageProvider) || 'local-test',
                  storagePath: String(data.storagePath ?? ''),
                  downloadUrl: typeof data.downloadUrl === 'string' ? data.downloadUrl : undefined,
                  thumbnailUrl: typeof data.thumbnailUrl === 'string' ? data.thumbnailUrl : undefined,
                  sortOrder: Number(data.sortOrder ?? 0),
                  isActive: Boolean(data.isActive),
                  createdBy: String(data.createdBy ?? ''),
                  createdAt: data.createdAt,
                  updatedAt: data.updatedAt,
                };
              }),
            );
            emitMerged();
          },
          () => {
            chunkMap.delete(chunkIdx);
            emitMerged();
          },
        );
        currentMediaUnsubList.push(unsub);
      }
    };

    subscribeBrandMedia(brandsRef.current.filter((b) => b.isActive).map((b) => b.id));
    unsubBrandMedia = clearMediaSubs;

    return () => {
      unsubBrands();
      unsubBenefits();
      unsubCategories();
      unsubVariations();
      unsubBrandMedia();
    };
  }, [authReady, user, isActualAdmin, approvalStatus]);

  const clearAuthError = () => setAuthError(null);

  const refreshData = async (): Promise<'synced' | 'offline'> => {
    if (!user || !user.emailVerified) {
      throw new Error('Sign in required to synchronize.');
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOnline(false);
      setSyncStatus('offline');
      return 'offline';
    }
    if (refreshInFlightRef.current) {
      return refreshInFlightRef.current;
    }

    const run = (async (): Promise<'synced' | 'offline'> => {
      setSyncStatus('syncing');
      try {
        const [adminRes, userRes] = await Promise.allSettled([
          getDocFromServer(doc(db, 'admins', user.uid)),
          getDocFromServer(doc(db, 'users', user.uid)),
        ]);

        const adminSnap = adminRes.status === 'fulfilled' ? adminRes.value : null;
        const userSnap = userRes.status === 'fulfilled' ? userRes.value : null;
        if (adminRes.status === 'rejected' && userRes.status === 'rejected') {
          throw adminRes.reason;
        }

        const nextIsAdmin = adminSnap ? adminSnap.exists() : isActualAdmin;
        setIsActualAdmin(nextIsAdmin);

        const nextApproval: ApprovalStatus = nextIsAdmin
          ? 'approved'
          : userSnap && userSnap.exists()
            ? ((userSnap.data().approvalStatus as ApprovalStatus | undefined) ?? 'approved')
            : approvalStatus ?? 'pending';
        setApprovalStatus(nextApproval);

        if (!nextIsAdmin && nextApproval !== 'approved') {
          setBrands([]);
          setBenefits([]);
          setSyncStatus('synced');
          return 'synced';
        }

        const brandsQuery = nextIsAdmin
          ? query(collection(db, 'brands'))
          : query(collection(db, 'brands'), where('isActive', '==', true));
        const benefitsQuery = nextIsAdmin
          ? query(collection(db, 'benefitImages'))
          : query(collection(db, 'benefitImages'), where('isActive', '==', true));
        const categoriesQuery = nextIsAdmin
          ? query(collection(db, 'coatingCategories'))
          : query(collection(db, 'coatingCategories'), where('isActive', '==', true));
        const variationsQuery = nextIsAdmin
          ? query(collection(db, 'coatingVariations'))
          : query(collection(db, 'coatingVariations'), where('isActive', '==', true));

        const [brandsRes, benefitsRes, categoriesRes, variationsRes] = await Promise.allSettled([
          getDocsFromServer(brandsQuery),
          getDocsFromServer(benefitsQuery),
          getDocsFromServer(categoriesQuery),
          getDocsFromServer(variationsQuery),
        ]);

        if (brandsRes.status === 'rejected') {
          console.error('refreshData brands fetch failed:', brandsRes.reason);
          throw brandsRes.reason;
        }
        if (benefitsRes.status === 'rejected') {
          console.error('refreshData benefits fetch failed:', benefitsRes.reason);
          throw benefitsRes.reason;
        }
        if (categoriesRes.status === 'rejected') {
          console.error('refreshData categories fetch failed:', categoriesRes.reason);
          throw categoriesRes.reason;
        }
        if (variationsRes.status === 'rejected') {
          console.error('refreshData variations fetch failed:', variationsRes.reason);
          throw variationsRes.reason;
        }

        const brandsSnap = brandsRes.value;
        const benefitsSnap = benefitsRes.value;
        const categoriesSnap = categoriesRes.value;
        const variationsSnap = variationsRes.value;

        const nextBrands: Brand[] = brandsSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name ?? ''),
            baseCost: Number(data.baseCost ?? 0),
            description: String(data.description ?? ''),
            isActive: Boolean(data.isActive),
            priorityOrder:
              typeof data.priorityOrder === 'number' && Number.isFinite(data.priorityOrder)
                ? data.priorityOrder
                : undefined,
            createdBy: String(data.createdBy ?? ''),
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          };
        });
        const sortedBrands = sortBrandsByPriority(nextBrands);
        setBrands(sortedBrands);

        const nextBenefits: BenefitImage[] = benefitsSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            category: data.category === 'design' ? 'design' : 'coating',
            title: String(data.title ?? ''),
            subtitle: String(data.subtitle ?? ''),
            imageUrl: String(data.imageUrl ?? ''),
            sortOrder: Number(data.sortOrder ?? 0),
            isActive: Boolean(data.isActive),
            createdBy: String(data.createdBy ?? ''),
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          };
        });
        nextBenefits.sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
        const cachedBenefits = await cacheBenefitImagesForOffline(nextBenefits);
        serverSyncedBenefitsRef.current = true;
        setBenefits(cachedBenefits);

        const nextCategories: CoatingCategory[] = categoriesSnap && !categoriesSnap.empty
          ? mergeWithDefaultCoatingCategories(
              categoriesSnap.docs.map((d) => {
                const data = d.data();
                return {
                  id: d.id,
                  title: String(data.title ?? ''),
                  legacyKey: (data.legacyKey as LegacyCoatingKey | null | undefined) ?? null,
                  sortOrder: Number(data.sortOrder ?? 0),
                  isActive: Boolean(data.isActive),
                  allowManualPricing:
                    typeof data.allowManualPricing === 'boolean'
                      ? data.allowManualPricing
                      : undefined,
                  createdBy: String(data.createdBy ?? ''),
                  createdAt: data.createdAt,
                  updatedAt: data.updatedAt,
                };
              }),
            )
          : mergeWithDefaultCoatingCategories(categoriesRef.current);
        serverSyncedCategoriesRef.current = true;
        setCoatingCategories(nextCategories);

        const nextVariations: CoatingVariation[] = variationsSnap
          ? sortCoatingVariations(
              variationsSnap.docs.map((d) => {
                const data = d.data();
                return {
                  id: d.id,
                  categoryId: String(data.categoryId ?? ''),
                  title: String(data.title ?? ''),
                  price: Number(data.price ?? 0),
                  sortOrder:
                    typeof data.sortOrder === 'number' && Number.isFinite(data.sortOrder)
                      ? data.sortOrder
                      : undefined,
                  appliesToAllBrands: Boolean(data.appliesToAllBrands),
                  brandIds: Array.isArray(data.brandIds) ? data.brandIds.map(String) : [],
                  brandPriceOverrides:
                    data.brandPriceOverrides && typeof data.brandPriceOverrides === 'object'
                      ? (data.brandPriceOverrides as Record<string, number>)
                      : undefined,
                  isActive: Boolean(data.isActive),
                  createdBy: String(data.createdBy ?? ''),
                  createdAt: data.createdAt,
                  updatedAt: data.updatedAt,
                };
              }),
            )
          : variationsRef.current;
        serverSyncedVariationsRef.current = true;
        setCoatingVariations(nextVariations);

        const now = Date.now();
        saveOfflineSnapshot({
          uid: user.uid,
          email: user.email || '',
          displayName: user.displayName || 'Optician',
          photoURL: user.photoURL || '',
          isActualAdmin: nextIsAdmin,
          approvalStatus: nextApproval,
          brands: sortedBrands,
          benefits: cachedBenefits,
          coatingCategories: nextCategories,
          coatingVariations: nextVariations,
          lastSyncedAt: now,
          authVerifiedAt: now,
        });
        setLastSyncedAt(now);
        setSyncStatus('synced');
        return 'synced';
      } catch (err) {
        const kind = isQuotaOrNetworkError(err);
        if (kind === 'network' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
          setSyncStatus('offline');
          return 'offline';
        }
        setSyncStatus(kind === 'quota' ? 'quota-limited' : 'error');
        throw new Error(formatFirebaseSyncError(err));
      } finally {
        refreshInFlightRef.current = null;
      }
    })();

    refreshInFlightRef.current = run;
    return run;
  };

  const signInWithGoogle = async () => {
    if (signingIn) return;
    setAuthError(null);
    setSigningIn(true);
    try {
      if (Capacitor.isNativePlatform()) {
        let result;
        try {
          result = await FirebaseAuthentication.signInWithGoogle({ useCredentialManager: true });
        } catch (nativeErr) {
          const msg = (nativeErr instanceof Error ? nativeErr.message : String(nativeErr)).toLowerCase();
          const isCancelled =
            msg.includes('cancel') ||
            msg.includes('12501') ||
            msg.includes('16');
          if (isCancelled) {
            throw nativeErr;
          }
          // Fallback to legacy GoogleSignInClient on older/non-Credential-Manager Android tablets
          result = await FirebaseAuthentication.signInWithGoogle({ useCredentialManager: false });
        }

        const idToken = result.credential?.idToken;
        if (!idToken) {
          throw new Error('Google Sign-In did not return an ID token.');
        }
        const credential = GoogleAuthProvider.credential(idToken);
        await signInWithCredential(auth, credential);
      } else {
        // Ensure web persistence is settled before initiating Google Sign-In (prevents laptop multi-device race/storage failures)
        try {
          await setPersistence(auth, browserLocalPersistence);
        } catch {
          try {
            await setPersistence(auth, indexedDBLocalPersistence);
          } catch {
            await setPersistence(auth, inMemoryPersistence).catch(() => undefined);
          }
        }
        if (isIOSStandalonePWA()) {
          await signInWithRedirect(auth, googleProvider);
        } else {
          try {
            await signInWithPopup(auth, googleProvider);
          } catch (popupErr) {
            const code = (popupErr as { code?: string } | null)?.code ?? '';
            if (
              code === 'auth/popup-blocked' ||
              code === 'auth/operation-not-supported-in-this-environment'
            ) {
              await signInWithRedirect(auth, googleProvider);
              return;
            }
            throw popupErr;
          }
        }
      }
    } catch (error) {
      setAuthError(formatAuthError(error));
    } finally {
      setSigningIn(false);
    }
  };

  const logout = async () => {
    setAuthError(null);
    setPreviewAsUser(false);
    if (Capacitor.isNativePlatform()) {
      try {
        await FirebaseAuthentication.signOut();
      } catch (error) {
        console.warn('Native Google sign-out warning:', error);
      }
    }
    await signOut(auth);
  };

  const updateThemePreference = async (newTheme: string) => {
    if (!user) return;
    try {
      await setDoc(
        doc(db, 'users', user.uid),
        {
          theme: newTheme,
          ...(showLastActive ? { updatedAt: serverTimestamp() } : {}),
        },
        { merge: true },
      );
    } catch (error) {
      console.error('Failed to sync theme preference:', error);
    }
  };

  const updateShowLastActive = async (enabled: boolean) => {
    setShowLastActive(enabled);
    if (!user) return;
    try {
      const userRef = doc(db, 'users', user.uid);
      let nextUpdatedAt: unknown = serverTimestamp();
      if (!enabled) {
        try {
          const snap = await getDoc(userRef);
          const created = snap.exists() ? snap.data()?.createdAt : undefined;
          if (created) nextUpdatedAt = created;
        } catch {
          // Keep serverTimestamp fallback if createdAt read fails
        }
      }
      await setDoc(
        userRef,
        {
          showLastActive: enabled,
          updatedAt: nextUpdatedAt,
        },
        { merge: true },
      );
    } catch (error) {
      console.error('Failed to sync showLastActive preference:', error);
    }
  };

  const effectiveRole: UserRole = isActualAdmin && !previewAsUser ? 'admin' : 'user';

  const activeBrands = useMemo(
    () => brands.filter((b) => b.isActive),
    [brands],
  );

  const activeCoatingCategories = useMemo(
    () => sortCoatingCategories(coatingCategories).filter((c) => c.isActive),
    [coatingCategories],
  );

  const activeCoatingVariations = useMemo(
    () => coatingVariations.filter((v) => v.isActive),
    [coatingVariations],
  );

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (auth.currentUser) {
        setSyncStatus('syncing');
        void retryProfileSync()
          .then(() => refreshData())
          .catch(() => {});
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (retryTimerRef.current) {
        window.clearTimeout(retryTimerRef.current);
      }
    };
  }, [user, isActualAdmin, approvalStatus]);

  useEffect(() => {
    if (syncStatus !== 'quota-limited' || !isOnline || !user) return;
    let attempt = 0;
    const scheduleRetry = () => {
      if (attempt >= 4) return;
      const delayMs = Math.min(30000, 2000 * Math.pow(2, attempt));
      attempt++;
      retryTimerRef.current = window.setTimeout(() => {
        void refreshData().catch(() => scheduleRetry());
      }, delayMs);
    };
    scheduleRetry();
    return () => {
      if (retryTimerRef.current) {
        window.clearTimeout(retryTimerRef.current);
      }
    };
  }, [syncStatus, isOnline, user]);

  const mutateCoatingCategoriesLocal = React.useCallback(
    (updater: (prev: CoatingCategory[]) => CoatingCategory[]) => {
      setCoatingCategories((prev) => mergeWithDefaultCoatingCategories(updater(prev)));
    },
    [],
  );

  const mutateCoatingVariationsLocal = React.useCallback(
    (updater: (prev: CoatingVariation[]) => CoatingVariation[]) => {
      setCoatingVariations((prev) => sortCoatingVariations(updater(prev)));
    },
    [],
  );

  const brandMediaByBrandId = useMemo(() => {
    const map = new Map<string, { images: BrandMediaItem[]; videos: BrandMediaItem[] }>();
    const activeBrandIds = new Set(brands.filter((b) => b.isActive).map((b) => b.id));
    const isLocalTestHost =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    for (const item of brandMedia) {
      if (!item.brandId || !item.isActive) continue;
      if (!isActualAdmin && !activeBrandIds.has(item.brandId)) continue;
      // Never expose device-local test references to production staff devices
      if (item.storageProvider !== 'backblaze-b2' && !isLocalTestHost) continue;
      let bucket = map.get(item.brandId);
      if (!bucket) {
        bucket = { images: [], videos: [] };
        map.set(item.brandId, bucket);
      }
      if (item.type === 'image') bucket.images.push(item);
      else bucket.videos.push(item);
    }
    return map;
  }, [brandMedia, brands, isActualAdmin]);

  const value: AuthContextValue = {
    user,
    authReady,
    isActualAdmin,
    approvalStatus,
    effectiveRole,
    previewAsUser,
    setPreviewAsUser,
    brands,
    activeBrands,
    brandMedia,
    brandMediaByBrandId,
    benefits,
    coatingCategories,
    activeCoatingCategories,
    coatingVariations,
    activeCoatingVariations,
    dataLoading,
    signingIn,
    authError,
    syncNotice,
    isOnline,
    syncStatus,
    lastSyncedAt,
    signInWithGoogle,
    clearAuthError,
    retryProfileSync,
    refreshData,
    logout,
    updateThemePreference,
    showLastActive,
    updateShowLastActive,
    mutateCoatingCategoriesLocal,
    mutateCoatingVariationsLocal,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
