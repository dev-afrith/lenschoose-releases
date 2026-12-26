import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearAllBrandMediaCache,
  deriveMediaTitleFromFilename,
  formatMediaBytes,
  invalidateBrandMediaCache,
  toFriendlyMediaError,
} from '../src/lib/brandMediaStorage';
import { sortBrandMedia, type BrandMediaItem } from '../src/types/lenschoose';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('toFriendlyMediaError strips raw JSON and HTTP status codes', () => {
  assert.equal(
    toFriendlyMediaError(new Error('{"error":"B2 file upload failed (400)."}'), 'Upload failed. Please try again.'),
    'Upload failed. Please try again.',
  );
  assert.equal(
    toFriendlyMediaError(new Error('HTTP 500 internal error'), 'Upload failed. Please try again.'),
    'Upload failed. Please try again.',
  );
  assert.equal(
    toFriendlyMediaError(new Error('Failed to fetch'), 'Upload failed. Please try again.'),
    'No internet connection.',
  );
  assert.equal(
    toFriendlyMediaError(new Error('Not enough storage space.'), 'Upload failed. Please try again.'),
    'Not enough storage space.',
  );
  assert.equal(
    toFriendlyMediaError(new Error('Video exceeds the 50 MB limit.'), 'Upload failed. Please try again.'),
    'Video exceeds the 50 MB limit.',
  );
});

test('sortBrandMedia preserves admin-defined sortOrder and breaks ties deterministically', () => {
  const mk = (id: string, sortOrder: number): BrandMediaItem => ({
    id,
    brandId: 'b1',
    type: 'image',
    title: id,
    mimeType: 'image/webp',
    sizeBytes: 1000,
    storageProvider: 'backblaze-b2',
    storagePath: `brand-media/b1/images/${id}.webp`,
    sortOrder,
    isActive: true,
    createdBy: 'u1',
  });
  const sorted = sortBrandMedia([mk('m3', 3), mk('m1', 1), mk('m2', 2)]);
  assert.deepEqual(
    sorted.map((x) => x.id),
    ['m1', 'm2', 'm3'],
  );
});

test('cache clear and invalidation helpers execute safely without throwing', () => {
  invalidateBrandMediaCache('nonexistent');
  clearAllBrandMediaCache();
  assert.equal(formatMediaBytes(1536), '1.5 KB');
  assert.equal(deriveMediaTitleFromFilename('demo_video-1.mp4', 'Video'), 'demo video 1');
});

test('BrandManagement deletes B2 object BEFORE deleting Firestore brandMedia doc', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/BrandManagement.tsx'),
    'utf8',
  );
  const b2Idx = src.indexOf('await deleteBrandMediaBlob(existing);');
  const fsIdx = src.indexOf("await deleteDoc(doc(db, 'brandMedia', removeId));");
  assert.ok(b2Idx > 0, 'deleteBrandMediaBlob call must exist');
  assert.ok(fsIdx > 0, 'deleteDoc call must exist');
  assert.ok(b2Idx < fsIdx, 'B2 object must be deleted before Firestore doc so Worker can read storagePath');
});

test('BrandManagement uses createPortal at z-[120] for Saving Brand Media modal', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/BrandManagement.tsx'),
    'utf8',
  );
  assert.ok(src.includes('createPortal('), 'Saving Brand Media modal must use createPortal');
  assert.ok(src.includes('z-[120]'), 'Saving Brand Media modal must sit above ConfirmationDialog');
});

test('VideoTranscoderPlugin uses chunked streaming instead of single full-file base64Data', () => {
  const javaSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/java/com/lenschoose/app/VideoTranscoderPlugin.java'),
    'utf8',
  );
  assert.ok(javaSrc.includes('beginInput'), 'must support chunked beginInput');
  assert.ok(javaSrc.includes('appendInputChunk'), 'must support chunked appendInputChunk');
  assert.ok(javaSrc.includes('uploadOutput'), 'must support native streaming uploadOutput');
  assert.ok(javaSrc.includes('setFixedLengthStreamingMode'), 'must stream with fixed content length');

  const tsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/lib/videoTranscoder.ts'),
    'utf8',
  );
  assert.ok(tsSrc.includes('512 * 1024'), 'must slice input into bounded 512 KiB chunks');
  assert.ok(!tsSrc.includes('readAsDataURL'), 'must not load full video as data URL');
});

