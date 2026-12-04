# VidyaOS mobile (Flutter)

A small parent app that uses the same API as the web app (`/api/...`). It currently has sign-in, the children list and the Library screen (loans, fines, renew).

**Status:** written but not yet compiled. The machine it was written on had no Flutter SDK, so `flutter analyze` and `flutter run` have not been run. Do that first.

## First run

```powershell
cd mobile
flutter create . --platforms=android,ios   # adds the android/ and ios/ folders, keeps lib/ and pubspec.yaml
flutter pub get
flutter analyze
flutter run
```

On the sign-in screen, type the school's address (for example `http://10.0.2.2:4173` for a local server seen from the Android emulator).

## Not done yet

- Second sign-in step (code) and OTP sign-in; use the web app for those accounts.
- Refresh of an expired sign-in: the app signs out on a 401.
- Other parent screens (fees, attendance, homework, bus, leave). Add them the same way as `lib/screens/library.dart`.
- Watch and widgets need native code; Flutter cannot provide them.

## API already available for new screens

The web (PWA) app has every screen below, and the API behind each one is tested. A Flutter screen only needs to call it, in the same way as `lib/screens/library.dart`:

| Screen | Endpoints |
| --- | --- |
| Ask a teacher | `GET/POST /parent/children/:id/doubts` |
| House, clubs, awards | `GET /parent/children/:id/activities` |
| Career quiz | `GET/POST /parent/children/:id/career` |
| Practice cards | `GET /parent/children/:id/flashcards`, `.../flashcards/today`, `POST .../flashcards/:cardId/review` |
| E-books | `GET /parent/children/:id/ebooks` |
| Surveys | `GET /parent/surveys`, `POST /parent/surveys/:id/respond` |
| Scholarship | `GET/POST /parent/children/:id/scholarship` |
| School store | `GET /parent/store`, `GET/POST /parent/children/:id/store-orders`, `POST /parent/store-orders/:id/cancel` |
| Counsellor | `GET/POST /parent/children/:id/counsellor` |
| Feedback | `POST /parent/feedback` |
