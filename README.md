# LensChoose

**Precision Optical Lens & Multi-Brand Calculation Suite — Built for Krishna Eye Care**

> [!NOTE]
> This repository hosts the sanitized LensChoose source code alongside official Android APK releases. Production credentials, Firebase configuration files, signing keystores, service account keys, and clinic records are intentionally excluded.

---

## Overview & Purpose

**LensChoose** is a tablet-first Android and web application built for opticians and clinic administrators at **Krishna Eye Care**. It streamlines optical lens and spectacle pricing with single-brand calculations, Excel-style multi-brand comparisons, brand-specific image and video demonstrations, offline-first caching, role-based staff management, and verified self-updating APK delivery.

- **Latest Version**: `v1.1.12` (`versionCode 15`)
- **Latest Android APK**: [Download LensChoose-v1.1.12.apk](https://github.com/dev-afrith/lenschoose-releases/releases/latest/download/LensChoose-v1.1.12.apk)
- **Update Metadata**: [`version.json`](https://github.com/dev-afrith/lenschoose-releases/releases/latest/download/version.json)
- **Minimum Android Requirement**: Android 8.0 (API 26) or higher

---

## What's New in v1.1.12

- **Brand Media in Calculation Sheet**: View brand-specific images and videos directly from the new **Media** row (between Base Cost and Frame Cost).
- **Admin Brand Media Management**: Upload, rename, replace, reorder, and permanently delete brand images and videos with visible upload progress and on-device video conversion.
- **Enhanced Media Viewer**: Fullscreen image zoom, pan, and swipe navigation plus video playback with sound, seeking, and playback controls.
- **Pinch-to-Zoom Fix**: Resolved the black-screen issue during two-finger pinch-to-zoom on Coating and Design pages.
- **Tablet & UI Polish**: Improved portrait and landscape tablet layouts, faster repeated image viewing, updated What's New tutorial cards, and simplified admin access (Admin Passcode removed while preserving Authorize Admin).

---

## Key Features

### Calculation & Demonstration Suite
- **Single-Brand & Multi-Brand Comparison**: Compare up to 10 lens brands side-by-side with frame cost, dynamic coating variations, discounts, and live Final Specs Amounts.
- **Brand Media**: Present brand-specific images and demonstration videos directly to patients during consultations without losing calculation inputs or scroll position.
- **Coating & Design Galleries**: High-clarity fullscreen reference cards with smooth pinch-to-zoom and panning.

### Tablet-First Design & Accessibility
- Optimized for 7–13 inch Android tablets in both portrait and landscape, mobile phones, and desktop browsers.
- **4 Curated Themes**: *Light Clinical*, *Ocean Teal*, *Midnight Slate*, and *Deep Navy*.
- **Application Zoom**: Adjustable `80%`–`150%` interface scaling.

### Administrator & Staff Functionality
- **Role-Based Access**: Google Sign-In with explicit administrator approval (`Pending`, `Approved`, `Rejected`, `Revoked`) and **Authorize Admin** management.
- **Brand, Coating & Priority Management**: Add, edit, enable/disable, reorder, and manage brand media and coating variations.
- **Notifications & Automatic Occasion Greetings**: Targeted clinic announcements with read receipts, native Android push notifications, and deployed bilingual (English + Tamil) festival/occasion scheduling at 8:00 AM IST (fixed-date occasions and Good Friday run automatically; variable regional and moon-sighting lunar dates require annual confirmation).
- **In-App Updater**: Checks GitHub Releases metadata and verifies APK SHA-256 checksums before prompting to install.

---

## Screenshots

| Home & Calculation | Multi-Brand Sheet |
| :---: | :---: |
| ![Home](screenshots/card-1-home.png) | ![Calculation Sheet](screenshots/card-3-calc.png) |

| Notifications | Settings & Themes |
| :---: | :---: |
| ![Notifications](screenshots/card-4-notifications.png) | ![Settings](screenshots/card-5-settings.png) |

| Pinch-to-Zoom | Admin Management |
| :---: | :---: |
| ![Zoom](screenshots/card-6-zoom.png) | ![Admin](screenshots/card-8-admin.png) |

---

## Android Installation & Upgrade Instructions

### Fresh Installation
1. Download `LensChoose-v1.1.12.apk` from the [Latest Release](https://github.com/dev-afrith/lenschoose-releases/releases/latest).
2. Open the downloaded `.apk` file on your Android 8.0+ tablet or phone and allow installation from this source if prompted.
3. Sign in with your Google account and wait for administrator approval if registering a new staff device.

### Upgrading from an Earlier Version
- **Do not uninstall** your existing LensChoose app.
- Download and install `LensChoose-v1.1.12.apk` directly over the installed version (`com.lenschoose.app`) to preserve your login session, preferences, and local data.

---

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4
- **Native Android**: Capacitor 7, AndroidX Media3 Transformer
- **Backend & Auth**: Firebase Authentication, Cloud Firestore
- **Push Notifications**: Firebase Cloud Messaging (FCM HTTP v1)
- **Serverless Edge**: Cloudflare Workers
- **Private Media Storage**: Backblaze B2 (authenticated Worker-proxied streaming)

---

## Security & Privacy

- Brand media is stored in a private Backblaze B2 bucket and streamed exclusively through an authenticated Cloudflare Worker with short-lived signed URLs and live Firestore role verification.
- Pending, rejected, revoked, and unauthenticated users cannot access clinic pricing, staff lists, or brand media.
- All Firestore collections are protected by strict server-side Security Rules.

---

## Documentation

- [Android Build Guide](docs/ANDROID_BUILD_GUIDE.md)
- [Codebase Summary](docs/CODEBASE_SUMMARY.md)
- [Security Specification](docs/security_spec.md)
