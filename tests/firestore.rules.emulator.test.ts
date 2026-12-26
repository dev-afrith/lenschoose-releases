import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { recoverStaffRegistration, type RegistrationRecoveryStore } from '../cloudflare-worker/src/registration-recovery';

const PROJECT_ID = 'pristine-charger-3drm3';
const BOOTSTRAP_EMAIL = 'ishwaryasaravanakumar1@gmail.com';

async function run() {
  const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: '127.0.0.1',
      port: Number(process.env.FIRESTORE_EMULATOR_PORT || 8080),
    },
  });

  let passed = 0;
  async function check(name: string, fn: () => Promise<void>) {
    await fn();
    passed += 1;
    console.log(`PASS [${passed}]: ${name}`);
  }

  try {
    await testEnv.clearFirestore();

    // Seed baseline data using security-rules-disabled admin context
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'admins', 'boot_admin_1'), {
        uid: 'boot_admin_1',
        email: 'ishwaryasaravanakumar1@gmail.com',
        grantedBy: 'boot_admin_1',
        createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'admins', 'sec_admin_1'), {
        uid: 'sec_admin_1',
        email: 'secadmin@clinic.com',
        grantedBy: 'boot_admin_1',
        createdAt: serverTimestamp(),
      });
      // Legacy staff without approvalStatus field
      await setDoc(doc(db, 'users', 'legacy_staff_1'), {
        uid: 'legacy_staff_1',
        email: 'legacy@clinic.com',
        displayName: 'Legacy Staff',
        role: 'user',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      // Newly approved staff
      await setDoc(doc(db, 'users', 'approved_staff_1'), {
        uid: 'approved_staff_1',
        email: 'approved@clinic.com',
        displayName: 'Approved Staff',
        role: 'user',
        approvalStatus: 'approved',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      // Pending staff
      await setDoc(doc(db, 'users', 'pending_user_1'), {
        uid: 'pending_user_1',
        email: 'pending@clinic.com',
        displayName: 'Pending User',
        role: 'user',
        approvalStatus: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      // Revoked staff
      await setDoc(doc(db, 'users', 'revoked_user_1'), {
        uid: 'revoked_user_1',
        email: 'revoked@clinic.com',
        displayName: 'Revoked User',
        role: 'user',
        approvalStatus: 'revoked',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      // Active and inactive brands
      await setDoc(doc(db, 'brands', 'brand_active'), {
        name: 'Essilor Crizal',
        baseCost: 500,
        description: 'Active lens',
        isActive: true,
        createdBy: 'boot_admin_1',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'brands', 'brand_inactive'), {
        name: 'Draft Brand',
        baseCost: 900,
        description: 'Hidden draft',
        isActive: false,
        createdBy: 'boot_admin_1',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      // Active and inactive benefitImages
      await setDoc(doc(db, 'benefitImages', 'benefit_active'), {
        category: 'coating',
        title: 'ARC Shield',
        subtitle: 'Anti-glare',
        imageUrl: '/img.jpg',
        sortOrder: 1,
        isActive: true,
        createdBy: 'boot_admin_1',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      // Admin settings
      await setDoc(doc(db, 'adminSettings', 'security'), {
        passcodeHash: '0123456789abcdef0123456789abcdef',
        updatedBy: 'boot_admin_1',
        updatedAt: serverTimestamp(),
      });
    });

    const unauthDb = testEnv.unauthenticatedContext().firestore();
    const bootAdminDb = testEnv
      .authenticatedContext('boot_admin_1', { email: BOOTSTRAP_EMAIL, email_verified: true })
      .firestore();
    const secAdminDb = testEnv
      .authenticatedContext('sec_admin_1', { email: 'secadmin@clinic.com', email_verified: true })
      .firestore();
    const legacyStaffDb = testEnv
      .authenticatedContext('legacy_staff_1', { email: 'legacy@clinic.com', email_verified: true })
      .firestore();
    const approvedStaffDb = testEnv
      .authenticatedContext('approved_staff_1', { email: 'approved@clinic.com', email_verified: true })
      .firestore();
    const pendingUserDb = testEnv
      .authenticatedContext('pending_user_1', { email: 'pending@clinic.com', email_verified: true })
      .firestore();
    const newUserDb = testEnv
      .authenticatedContext('new_user_1', { email: 'newuser@clinic.com', email_verified: true })
      .firestore();
    const revokedUserDb = testEnv
      .authenticatedContext('revoked_user_1', { email: 'revoked@clinic.com', email_verified: true })
      .firestore();

    // 1. Unauthenticated checks
    await check('Unauthenticated user cannot read brands, users, or adminSettings', async () => {
      await assertFails(getDoc(doc(unauthDb, 'brands', 'brand_active')));
      await assertFails(getDoc(doc(unauthDb, 'users', 'legacy_staff_1')));
      await assertFails(getDoc(doc(unauthDb, 'adminSettings', 'security')));
    });

    // 2. Bootstrapped Admin & Secondary Admin checks
    await check('Bootstrapped and Secondary Admins can read all brands, users, and adminSettings', async () => {
      await assertSucceeds(getDocs(query(collection(bootAdminDb, 'brands'))));
      await assertSucceeds(getDocs(query(collection(secAdminDb, 'brands'))));
      await assertSucceeds(getDocs(query(collection(secAdminDb, 'users'))));
      await assertSucceeds(getDoc(doc(secAdminDb, 'adminSettings', 'security')));
    });

    await check('Secondary Admin can approve pending user and revoke approved user', async () => {
      await assertSucceeds(
        updateDoc(doc(secAdminDb, 'users', 'pending_user_1'), {
          approvalStatus: 'approved',
          updatedAt: serverTimestamp(),
        }),
      );
      await assertSucceeds(
        updateDoc(doc(secAdminDb, 'users', 'pending_user_1'), {
          approvalStatus: 'pending',
          updatedAt: serverTimestamp(),
        }),
      );
    });

    // 3. Legacy staff (no approvalStatus) & Approved staff
    await check('Legacy staff retains access to active brands/benefits and theme preference update', async () => {
      await assertSucceeds(getDocs(query(collection(legacyStaffDb, 'brands'), where('isActive', '==', true))));
      await assertSucceeds(getDocs(query(collection(legacyStaffDb, 'benefitImages'), where('isActive', '==', true))));
      await assertSucceeds(
        setDoc(
          doc(legacyStaffDb, 'users', 'legacy_staff_1'),
          { theme: 'ocean-teal', updatedAt: serverTimestamp() },
          { merge: true },
        ),
      );
    });

    await check('Approved staff can read active brands but cannot read inactive brands, adminSettings, or list users', async () => {
      await assertSucceeds(getDocs(query(collection(approvedStaffDb, 'brands'), where('isActive', '==', true))));
      await assertFails(getDocs(query(collection(approvedStaffDb, 'brands'))));
      await assertFails(getDoc(doc(approvedStaffDb, 'brands', 'brand_inactive')));
      await assertFails(getDoc(doc(approvedStaffDb, 'adminSettings', 'security')));
      await assertFails(getDocs(query(collection(approvedStaffDb, 'users'))));
      await assertFails(getDoc(doc(approvedStaffDb, 'users', 'legacy_staff_1')));
    });

    // 4. New Google user onboarding & privilege escalation checks
    await check('New Google user can create own pending profile with verified email', async () => {
      await assertSucceeds(
        setDoc(doc(newUserDb, 'users', 'new_user_1'), {
          uid: 'new_user_1',
          email: 'newuser@clinic.com',
          displayName: 'New Optician',
          photoURL: '',
          role: 'user',
          approvalStatus: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    });

    await check('New user cannot spoof email, self-approve, or self-grant admin', async () => {
      await assertFails(
        setDoc(doc(newUserDb, 'users', 'new_user_spoof'), {
          uid: 'new_user_spoof',
          email: BOOTSTRAP_EMAIL,
          displayName: 'Spoof',
          role: 'user',
          approvalStatus: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        updateDoc(doc(pendingUserDb, 'users', 'pending_user_1'), {
          approvalStatus: 'approved',
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        updateDoc(doc(pendingUserDb, 'users', 'pending_user_1'), {
          role: 'admin',
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        setDoc(doc(pendingUserDb, 'admins', 'pending_user_1'), {
          uid: 'pending_user_1',
          email: 'pending@clinic.com',
          grantedBy: 'pending_user_1',
          createdAt: serverTimestamp(),
        }),
      );
    });

    // 5. Pending & Revoked users blocked from clinic data
    await check('Pending and Revoked users cannot read brands, benefitImages, or adminSettings', async () => {
      await assertFails(getDocs(query(collection(pendingUserDb, 'brands'), where('isActive', '==', true))));
      await assertFails(getDocs(query(collection(pendingUserDb, 'benefitImages'), where('isActive', '==', true))));
      await assertFails(getDoc(doc(revokedUserDb, 'brands', 'brand_active')));
      await assertFails(getDocs(query(collection(revokedUserDb, 'brands'), where('isActive', '==', true))));
      await assertFails(getDoc(doc(revokedUserDb, 'adminSettings', 'security')));
    });

    // 6. Negative cost & shadow field injection blocked even for admin
    await check('Negative brand cost and shadow fields are rejected', async () => {
      await assertFails(
        setDoc(doc(bootAdminDb, 'brands', 'bad_brand'), {
          name: 'Bad',
          baseCost: -100,
          description: '',
          isActive: true,
          createdBy: 'boot_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        setDoc(doc(bootAdminDb, 'brands', 'shadow_brand'), {
          name: 'Shadow',
          baseCost: 500,
          description: '',
          isActive: true,
          createdBy: 'boot_admin_1',
          isSuperUser: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      await assertSucceeds(
        setDoc(doc(secAdminDb, 'brands', 'good_brand'), {
          name: 'Good Brand',
          baseCost: 750,
          description: 'Valid',
          isActive: true,
          createdBy: 'sec_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      await assertSucceeds(deleteDoc(doc(secAdminDb, 'brands', 'good_brand')));
    });

    // 7. Lens priority ordering
    await check('Admin can update brand priorityOrder; Staff and negative priorityOrder are rejected', async () => {
      await assertSucceeds(
        updateDoc(doc(bootAdminDb, 'brands', 'brand_active'), {
          priorityOrder: 1,
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        updateDoc(doc(approvedStaffDb, 'brands', 'brand_active'), {
          priorityOrder: 2,
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        updateDoc(doc(bootAdminDb, 'brands', 'brand_active'), {
          priorityOrder: -1,
          updatedAt: serverTimestamp(),
        }),
      );
    });

    // 8. Notification creation, inbox access, and read receipts
    await check('Admin can send notifications; approved staff can read own and mark own receipt read', async () => {
      const batch = writeBatch(bootAdminDb);
      batch.set(doc(bootAdminDb, 'notifications', 'notif_1'), {
        title: 'Price Update',
        message: 'Zeiss base cost updated.',
        senderUid: 'boot_admin_1',
        senderName: 'Admin',
        senderEmail: BOOTSTRAP_EMAIL,
        targetType: 'selected',
        recipientUids: ['approved_staff_1'],
        recipientCount: 1,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(bootAdminDb, 'notifications', 'notif_1', 'recipients', 'approved_staff_1'), {
        uid: 'approved_staff_1',
        displayName: 'Approved Staff',
        email: 'approved@clinic.com',
        photoURL: '',
        read: false,
        readAt: null,
        createdAt: serverTimestamp(),
      });
      await assertSucceeds(batch.commit());

      // Staff cannot create notifications
      await assertFails(
        setDoc(doc(approvedStaffDb, 'notifications', 'notif_2'), {
          title: 'Fake',
          message: 'Unauthorized',
          senderUid: 'approved_staff_1',
          senderName: 'Staff',
          senderEmail: 'approved@clinic.com',
          targetType: 'all',
          recipientUids: ['approved_staff_1'],
          recipientCount: 1,
          createdAt: serverTimestamp(),
        }),
      );

      // Targeted approved staff can read notification and mark own receipt read
      await assertSucceeds(getDocs(query(collection(approvedStaffDb, 'notifications'), where('recipientUids', 'array-contains', 'approved_staff_1'))));
      await assertSucceeds(
        updateDoc(doc(approvedStaffDb, 'notifications', 'notif_1', 'recipients', 'approved_staff_1'), {
          read: true,
          readAt: serverTimestamp(),
        }),
      );

      // Pending, revoked, and non-targeted users cannot read or modify another user's receipt
      await assertFails(getDoc(doc(pendingUserDb, 'notifications', 'notif_1')));
      await assertFails(getDoc(doc(revokedUserDb, 'notifications', 'notif_1')));
      await assertFails(
        updateDoc(doc(legacyStaffDb, 'notifications', 'notif_1', 'recipients', 'approved_staff_1'), {
          read: false,
          readAt: serverTimestamp(),
        }),
      );
    });

    // 9. FCM token storage scoping
    await check('Approved staff can manage own FCM tokens; others cannot', async () => {
      await assertSucceeds(
        setDoc(doc(approvedStaffDb, 'users', 'approved_staff_1', 'fcmTokens', 'dev_1'), {
          token: 'sample-fcm-token',
          platform: 'android',
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        setDoc(doc(legacyStaffDb, 'users', 'approved_staff_1', 'fcmTokens', 'dev_2'), {
          token: 'spoof-token',
          platform: 'android',
          updatedAt: serverTimestamp(),
        }),
      );
      await assertSucceeds(deleteDoc(doc(approvedStaffDb, 'users', 'approved_staff_1', 'fcmTokens', 'dev_1')));
    });

    // 10. Feedback & Complaints isolation and admin-only status updates
    await check('Approved staff can submit own Pending feedback; cannot read others or self-update status', async () => {
      await assertSucceeds(
        setDoc(doc(approvedStaffDb, 'feedbackSubmissions', 'fb_1'), {
          referenceNumber: 'LC-FB-12345',
          uid: 'approved_staff_1',
          userName: 'Approved Staff',
          userEmail: 'approved@clinic.com',
          category: 'App Issue',
          subject: 'Test feedback',
          description: 'Detailed feedback description',
          status: 'Pending',
          adminResponse: '',
          history: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          resolvedAt: null,
        }),
      );
      await assertSucceeds(getDoc(doc(approvedStaffDb, 'feedbackSubmissions', 'fb_1')));
      await assertFails(getDoc(doc(legacyStaffDb, 'feedbackSubmissions', 'fb_1')));
      await assertFails(
        updateDoc(doc(approvedStaffDb, 'feedbackSubmissions', 'fb_1'), {
          status: 'Solved',
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        updateDoc(doc(secAdminDb, 'feedbackSubmissions', 'fb_1'), {
          status: 'Denied',
          denialReason: '',
          adminResponse: 'No',
          updatedByUid: 'sec_admin_1',
          updatedByName: 'Sec Admin',
          history: [],
          updatedAt: serverTimestamp(),
        }),
      );
      await assertSucceeds(
        updateDoc(doc(secAdminDb, 'feedbackSubmissions', 'fb_1'), {
          status: 'Solved',
          adminResponse: 'Fixed in latest update',
          denialReason: '',
          updatedByUid: 'sec_admin_1',
          updatedByName: 'Sec Admin',
          history: [],
          updatedAt: serverTimestamp(),
          resolvedAt: serverTimestamp(),
        }),
      );
    });

    // 14. Coating categories: admin manages, approved staff reads active only, staff/pending cannot write
    await check('Coating categories RBAC and validation', async () => {
      await assertSucceeds(
        setDoc(doc(secAdminDb, 'coatingCategories', 'cat_arc'), {
          title: 'ARC',
          legacyKey: 'arc',
          sortOrder: 1,
          isActive: true,
          createdBy: 'sec_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      await assertSucceeds(
        setDoc(doc(secAdminDb, 'coatingCategories', 'cat_hidden'), {
          title: 'Hidden Coating',
          legacyKey: null,
          sortOrder: 2,
          isActive: false,
          createdBy: 'sec_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      await assertSucceeds(getDoc(doc(approvedStaffDb, 'coatingCategories', 'cat_arc')));
      await assertFails(getDoc(doc(approvedStaffDb, 'coatingCategories', 'cat_hidden')));
      await assertFails(getDoc(doc(pendingUserDb, 'coatingCategories', 'cat_arc')));
      await assertFails(
        setDoc(doc(approvedStaffDb, 'coatingCategories', 'cat_hack'), {
          title: 'Hack',
          legacyKey: null,
          sortOrder: 3,
          isActive: true,
          createdBy: 'approved_staff_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    });

    // 15. Coating variations: admin manages, approved staff reads active only, negative prices rejected
    await check('Coating variations RBAC and price validation', async () => {
      await assertSucceeds(
        setDoc(doc(secAdminDb, 'coatingVariations', 'var_arc_1'), {
          categoryId: 'cat_arc',
          title: 'Premium ARC',
          price: 600,
          appliesToAllBrands: true,
          brandIds: [],
          brandPriceOverrides: {},
          isActive: true,
          createdBy: 'sec_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      await assertSucceeds(
        setDoc(doc(secAdminDb, 'coatingVariations', 'var_arc_inactive'), {
          categoryId: 'cat_arc',
          title: 'Old ARC',
          price: 200,
          appliesToAllBrands: true,
          brandIds: [],
          isActive: false,
          createdBy: 'sec_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        setDoc(doc(secAdminDb, 'coatingVariations', 'var_neg'), {
          categoryId: 'cat_arc',
          title: 'Bad Price',
          price: -50,
          appliesToAllBrands: true,
          brandIds: [],
          isActive: true,
          createdBy: 'sec_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      await assertSucceeds(getDoc(doc(approvedStaffDb, 'coatingVariations', 'var_arc_1')));
      await assertFails(getDoc(doc(approvedStaffDb, 'coatingVariations', 'var_arc_inactive')));
      await assertFails(getDoc(doc(pendingUserDb, 'coatingVariations', 'var_arc_1')));
      await assertFails(
        setDoc(doc(approvedStaffDb, 'coatingVariations', 'var_staff'), {
          categoryId: 'cat_arc',
          title: 'Staff Price',
          price: 1,
          appliesToAllBrands: true,
          brandIds: [],
          isActive: true,
          createdBy: 'approved_staff_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    });

    // 16. adminSettings hash restriction & v1.1.8/v1.1.9 feedback notification rules
    await check('Passcode hash protection & feedback notification compatibility', async () => {
      await assertSucceeds(getDoc(doc(secAdminDb, 'adminSettings', 'security')));
      await assertFails(getDoc(doc(approvedStaffDb, 'adminSettings', 'security')));
      await assertFails(getDoc(doc(pendingUserDb, 'adminSettings', 'security')));

      // v1.1.9 feedback notification with type/feedbackId
      await assertSucceeds(
        setDoc(doc(approvedStaffDb, 'notifications', 'fb_notif_v119'), {
          title: 'New Staff Feedback',
          message: 'Tablet image issue',
          senderUid: 'approved_staff_1',
          senderName: 'Approved Staff',
          senderEmail: 'approved@clinic.com',
          targetType: 'selected',
          recipientUids: ['sec_admin_1'],
          recipientCount: 1,
          type: 'feedback',
          feedbackId: 'fb_1',
          createdAt: serverTimestamp(),
        }),
      );
      // v1.1.8 legacy feedback notification without type/feedbackId
      await assertSucceeds(
        setDoc(doc(approvedStaffDb, 'notifications', 'fb_notif_v118'), {
          title: 'New Staff Feedback',
          message: 'A new feedback submission has been received.',
          senderUid: 'approved_staff_1',
          senderName: 'Approved Staff',
          senderEmail: 'approved@clinic.com',
          targetType: 'selected',
          recipientUids: ['sec_admin_1'],
          recipientCount: 1,
          createdAt: serverTimestamp(),
        }),
      );
      // Arbitrary non-feedback notification by staff must fail
      await assertFails(
        setDoc(doc(approvedStaffDb, 'notifications', 'staff_spam'), {
          title: 'Fake Admin Alert',
          message: 'Unauthorized broadcast',
          senderUid: 'approved_staff_1',
          senderName: 'Approved Staff',
          senderEmail: 'approved@clinic.com',
          targetType: 'all',
          recipientUids: ['legacy_staff_1'],
          recipientCount: 1,
          createdAt: serverTimestamp(),
        }),
      );
    });

    // 17. Default coating category deletion protection vs custom category lifecycle
    await check('Default coating categories cannot be deleted; custom categories can be added and deleted', async () => {
      await assertFails(deleteDoc(doc(secAdminDb, 'coatingCategories', 'cat_arc')));
      await assertSucceeds(
        setDoc(doc(secAdminDb, 'coatingCategories', 'cat_custom_temp'), {
          title: 'Temp Custom',
          legacyKey: null,
          sortOrder: 99,
          isActive: true,
          createdBy: 'sec_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      await assertSucceeds(deleteDoc(doc(secAdminDb, 'coatingCategories', 'cat_custom_temp')));
    });

    // 18. v1.1.10 allowManualPricing and variation sortOrder validation
    await check('v1.1.10 allowManualPricing and variation sortOrder validation', async () => {
      await assertSucceeds(
        setDoc(doc(secAdminDb, 'coatingCategories', 'cat_custom_manual'), {
          title: 'Manual Test',
          legacyKey: null,
          sortOrder: 50,
          isActive: true,
          allowManualPricing: false,
          createdBy: 'sec_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        updateDoc(doc(secAdminDb, 'coatingCategories', 'cat_custom_manual'), {
          allowManualPricing: 'yes',
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        updateDoc(doc(approvedStaffDb, 'coatingCategories', 'cat_custom_manual'), {
          allowManualPricing: true,
          updatedAt: serverTimestamp(),
        }),
      );
      await assertSucceeds(
        setDoc(doc(secAdminDb, 'coatingVariations', 'var_sorted_1'), {
          categoryId: 'cat_custom_manual',
          title: 'Zero Price Var',
          price: 0,
          sortOrder: 1,
          appliesToAllBrands: true,
          brandIds: [],
          brandPriceOverrides: {},
          isActive: true,
          createdBy: 'sec_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        updateDoc(doc(secAdminDb, 'coatingVariations', 'var_sorted_1'), {
          sortOrder: -5,
          updatedAt: serverTimestamp(),
        }),
      );
      await assertSucceeds(deleteDoc(doc(secAdminDb, 'coatingVariations', 'var_sorted_1')));
      await assertSucceeds(deleteDoc(doc(secAdminDb, 'coatingCategories', 'cat_custom_manual')));
    });

    // 19. Recovered pending staff profile appears for Admin, approves cleanly, and unlocks staff reads
    await check('Recovered pending profile appears in Admin list and unlocks staff reads on approval', async () => {
      const recoveredDb = testEnv
        .authenticatedContext('recovered_staff_1', {
          email: 'birundha03052001@gmail.com',
          email_verified: true,
        })
        .firestore();

      await assertSucceeds(
        setDoc(doc(recoveredDb, 'users', 'recovered_staff_1'), {
          uid: 'recovered_staff_1',
          email: 'Birundha03052001@gmail.com',
          displayName: 'Birundha P',
          photoURL: '',
          role: 'user',
          approvalStatus: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );

      // Pending user cannot read brands yet
      await assertFails(getDocs(query(collection(recoveredDb, 'brands'), where('isActive', '==', true))));

      // Admin sees recovered pending user in users list and approves using exact installed-APK updateDoc
      const allUsersSnap = await getDocs(collection(bootAdminDb, 'users'));
      assert.ok(allUsersSnap.docs.some((d) => d.id === 'recovered_staff_1' && d.data().approvalStatus === 'pending'));

      await assertSucceeds(
        updateDoc(doc(bootAdminDb, 'users', 'recovered_staff_1'), {
          approvalStatus: 'approved',
          updatedAt: serverTimestamp(),
        }),
      );

      // Approved user immediately gains read access without re-auth
      await assertSucceeds(getDocs(query(collection(recoveredDb, 'brands'), where('isActive', '==', true))));
    });

    // 20. Scheduled Worker reconciliation against real Emulator documents.
    await check('Automatic recovery is idempotent, race-safe, pending-only, and honors removals', async () => {
      const rollout = Date.now() - 60_000;
      const now = Date.now();
      const makeStore = (): RegistrationRecoveryStore => {
        const exists = async (collectionName: string, uid: string) => {
          let found = false;
          await testEnv.withSecurityRulesDisabled(async (ctx) => {
            found = (await getDoc(doc(ctx.firestore(), collectionName, uid))).exists();
          });
          return found;
        };
        return {
        hasProfile: (uid) => exists('users', uid),
        hasTombstone: (uid) => exists('staffRegistrationTombstones', uid),
        hasLedger: (uid) => exists('registrationRecoveryLedger', uid),
        rememberExistingProfile: async (uid, at) => testEnv.withSecurityRulesDisabled(async (ctx) => {
          const db = ctx.firestore();
          const ref = doc(db, 'registrationRecoveryLedger', uid);
          await runTransaction(db, async (tx) => {
            if (!(await tx.get(ref)).exists()) tx.set(ref, { uid, disposition: 'profile-existed', recordedAt: new Date(at) });
          });
        }),
        createPendingProfileIfAbsent: async (candidate, at) => testEnv.withSecurityRulesDisabled(async (ctx) => {
          const db = ctx.firestore();
          const userRef = doc(db, 'users', candidate.uid);
          const tombstoneRef = doc(db, 'staffRegistrationTombstones', candidate.uid);
          const ledgerRef = doc(db, 'registrationRecoveryLedger', candidate.uid);
          await runTransaction(db, async (tx) => {
            const [userSnap, tombstoneSnap, ledgerSnap] = await Promise.all([
              tx.get(userRef), tx.get(tombstoneRef), tx.get(ledgerRef),
            ]);
            if (userSnap.exists() || tombstoneSnap.exists() || ledgerSnap.exists()) throw new Error('Conditional create conflict');
            const timestamp = new Date(at);
            tx.set(userRef, {
              uid: candidate.uid,
              email: candidate.email,
              displayName: candidate.displayName || 'Optician',
              photoURL: candidate.photoURL || '',
              role: 'user',
              approvalStatus: 'pending',
              createdAt: timestamp,
              updatedAt: timestamp,
            });
            tx.set(ledgerRef, { uid: candidate.uid, disposition: 'recovered-pending', recordedAt: timestamp });
          });
        }),
        };
      };
      const candidate = (uid: string, email = `${uid}@clinic.com`) => ({
        uid, email, emailVerified: true, displayName: 'Recovered Staff', photoURL: '',
        createdAtMs: now, providerIds: ['google.com'],
      });
      const recover = (uid: string) => recoverStaffRegistration(candidate(uid), rollout, now, makeStore());

      const concurrentResults = await Promise.all([
        recover('auto_recovered_staff'),
        recover('auto_recovered_staff'),
      ]);
      assert.ok(concurrentResults.includes('recovered'));
      assert.ok(concurrentResults.every((result) =>
        result === 'recovered' || result === 'already-processed' || result === 'profile-existed'));
      let recoveredApproval: unknown;
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        recoveredApproval = (await getDoc(doc(ctx.firestore(), 'users', 'auto_recovered_staff'))).data()?.approvalStatus;
      });
      assert.equal(recoveredApproval, 'pending');
      assert.equal((await recover('auto_recovered_staff')), 'already-processed');

      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'users', 'already_approved_staff'), {
          uid: 'already_approved_staff', email: 'approved2@clinic.com', displayName: 'Approved',
          role: 'user', approvalStatus: 'approved', createdAt: new Date(now), updatedAt: new Date(now),
        });
        await setDoc(doc(db, 'users', 'already_rejected_staff'), {
          uid: 'already_rejected_staff', email: 'rejected2@clinic.com', displayName: 'Rejected',
          role: 'user', approvalStatus: 'rejected', createdAt: new Date(now), updatedAt: new Date(now),
        });
        await setDoc(doc(db, 'users', 'already_revoked_staff'), {
          uid: 'already_revoked_staff', email: 'revoked2@clinic.com', displayName: 'Revoked',
          role: 'user', approvalStatus: 'revoked', createdAt: new Date(now), updatedAt: new Date(now),
        });
        await setDoc(doc(db, 'users', 'tombstoned_staff'), {
          uid: 'tombstoned_staff', email: 'removed@clinic.com', displayName: 'Removed',
          role: 'user', approvalStatus: 'pending', createdAt: new Date(now), updatedAt: new Date(now),
        });
        await setDoc(doc(db, 'users', 'legacy_apk_delete_staff'), {
          uid: 'legacy_apk_delete_staff', email: 'old-apk@clinic.com', displayName: 'Old APK',
          role: 'user', approvalStatus: 'approved', createdAt: new Date(now), updatedAt: new Date(now),
        });
      });
      assert.equal(await recover('already_approved_staff'), 'profile-existed');
      assert.equal(await recover('already_rejected_staff'), 'profile-existed');
      assert.equal(await recover('already_revoked_staff'), 'profile-existed');
      const tombstoneBatch = writeBatch(bootAdminDb);
      tombstoneBatch.set(doc(bootAdminDb, 'staffRegistrationTombstones', 'tombstoned_staff'), {
        uid: 'tombstoned_staff', email: 'removed@clinic.com', removedBy: 'boot_admin_1', createdAt: serverTimestamp(),
      });
      tombstoneBatch.delete(doc(bootAdminDb, 'users', 'tombstoned_staff'));
      await assertSucceeds(tombstoneBatch.commit());
      assert.equal(await recover('tombstoned_staff'), 'tombstoned');

      // An older APK's delete-only request is rejected, including before any
      // Worker sweep has had a chance to create a registry entry.
      await assertFails(deleteDoc(doc(bootAdminDb, 'users', 'legacy_apk_delete_staff')));
      const removedUidDb = testEnv.authenticatedContext('tombstoned_staff', {
        email: 'removed@clinic.com', email_verified: true,
      }).firestore();
      await assertFails(setDoc(doc(removedUidDb, 'users', 'tombstoned_staff'), {
        uid: 'tombstoned_staff', email: 'revoked@clinic.com', displayName: 'Removed',
        role: 'user', approvalStatus: 'pending', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      }));

      assert.equal(await recoverStaffRegistration({
        ...candidate('pre_rollout_user'), createdAtMs: rollout - 1,
      }, rollout, now, makeStore()), 'ineligible');
      assert.equal(await recoverStaffRegistration({
        ...candidate('unrelated_provider_user'), providerIds: ['password'],
      }, rollout, now, makeStore()), 'ineligible');
    });

    await check('Admin can disable showLastActive with createdAt timestamp and re-enable it', async () => {
      const bootAdminDb = testEnv.authenticatedContext('boot_admin_1', {
        email: 'primary@clinic.com',
        email_verified: true,
      }).firestore();
      await assertSucceeds(
        setDoc(doc(bootAdminDb, 'users', 'boot_admin_1'), {
          uid: 'boot_admin_1',
          email: 'primary@clinic.com',
          displayName: 'Primary Admin',
          role: 'admin',
          approvalStatus: 'approved',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      const adminSnap = await getDoc(doc(bootAdminDb, 'users', 'boot_admin_1'));
      const createdAt = adminSnap.data()!.createdAt;

      // Disable showLastActive (resets updatedAt to createdAt as v1.1.11 does)
      await assertSucceeds(
        setDoc(doc(bootAdminDb, 'users', 'boot_admin_1'), {
          showLastActive: false,
          updatedAt: createdAt,
        }, { merge: true }),
      );
      // Theme update while showLastActive == false preserves updatedAt == createdAt
      await assertSucceeds(
        setDoc(doc(bootAdminDb, 'users', 'boot_admin_1'), {
          theme: 'midnight-slate',
        }, { merge: true }),
      );
      // Re-enable showLastActive with serverTimestamp()
      await assertSucceeds(
        setDoc(doc(bootAdminDb, 'users', 'boot_admin_1'), {
          showLastActive: true,
          updatedAt: serverTimestamp(),
        }, { merge: true }),
      );
      // Non-admin staff cannot bypass updatedAt == request.time using showLastActive
      const approvedStaffDb = testEnv.authenticatedContext('approved_staff_1', {
        email: 'approved@clinic.com',
        email_verified: true,
      }).firestore();
      await assertFails(
        setDoc(doc(approvedStaffDb, 'users', 'approved_staff_1'), {
          showLastActive: false,
          updatedAt: createdAt,
        }, { merge: true }),
      );
    });

    await check('brandMedia: admin can create, update, and delete valid backblaze-b2 image/video metadata', async () => {
      const bootAdminDb = testEnv.authenticatedContext('boot_admin_1', {
        email: BOOTSTRAP_EMAIL,
        email_verified: true,
      }).firestore();

      // Create valid image metadata (strict backblaze-b2, no external downloadUrl bypass)
      await assertSucceeds(
        setDoc(doc(bootAdminDb, 'brandMedia', 'media_img_1'), {
          brandId: 'brand_active',
          type: 'image',
          title: 'Essilor ARC Coating Diagram',
          mimeType: 'image/webp',
          sizeBytes: 245760,
          width: 1200,
          height: 800,
          storageProvider: 'backblaze-b2',
          storagePath: 'brand-media/brand_active/images/media_img_1.webp',
          sortOrder: 1,
          isActive: true,
          createdBy: 'boot_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );

      // Create valid MP4 video metadata
      await assertSucceeds(
        setDoc(doc(bootAdminDb, 'brandMedia', 'media_vid_1'), {
          brandId: 'brand_active',
          type: 'video',
          title: 'Essilor Demo Video',
          mimeType: 'video/mp4',
          sizeBytes: 5242880,
          width: 1280,
          height: 720,
          durationSeconds: 32.5,
          storageProvider: 'backblaze-b2',
          storagePath: 'brand-media/brand_active/videos/media_vid_1.mp4',
          sortOrder: 2,
          isActive: true,
          createdBy: 'boot_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );

      // Update title on same brandId succeeds
      await assertSucceeds(
        updateDoc(doc(bootAdminDb, 'brandMedia', 'media_img_1'), {
          title: 'Essilor ARC Coating v2',
          updatedAt: serverTimestamp(),
        }),
      );

      // Cannot reassign brandId on update
      await assertFails(
        updateDoc(doc(bootAdminDb, 'brandMedia', 'media_img_1'), {
          brandId: 'brand_inactive',
          updatedAt: serverTimestamp(),
        }),
      );

      // Inactive media visible only to admin
      await assertSucceeds(
        setDoc(doc(bootAdminDb, 'brandMedia', 'media_hidden_1'), {
          brandId: 'brand_active',
          type: 'image',
          title: 'Hidden Draft Image',
          mimeType: 'image/png',
          sizeBytes: 12000,
          storageProvider: 'backblaze-b2',
          storagePath: 'brand-media/brand_active/images/media_hidden_1.png',
          sortOrder: 3,
          isActive: false,
          createdBy: 'boot_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    });

    await check('brandMedia: approved staff can read active media only and cannot write; pending/revoked/unauth denied', async () => {
      const approvedStaffDb = testEnv.authenticatedContext('approved_staff_1', {
        email: 'approved@clinic.com',
        email_verified: true,
      }).firestore();
      const pendingDb = testEnv.authenticatedContext('pending_user_1', {
        email: 'pending@clinic.com',
        email_verified: true,
      }).firestore();
      const revokedDb = testEnv.authenticatedContext('revoked_user_1', {
        email: 'revoked@clinic.com',
        email_verified: true,
      }).firestore();
      const unauthDb = testEnv.unauthenticatedContext().firestore();

      // Approved staff can read active media on active parent brand & run brand-scoped active list query
      await assertSucceeds(getDoc(doc(approvedStaffDb, 'brandMedia', 'media_img_1')));
      await assertSucceeds(
        getDocs(
          query(
            collection(approvedStaffDb, 'brandMedia'),
            where('brandId', '==', 'brand_active'),
            where('isActive', '==', true),
          ),
        ),
      );
      // Un-scoped list query (without brandId constraint) is denied server-side
      await assertFails(
        getDocs(query(collection(approvedStaffDb, 'brandMedia'), where('isActive', '==', true))),
      );

      // Approved staff CANNOT read inactive media or write/delete
      await assertFails(getDoc(doc(approvedStaffDb, 'brandMedia', 'media_hidden_1')));
      await assertFails(
        setDoc(doc(approvedStaffDb, 'brandMedia', 'media_staff_hack'), {
          brandId: 'brand_active',
          type: 'image',
          title: 'Unauthorized',
          mimeType: 'image/webp',
          sizeBytes: 1000,
          storageProvider: 'backblaze-b2',
          storagePath: 'brand-media/brand_active/images/hack.webp',
          sortOrder: 1,
          isActive: true,
          createdBy: 'approved_staff_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        updateDoc(doc(approvedStaffDb, 'brandMedia', 'media_img_1'), {
          title: 'Tampered',
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(deleteDoc(doc(approvedStaffDb, 'brandMedia', 'media_img_1')));

      // Pending, revoked, and unauthenticated users are denied
      await assertFails(getDoc(doc(pendingDb, 'brandMedia', 'media_img_1')));
      await assertFails(getDoc(doc(revokedDb, 'brandMedia', 'media_img_1')));
      await assertFails(getDoc(doc(unauthDb, 'brandMedia', 'media_img_1')));
    });

    await check('brandMedia: rejects non-B2 providers, non-MP4 videos, invalid paths, external URLs, oversized files', async () => {
      const bootAdminDb = testEnv.authenticatedContext('boot_admin_1', {
        email: BOOTSTRAP_EMAIL,
        email_verified: true,
      }).firestore();

      // Reject non-backblaze-b2 providers
      for (const badProvider of ['local-test', 'external-url', 'cloudflare-r2', 'firebase-storage']) {
        await assertFails(
          setDoc(doc(bootAdminDb, 'brandMedia', `media_bad_${badProvider}`), {
            brandId: 'brand_active',
            type: 'image',
            title: 'Bad Provider',
            mimeType: 'image/webp',
            sizeBytes: 500,
            storageProvider: badProvider,
            storagePath: 'brand-media/brand_active/images/bad.webp',
            sortOrder: 1,
            isActive: true,
            createdBy: 'boot_admin_1',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
      }

      // Reject non-MP4 videos
      await assertFails(
        setDoc(doc(bootAdminDb, 'brandMedia', 'media_webm_vid'), {
          brandId: 'brand_active',
          type: 'video',
          title: 'WebM Rejected',
          mimeType: 'video/webm',
          sizeBytes: 1024,
          storageProvider: 'backblaze-b2',
          storagePath: 'brand-media/brand_active/videos/bad.mp4',
          sortOrder: 1,
          isActive: true,
          createdBy: 'boot_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );

      // Reject arbitrary downloadUrl bypass field
      await assertFails(
        setDoc(doc(bootAdminDb, 'brandMedia', 'media_ext_bypass'), {
          brandId: 'brand_active',
          type: 'video',
          title: 'Bypass',
          mimeType: 'video/mp4',
          sizeBytes: 1024,
          storageProvider: 'backblaze-b2',
          storagePath: 'brand-media/brand_active/videos/bypass.mp4',
          downloadUrl: 'https://evil.example/video.mp4',
          sortOrder: 1,
          isActive: true,
          createdBy: 'boot_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );

      // Reject path traversal / unrelated prefix
      await assertFails(
        setDoc(doc(bootAdminDb, 'brandMedia', 'media_bad_path'), {
          brandId: 'brand_active',
          type: 'image',
          title: 'Traversal',
          mimeType: 'image/webp',
          sizeBytes: 500,
          storageProvider: 'backblaze-b2',
          storagePath: 'other-bucket/brand_active/images/bad.webp',
          sortOrder: 1,
          isActive: true,
          createdBy: 'boot_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );

      // Reject oversized video (> 50 MiB)
      await assertFails(
        setDoc(doc(bootAdminDb, 'brandMedia', 'media_huge_vid'), {
          brandId: 'brand_active',
          type: 'video',
          title: 'Too Big',
          mimeType: 'video/mp4',
          sizeBytes: 60 * 1024 * 1024,
          storageProvider: 'backblaze-b2',
          storagePath: 'brand-media/brand_active/videos/big.mp4',
          sortOrder: 1,
          isActive: true,
          createdBy: 'boot_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );

      // Reject SVG MIME type
      await assertFails(
        setDoc(doc(bootAdminDb, 'brandMedia', 'media_bad_svg'), {
          brandId: 'brand_active',
          type: 'image',
          title: 'Bad SVG',
          mimeType: 'image/svg+xml',
          sizeBytes: 500,
          storageProvider: 'backblaze-b2',
          storagePath: 'brand-media/brand_active/images/bad.png',
          sortOrder: 1,
          isActive: true,
          createdBy: 'boot_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );

      // Admin can delete media cleanly
      await assertSucceeds(deleteDoc(doc(bootAdminDb, 'brandMedia', 'media_hidden_1')));
    });

    await check('brandMedia: inactive or missing parent brand denies staff get while admin keeps access', async () => {
      const bootAdminDb = testEnv.authenticatedContext('boot_admin_1', {
        email: BOOTSTRAP_EMAIL,
        email_verified: true,
      }).firestore();
      const approvedStaffDb = testEnv.authenticatedContext('approved_staff_1', {
        email: 'approved@clinic.com',
        email_verified: true,
      }).firestore();

      // Admin can create media under inactive brand
      await assertSucceeds(
        setDoc(doc(bootAdminDb, 'brandMedia', 'media_on_inactive_brand'), {
          brandId: 'brand_inactive',
          type: 'image',
          title: 'Inactive Brand Image',
          mimeType: 'image/png',
          sizeBytes: 4096,
          storageProvider: 'backblaze-b2',
          storagePath: 'brand-media/brand_inactive/images/media_on_inactive_brand.png',
          sortOrder: 1,
          isActive: true,
          createdBy: 'boot_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );

      // Cannot create media for non-existent parent brand
      await assertFails(
        setDoc(doc(bootAdminDb, 'brandMedia', 'media_on_missing_brand'), {
          brandId: 'brand_does_not_exist',
          type: 'image',
          title: 'Orphan Image',
          mimeType: 'image/png',
          sizeBytes: 4096,
          storageProvider: 'backblaze-b2',
          storagePath: 'brand-media/brand_does_not_exist/images/orphan.png',
          sortOrder: 1,
          isActive: true,
          createdBy: 'boot_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );

      // Admin CAN read media on inactive parent brand
      await assertSucceeds(getDoc(doc(bootAdminDb, 'brandMedia', 'media_on_inactive_brand')));
      // Approved staff CANNOT read media on inactive parent brand (get OR list)
      await assertFails(getDoc(doc(approvedStaffDb, 'brandMedia', 'media_on_inactive_brand')));
      await assertFails(
        getDocs(query(collection(approvedStaffDb, 'brandMedia'), where('isActive', '==', true))),
      );
      // Brand-scoped query for active brand SUCCEEDS for approved staff
      await assertSucceeds(
        getDocs(
          query(
            collection(approvedStaffDb, 'brandMedia'),
            where('brandId', '==', 'brand_active'),
            where('isActive', '==', true),
          ),
        ),
      );

      // Clean up
      await assertSucceeds(deleteDoc(doc(bootAdminDb, 'brandMedia', 'media_on_inactive_brand')));
    });

    await check('brandMedia: storagePath must match exact brandId and media type', async () => {
      const bootAdminDb = testEnv.authenticatedContext('boot_admin_1', {
        email: BOOTSTRAP_EMAIL,
        email_verified: true,
      }).firestore();

      // Cross-brand storagePath rejected
      await assertFails(
        setDoc(doc(bootAdminDb, 'brandMedia', 'media_cross_brand'), {
          brandId: 'brand_active',
          type: 'image',
          title: 'Cross Brand Spoof',
          mimeType: 'image/webp',
          sizeBytes: 1024,
          storageProvider: 'backblaze-b2',
          storagePath: 'brand-media/brand_inactive/images/spoof.webp',
          sortOrder: 1,
          isActive: true,
          createdBy: 'boot_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );

      // Cross-type storagePath rejected
      await assertFails(
        setDoc(doc(bootAdminDb, 'brandMedia', 'media_cross_type'), {
          brandId: 'brand_active',
          type: 'image',
          title: 'Cross Type Spoof',
          mimeType: 'image/webp',
          sizeBytes: 1024,
          storageProvider: 'backblaze-b2',
          storagePath: 'brand-media/brand_active/videos/spoof.mp4',
          sortOrder: 1,
          isActive: true,
          createdBy: 'boot_admin_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    });

    // 27. Media reordering (sortOrder update) under published brandMedia rules
    await check('brandMedia: admin can reorder sortOrder; staff and negative sortOrder rejected', async () => {
      await assertSucceeds(
        updateDoc(doc(bootAdminDb, 'brandMedia', 'media_img_1'), {
          sortOrder: 5,
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        updateDoc(doc(approvedStaffDb, 'brandMedia', 'media_img_1'), {
          sortOrder: 6,
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        updateDoc(doc(bootAdminDb, 'brandMedia', 'media_img_1'), {
          sortOrder: -1,
          updatedAt: serverTimestamp(),
        }),
      );
    });

    assert.equal(passed, 27);
    console.log(`\nALL ${passed} SECURITY RULE TEST SUITES PASSED.`);
  } finally {
    await testEnv.cleanup();
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
