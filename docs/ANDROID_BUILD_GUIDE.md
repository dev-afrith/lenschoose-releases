# LensChoose Android APK Guide

This guide details how to build and install the standalone **LensChoose** Android Application (APK) on tablets and smartphones.

---

## 1. Project Specifications
- **App Name**: LensChoose
- **Package ID**: `com.lenschoose.app`
- **Capacitor Version**: 7.x
- **Target OS**: Android 8.0+ (API level 26 to 34+)
- **Platforms**: Android Tablets (landscape & portrait) and Smartphones
- **Firebase Project ID**: `lenschoose`
- **Database**: `(default)`

---

## 2. Integrated Native Features
- **Hardware Back Button**: Handled automatically via `@capacitor/app`. Returns from comparison view to calculation sheet, from sub-sections to the calculator, or exits at the root.
- **Theme-Adaptive Status Bar**: Updates native status bar background and icons dynamically based on the active LensChoose theme (Light Clinical, Dark Blue, Midnight Slate, Ocean Teal) via `@capacitor/status-bar`.
- **Orientation Support**: Full support for tablet landscape and smartphone portrait without view resets.
- **Persistent Sessions**: Firebase authentication persists locally on Android devices without logout.

---

## 3. How to Build the APK

### Option A: Using Android Studio (Recommended)
1. Clone or download this project to your machine.
2. Open **Android Studio**.
3. Select **Open an Existing Project** and choose the `/android` folder inside this project.
4. Wait for Gradle sync to complete.
5. In the menu, go to **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
6. Once complete, Android Studio displays a notification with a **locate** link to the compiled `app-debug.apk` file (located in `android/app/build/outputs/apk/debug/app-debug.apk`).
7. Transfer the APK to your Android tablet or smartphone and install it.

### Option B: Using Gradle via Command Line
Run the following from your terminal (requires JDK 17+ and Android SDK installed):
```bash
# In the project root, build and sync web assets into Android
npm run cap:sync

# Navigate to android directory and compile APK
cd android
./gradlew assembleDebug
```
The output APK is located at:
`android/app/build/outputs/apk/debug/app-debug.apk`

---

## 4. Firebase Android Registration (One-time Setup)
In the [Firebase Console](https://console.firebase.google.com/project/lenschoose/settings/general):
1. Under **Your apps**, click **Add app** and select the **Android** icon.
2. Enter the Package Name: `com.lenschoose.app`
3. Enter App nickname: `LensChoose Android`
4. Add your signing certificate **SHA-1** and **SHA-256** fingerprints (obtained from your debug/release keystore):
   ```bash
   ./gradlew signingReport
   ```
5. Download `google-services.json` and replace `android/app/google-services.json` if you generate a custom certificate.
