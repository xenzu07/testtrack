# FaciliTrack mobile

The Flutter app for reporters (students, faculty, staff) and technicians. GSO
coordinators and administrators use the web dashboard instead.

## Run

```sh
flutter pub get
flutter run --dart-define=API_URL=http://<your-pc-ip>:3000
```

The address can also be changed in the app: long-press the logo on the
sign-in screen (a saved address takes precedence over `API_URL`).

## Build the Android app

```sh
flutter build apk --release --dart-define=API_URL=https://facilitrack-api.onrender.com
```

The APK is written to `build/app/outputs/flutter-apk/app-release.apk`.

## Layout

- `lib/core`: API client, configuration, theme, push and live updates
- `lib/features/auth`: sign in, change password
- `lib/features/reporter`: the reporter app (reports, Job Order Forms, archive)
- `lib/features/tech`: the technician app and the shared design kit (`v2.dart`)
- `lib/features/notifications`, `lib/features/survey`, `lib/features/forms`

## Test

```sh
flutter analyze
flutter test
```

`test/screen_sizes_test.dart` renders every screen on small phones, large
phones, landscape and tablets with large system text, against a fake API.
