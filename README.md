# Kaamsetu

Hindi-first workforce marketplace MVP based on BRD 1.3.

## Project layout

- `mobile/` React Native app (Expo), configured for Android and iOS.
- `api/` Spring Boot REST API with local H2 storage.

## Run the API

Requirements: Java 17 or newer and Maven 3.6.3 or newer. Java 25 is supported by the pinned Spring Boot 4.2 line.

```powershell
cd api
mvn spring-boot:run
```

The API listens on `http://localhost:8080`. H2 data is stored in `api/data/kaamsetu`. To enable the local H2 console, start with `$env:H2_CONSOLE_ENABLED='true'` and open `http://localhost:8080/dev/h2-console`.

Main endpoints:

- `GET /api/v1/auth/demo` development session, with OTP verification disabled.
- `GET /api/v1/discovery/jobs` and `GET /api/v1/discovery/workers` distance-ordered listing pages.
- `POST /api/v1/listings/availability` and `POST /api/v1/listings/requirements`.
- `POST /api/v1/requests`, `GET /api/v1/bookings?userId=...`, `POST /api/v1/requests/{id}/respond`, and `POST /api/v1/requests/{id}/cancel`.
- `GET /actuator/health`.

The demo mode is enabled by default for local development. Set `APP_DEMO_MODE=false` when demo access should be unavailable. OTP/SMS wiring is intentionally deferred until a provider is selected.

## Run the mobile app

Requirements: Node.js LTS and npm. Start the API first. For an Android emulator/device with Android Studio and the Android SDK installed, run:

```powershell
cd mobile
npm install
npm run android
```

For an already installed Expo development build, use `npm start` and open the project from that build.

The default API URL, `http://10.0.2.2:8080/api/v1`, is for an Android emulator. For a physical phone, copy `.env.example` to `.env`, set `EXPO_PUBLIC_API_URL` to the computer's LAN IP (for example, `http://192.168.1.20:8080/api/v1`), and restart Expo.

The app uses foreground GPS only after a user taps the location control. Speech input uses the Android/iOS native recognizer and therefore needs a custom Expo development build; the text fields and read-aloud controls remain available as fallback paths. An Android SDK is needed for a local APK build, or an Expo EAS account can produce the development/preview build remotely.

## MVP notes

- Demo identity is local and is not a production authentication mechanism.
- Demo phone numbers can be entered without OTP. The API omits both phone numbers from a request until it is confirmed.
- H2 is the development database; a shared deployment needs a hosted database.
- Matching uses work text, dates, headcount, and distance. Ranking does not use ratings.
- Payment processing, admin screens, push providers, and production OTP are deferred.
