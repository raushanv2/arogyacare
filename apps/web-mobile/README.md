# `@clinic/web-mobile` — Angular 18 NgModule + Apache Cordova

Classic NgModule Angular 18 application styled with Tailwind CSS, outputting directly to `www/` for Apache Cordova Android and iOS builds.

## Feature Modules
- `AuthModule` (`/auth/login`)
- `DashboardModule` (`/dashboard`)
- `PatientsModule` (`/patients`, `/patients/:id` with prominent Allergy Alerts & Camera scan upload)
- `AppointmentsModule` (`/appointments` with Live Socket.io Queue Board & offline read-cache)
- `ConsultationModule` (`/consultation/:appointmentId` with Vitals/Auto-BMI, e-Rx Builder, Allergy Conflict Warnings & QR PDF)
- `BillingModule` (`/billing` with GST Invoices, Split Payments & End-of-Day Reconciliation)
- `AdminModule` (`/admin` with Doctor Schedules & Immutable Audit Logs)

## Web Development
```bash
npm run dev:web
```

## Cordova Mobile Build (Android / iOS)
1. Install Cordova CLI globally (if not installed):
   ```bash
   npm install -g cordova
   ```
2. Add target platforms inside `apps/web-mobile`:
   ```bash
   cordova platform add android
   cordova platform add ios
   ```
3. Build Angular production bundle into `www/` and compile native mobile app:
   ```bash
   npm run build:android
   npm run build:ios
   ```
