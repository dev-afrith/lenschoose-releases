# LensChoose

**Precision Optical Lens & Multi-Brand Calculation Suite for Krishna Eye Care**

> [!NOTE]
> This repository contains **selected, sanitized source code** from LensChoose alongside official Android APK releases. Production credentials, Firebase configuration files, signing keystores, migration backups, and clinic records are intentionally excluded. Because this is a curated source selection rather than the complete production workspace, it is not intended to be independently buildable out of the box without supplying your own Firebase, Capacitor, and build configuration.

---

## Overview & Purpose

**LensChoose** is a tablet-first Android and web application built for opticians and clinic administrators at **Krishna Eye Care**. It streamlines optical lens and spectacle pricing with single-brand calculations, Excel-style multi-brand comparisons, offline-first caching, role-based staff management, in-app notifications, and verified self-updating APK delivery.

- **Current Version**: `v1.1.8` (`Build 10`)
- **Latest Android APK**: [Download LensChoose-v1.1.8.apk](https://github.com/dev-afrith/lenschoose-releases/releases/latest/download/LensChoose-v1.1.8.apk)
- **Update Metadata**: [`version.json`](https://github.com/dev-afrith/lenschoose-releases/releases/latest/download/version.json)

---

## Key Features

### Calculation Suite
- **Single-Brand & Excel-Style Multi-Brand Sheet**: Compare up to multiple lens brands side by side with frame cost, coatings (`ARC`, `Blue Cut`, `Blue Cut Premium`, `Photochromic`, `UV`, `Photochromic Premium`, `Others`), discounts, and automatic net/gross totals.
- **Exact Pricing Integrity**: Deterministic rounding and discount validation warnings when discounts exceed net amounts.

### Tablet-First Responsive Design & Accessibility
- Optimized for 7–13 inch tablets in portrait and landscape, mobile phones, and desktop screens.
- **4 Curated Themes**: *Light Clinical*, *Ocean Teal*, *Midnight Slate*, and *Deep Navy*.
- **Application Zoom & Pinch-to-Zoom**: Adjustable `80%`–`150%` interface scaling plus two-finger pinch-to-zoom.
- **Global Action Confirmation System**: Centralized `ConfirmationDialog` and `useConfirm()` provider guarding destructive, modification, submission, sign-out, and Android hardware back-button exit actions.

### Administrator & Staff Functionality
- **Staff & Administrator Management**: Google Sign-In with explicit administrator approval (`Pending`, `Approved`, `Rejected`, `Revoked`) and UID-based separation of Administrators and Staff Members.
- **Brand & Priority Management**: Add, edit, enable/disable, delete, and reorder lens brands and coating prices.
- **Benefits Gallery**: Visual lens & coating comparison cards with fullscreen image viewing.
- **Notifications & Read Receipts**: Send targeted or clinic-wide announcements with real-time read-receipt tracking and optional FCM push notifications.
- **Help Us Improve & Admin Feedback**: Private staff feedback/complaint submissions with offline draft queueing and admin resolution workflow (`Pending`, `In Progress`, `Solved`, `Denied`).
- **Interactive App Tutorial**: Step-by-step visual onboarding overlay with replay support from Settings.

---

## Technology Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Motion
- **Native Android**: Capacitor 7 (`@capacitor/core`, `@capacitor/app`, `@capacitor/status-bar`, `@capacitor/push-notifications`, `@capacitor-firebase/authentication`)
- **Backend & Offline**: Firebase Authentication, Cloud Firestore with `persistentLocalCache` + multi-tab manager, local 7-day encrypted/structured offline cache
- **In-App Updater**: Custom native Android APK downloader with SHA-256 checksum & signing certificate verification via GitHub Releases

---

## Application Architecture

```text
src/
├── App.tsx                         # Root shell, providers, routing, exit/sign-out confirmations
├── main.tsx                        # Entry point & native WebView stale-SW cleanup
├── index.css                       # 4-theme CSS variables & responsive typography
├── types/
│   └── lenschoose.ts               # Core domain, brand, calculation & notification types
├── context/
│   ├── AuthContext.tsx             # Auth state, role verification & offline fallback
│   ├── ConfirmationContext.tsx     # Global async/sync confirmation provider (useConfirm)
│   ├── NotificationContext.tsx     # In-app notification inbox & preferences
│   ├── ThemeContext.tsx            # 4-theme switcher & persistence
│   └── ZoomContext.tsx             # 80%–150% application zoom state
├── hooks/
│   ├── useAppUpdate.ts             # GitHub Releases update check & download lifecycle
│   └── useCapacitorNative.ts       # Android hardware back-button & status bar integration
├── lib/
│   ├── firebase.ts                 # Sanitized Firebase initialization placeholder
│   ├── offlineCache.ts             # Offline brand/benefit/auth caching & 7-day expiry
│   ├── staffClassification.ts      # UID-based admin/staff classification
│   ├── passcodeCrypto.ts           # PBKDF2-SHA256 passcode hashing helper
│   └── appUpdater.ts               # Updater plugin bridge & release metadata endpoint
└── components/
    ├── CalculatorWorkspace.tsx     # Single & multi-brand calculation orchestrator
    ├── ExcelMultiBrandSheet.tsx    # Multi-column comparison sheet
    ├── SingleBrandForm.tsx         # Single-brand entry form
    ├── ResultsViews.tsx            # Formatted calculation & comparison results
    ├── ConfirmationDialog.tsx      # Reusable global confirmation modal
    ├── Navbar.tsx                  # Responsive navigation bar & drawer
    ├── BrandManagement.tsx         # Admin brand & pricing CRUD
    ├── LensPriorityManager.tsx     # Brand display order management
    ├── BenefitsGallery.tsx         # Visual coating/design benefits gallery
    ├── AdminSettings.tsx           # Staff approvals, admin passcode & admin authorization
    ├── SettingsPage.tsx            # Unified Staff & Admin settings
    ├── ManageNotificationsPage.tsx # Admin notification composer & receipt tracker
    ├── NotificationsPage.tsx       # Staff notification inbox
    ├── HelpImprovePage.tsx         # Staff feedback submission with offline outbox
    ├── AdminFeedbackPage.tsx       # Admin feedback triage & response panel
    ├── TutorialOverlay.tsx         # Guided onboarding walkthrough
    ├── UpdateDialog.tsx            # In-app APK update dialog
    └── PinchZoomWrapper.tsx        # Multi-touch pinch-to-zoom container
```

---

## Screenshots

| Home & Calculation Sheet | Multi-Brand Comparison |
| :---: | :---: |
| ![Home & Navigation](screenshots/card-1-home.png) | ![Calculation Sheet](screenshots/card-3-calc.png) |

| Notifications & Receipts | Settings & Themes |
| :---: | :---: |
| ![Notifications](screenshots/card-4-notifications.png) | ![Settings & Theme](screenshots/card-5-settings.png) |

| Pinch-to-Zoom | Brand Administration |
| :---: | :---: |
| ![Pinch-to-Zoom](screenshots/card-6-zoom.png) | ![Brand Management](screenshots/card-8-admin.png) |

---

## Offline Functionality

- **Firestore Local Persistence**: Uses `persistentLocalCache` with `persistentMultipleTabManager` for seamless offline reads.
- **7-Day Local Cache**: Approved staff profiles, brands, pricing, and benefit images are cached locally with a 7-day authorization window and clear offline/quota status banners.
- **Offline Feedback Outbox**: Staff feedback submitted offline is queued locally and automatically synced once connectivity returns.
- **Native WebView Reliability**: Android builds exclude Workbox PWA precaching and automatically unregister any legacy service worker registrations on startup.

---

## Security & Privacy Overview

- **Zero Secrets in Repository**: No Firebase service account keys, `.env` files, `google-services.json`, keystores, passcodes, or real staff emails/records are committed.
- **Strict Role-Based Access**: Staff access requires explicit administrator approval; administrators are verified via authoritative Firestore `/admins/{uid}` records.
- **Verified APK Updates**: In-app updates fetch `version.json` from GitHub Releases and verify both **SHA-256 checksum** and **signing certificate** before prompting installation.

---

## Release History

| Version | Build | Highlights |
| :--- | :---: | :--- |
| **v1.1.8** | 10 | Global Action Confirmation System, Android back-button exit confirmation, fixed tutorial screenshots, UID-based Admin/Staff separation, tablet navbar breakpoint fix |
| **v1.1.7** | 9 | Tablet-first responsive redesign, unified Settings, Help Us Improve feedback system, Lens Priority Manager, Excel sheet enhancements |
| **v1.1.6** | 8 | Spark project migration (`lenschoose`), full offline cache & 7-day authorization window, FCM push notifications |
| **v1.1.5** | 7 | Release-hardened APK build, native WebView service worker cleanup, in-app APK updater |
| **v1.1.0 – v1.1.4** | 2–6 | Core multi-brand calculator, Firebase sync, 4-theme system, benefits gallery |

---

*Built for Krishna Eye Care · LensChoose v1.1.8 (Build 10)*
