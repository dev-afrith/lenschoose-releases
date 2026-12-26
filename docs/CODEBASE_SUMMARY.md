# LensChoose — Application Summary

## Overview
LensChoose is an advanced optical lens and multi-brand calculation suite designed for opticians and eyewear retailers. It provides simultaneous spreadsheet-style multi-brand cost comparisons, prescription calculations, lens design options, and coating features.

## Key Features
1. **Excel-Style Multi-Brand Comparison Workspace**: Calculate and compare lens pricing across multiple brands side-by-side with real-time totals and customization.
2. **Comprehensive Lens Options**:
   - **Index & Design**: Standard, Aspheric Thin, Progressive Optics, High-Index options.
   - **Coatings & Treatments**: Anti-Reflective (AR), Blue-Cut, Photochromic UV protection.
3. **Admin & Brand Management**:
   - Manage brand inventories, base costs, and markup rules.
   - Admin settings with role-based access control (Admin vs. Standard User preview mode).
4. **Real-Time Data & Authentication**:
   - Firebase Authentication and Firestore database integration for persistent session storage and multi-user access.
5. **Customization & PWA**:
   - Multiple themes (Dark Blue, Midnight Slate, Ocean Teal, Light mode).
   - Progressive Web App (PWA) installability for offline usage.

## Technical Architecture
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide icons, Motion animations.
- **Backend / Storage**: Firebase Firestore & Auth.
- **Build & Quality**: Fully type-checked with TypeScript (`tsc`) and built via Vite with zero lint or build errors.
