import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, browserLocalPersistence, setPersistence } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  getFirestore,
  initializeFirestore,
  limit,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  serverTimestamp,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { DEFAULT_COATING_CATEGORIES } from '../types/lenschoose';

const app = initializeApp(firebaseConfig);
const databaseId =
  firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
    ? firebaseConfig.firestoreDatabaseId
    : undefined;

function createPersistentDb(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      databaseId,
    );
  } catch {
    return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  }
}

export const db = createPersistentDb();
export const auth = getAuth(app);

setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.error('Failed to set auth persistence:', err);
});

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const INITIAL_BRANDS = [
  { id: 'brand_essilor_crizal', name: 'Essilor Crizal', baseCost: 500, description: 'Classic multi-layer anti-reflective single vision base lens' },
  { id: 'brand_zeiss_clearview', name: 'Zeiss ClearView', baseCost: 600, description: 'Freeform clear optics with broad clear-view zone' },
  { id: 'brand_hoya_bluecontrol', name: 'Hoya Stellify', baseCost: 700, description: 'Balanced Japanese optical clarity and scratch resistance' },
  { id: 'brand_nikon_seemax', name: 'Nikon Lite AS', baseCost: 850, description: 'Precision aspheric index base with thin edge profile' },
  { id: 'brand_kodak_cleanclear', name: 'Kodak Clean & Clear', baseCost: 950, description: 'High-transmittance clear optical base for daily wear' },
  { id: 'brand_rodenstock_perfalit', name: 'Rodenstock Perfalit', baseCost: 1100, description: 'German-engineered spherical and aspheric lens platform' },
  { id: 'brand_shamir_glacier', name: 'Shamir Smart', baseCost: 1250, description: 'Digital prescription optimization for crisp peripheral focus' },
  { id: 'brand_tokai_lutina', name: 'Tokai Lutina', baseCost: 1400, description: 'High-purity resin substrate engineered for ocular protection' },
  { id: 'brand_visionrx_nova', name: 'VisionRx Nova', baseCost: 1600, description: 'Customizable digital surfacing base for wide Rx ranges' },
  { id: 'brand_indo_superfin', name: 'Indo Superfin', baseCost: 1850, description: 'Ultra-thin European high-index optical lens platform' },
];

const INITIAL_BENEFITS = [
  {
    id: 'benefit_coating_arc',
    category: 'coating' as const,
    title: 'ARC & Blucut Multi-Layer Shield',
    subtitle: 'Eliminates glare from oncoming headlights and screens while filtering high-energy blue-violet light.',
    imageUrl: '/src/assets/images/coating_arc_blucut_1796301214117.jpg',
    sortOrder: 1,
  },
  {
    id: 'benefit_coating_photochromic',
    category: 'coating' as const,
    title: 'Photochromic & UV400 Adaptation',
    subtitle: 'Transitions seamlessly from crystal-clear indoor optics to dark outdoor sun protection under UV exposure.',
    imageUrl: '/src/assets/images/coating_photochromic_uv_1796301211962.jpg',
    sortOrder: 2,
  },
  {
    id: 'benefit_design_aspheric',
    category: 'design' as const,
    title: 'Aspheric Ultra-Thin Profile',
    subtitle: 'Flatter lens curvature reduces edge thickness and peripheral magnification for sleek titanium frames.',
    imageUrl: '/src/assets/images/design_aspheric_thin_1796301211976.jpg',
    sortOrder: 1,
  },
  {
    id: 'benefit_design_progressive',
    category: 'design' as const,
    title: 'Freeform Progressive Corridor',
    subtitle: 'Smooth, distortion-minimized transition across distance, intermediate screen work, and near reading.',
    imageUrl: '/src/assets/images/design_progressive_optics_1796301212620.jpg',
    sortOrder: 2,
  },
];

/**
 * Seeds default brands and benefit images once when an Admin signs in and collections are empty.
 */
export async function seedDefaultsIfAdmin(uid: string): Promise<void> {
  try {
    const brandsSnap = await getDocs(query(collection(db, 'brands'), limit(1)));
    const benefitsSnap = await getDocs(query(collection(db, 'benefitImages'), limit(1)));
    const categoriesSnap = await getDocs(query(collection(db, 'coatingCategories'), limit(1)));

    if (brandsSnap.empty || benefitsSnap.empty || categoriesSnap.empty) {
      const batch = writeBatch(db);
      const now = serverTimestamp();

      if (brandsSnap.empty) {
        for (const b of INITIAL_BRANDS) {
          batch.set(doc(db, 'brands', b.id), {
            name: b.name,
            baseCost: b.baseCost,
            description: b.description,
            isActive: true,
            createdBy: uid,
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      if (benefitsSnap.empty) {
        for (const img of INITIAL_BENEFITS) {
          batch.set(doc(db, 'benefitImages', img.id), {
            category: img.category,
            title: img.title,
            subtitle: img.subtitle,
            imageUrl: img.imageUrl,
            sortOrder: img.sortOrder,
            isActive: true,
            createdBy: uid,
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      if (categoriesSnap.empty) {
        for (const cat of DEFAULT_COATING_CATEGORIES) {
          batch.set(doc(db, 'coatingCategories', cat.id), {
            title: cat.title,
            legacyKey: cat.legacyKey ?? null,
            sortOrder: cat.sortOrder,
            isActive: true,
            createdBy: uid,
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'brands/benefitImages');
  }
}