test('Admin Passcode feature is completely removed while Authorize Admin is preserved', () => {
  const adminSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AdminSettings.tsx'),
    'utf8',
  );
  const settingsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/SettingsPage.tsx'),
    'utf8',
  );
  assert.ok(!/passcode/i.test(adminSrc), 'AdminSettings must not contain passcode references');
  assert.ok(!/passcode/i.test(settingsSrc), 'SettingsPage must not contain passcode references');
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'src/lib/passcodeCrypto.ts')),
    false,
    'src/lib/passcodeCrypto.ts must not exist in src/',
  );

  // Authorize Admin preserved intact
  assert.ok(adminSrc.includes('Authorize Admin'), 'Authorize Admin UI must be preserved');
  assert.ok(adminSrc.includes('handleGrantAdmin'), 'handleGrantAdmin handler must be preserved');
  assert.ok(settingsSrc.includes("title=\"Authorize Admin\""), 'Authorize Admin row in SettingsPage must be preserved');
});

test('Deletion failure recovery & idempotent retry in BrandManagement and Worker', () => {
  const bmSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/BrandManagement.tsx'),
    'utf8',
  );
  const storageSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/lib/brandMediaStorage.ts'),
    'utf8',
  );
  const workerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'cloudflare-worker-media/src/index.ts'),
    'utf8',
  );

  // deleteBrandMediaBlob throws on non-404 errors so deleteDoc is NOT called on B2 failure/offline
  assert.ok(storageSrc.includes('if (!res.ok && res.status !== 404)'), '404 is treated idempotently; other errors throw');
  assert.ok(bmSrc.includes('anyFailed = true;'), 'failed deletion marks item failed and keeps it in removedIds for retry');
  assert.ok(workerSrc.includes('deletedVersions'), 'Worker DELETE returns deletedVersions (0 when already deleted = idempotent)');
});

test('Edit Brand preserves actual scroll container position after media save', () => {
  const bmSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/BrandManagement.tsx'),
    'utf8',
  );
  assert.ok(bmSrc.includes("formRef.current?.closest('.overflow-y-auto')"), 'must capture real scroll container');
  assert.ok(bmSrc.includes('scrollContainer.scrollTop = savedScrollTop'), 'must restore scrollTop after save');
});

test('What\'s New v1.1.12 tutorial cards enforce role-based filtering and clean clinical wording', () => {
  const tutSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/TutorialOverlay.tsx'),
    'utf8',
  );
  assert.ok(tutSrc.includes("export const TUTORIAL_VERSION = 'v1.1.7';"), 'Getting Started version preserved');
  assert.ok(tutSrc.includes("export const WHATS_NEW_VERSION = 'v1.1.12';"), 'Whats New version bumped to v1.1.12');
  const wnSection = tutSrc.slice(tutSrc.indexOf('const WHATS_NEW_CARDS'), tutSrc.indexOf('interface TutorialOverlayProps'));
  const cardMatches = wnSection.match(/id:\s*'wn112-/g) ?? [];
  const adminMatches = wnSection.match(/adminOnly:\s*true/g) ?? [];
  assert.equal(cardMatches.length, 7, 'Must have 7 v1.1.12 cards total');
  assert.equal(adminMatches.length, 2, 'Must have 2 admin-only cards (5 common for staff)');
  for (const forbidden of ['Firebase', 'Backblaze', 'Cloudflare', 'codec', 'Media3', 'API']) {
    assert.ok(!wnSection.toLowerCase().includes(forbidden.toLowerCase()), `Must not mention ${forbidden}`);
  }
});

console.log(`\nALL ${passed} BRAND MEDIA REGRESSION TESTS PASSED.`);
