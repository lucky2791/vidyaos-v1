# VidyaOS parent app (Flutter)

The parent app for Android. It uses the same API as the web app (`/api/...`).

**Has:** password and OTP sign-in, choosing a school, several children, home, attendance, fees with invoice and receipt PDFs, homework, timetable, leave, results and report cards, messages with the class teacher, pickup pass, school bus, library, ask a teacher, counsellor, practice cards, e-books, house and clubs, career quiz, surveys, scholarship, school store, circulars, notifications, feedback, change password.

Screens the school's plan leaves out are hidden.

## Build and test

Needs the Flutter SDK, JDK 17 and the Android SDK.

```powershell
cd mobile-parent
flutter pub get
flutter analyze
flutter test
flutter build apk --release   # build/app/outputs/flutter-apk/app-release.apk
```

## Server address

The app uses the development server by default ([lib/config.dart](lib/config.dart)): API `https://dev.api.vidyantaos.com`, web app `https://dev.vidyantaos.com`. Build for another server with:

```powershell
flutter build apk --release --dart-define=API_URL=https://api.example.com --dart-define=WEB_URL=https://example.com
```

A release build needs `https`; a debug build also accepts `http`.

`flutter analyze` reports that `package:flutter/material.dart` is deprecated in favour of `material_ui`. It is a notice, not an error.

## Tests

`test/screens_test.dart` opens every screen with answers saved from a demo server (`test/fixtures/api.json`). After an API change, refresh them with the API running locally on demo data:

```powershell
node tool/capture_fixtures.mjs http://127.0.0.1:4000
```

## Not done

- **Play Store:** the release build is signed with the test key. Publishing needs your own signing key, an app icon, store listing and privacy policy. The app ID is `com.ethersoftex.vidyaos` and cannot change after the first upload.
- **Online fee payment** opens the school website; it is not inside the app.
- **Push notifications** are not set up (needs Firebase). Notifications are listed inside the app.
- **iOS:** no iOS project; building one needs a Mac.
- Staff, teacher and driver accounts use the web app.
