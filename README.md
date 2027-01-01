# Pushup Tracker (PWA)

Camera-based pushup tracker built as a Progressive Web App — install to the
home screen, no app store required. This is **Phase 1**: Google sign-in and
user profiles. The app logo/icon is intentionally left for a later phase.

## Tech
- **Next.js 14** (App Router) + **TypeScript**
- **Firebase** — Google Auth + Firestore
- Deploys free on **Vercel**

## What works in this build
- Google sign-in / sign-out
- A `/users/{uid}` profile document created in Firestore on first sign-in
- Profile screen (name, email, avatar, member-since)
- "Open on your phone" gate on large screens
- PWA manifest (installable shell; icons + offline service worker come in Phase 9)

---

## Setup

### 1. Create a Firebase project
1. Go to the [Firebase console](https://console.firebase.google.com/) → **Add project**.
2. In **Build → Authentication → Sign-in method**, enable **Google**.
3. In **Build → Firestore Database**, create a database (start in production mode).
4. In **Project settings → General → Your apps**, add a **Web app** and copy the config.

### 2. Configure environment variables
```bash
cp .env.local.example .env.local
```
Fill `.env.local` with the values from your Firebase web app config.

### 3. Add authorized domains
In **Authentication → Settings → Authorized domains**, make sure `localhost` is
listed (it is by default). Add your Vercel domain once you deploy.

### 4. Publish the Firestore security rules
The starter rules are in [`firestore.rules`](./firestore.rules). Paste them into
**Firestore → Rules** in the console, or deploy with the Firebase CLI:
```bash
firebase deploy --only firestore:rules
```

### 5. Install & run
```bash
npm install
npm run dev
```
Open http://localhost:3000 on a phone-sized viewport (or use your browser's
device toolbar). To test on a real phone on the same network, run
`npm run dev -- -H 0.0.0.0` and visit your machine's LAN IP — note Google
sign-in needs an authorized domain, so localhost testing is simplest.

---

## Deploy to Vercel (free)
1. Push this repo to GitHub.
2. Import it in [Vercel](https://vercel.com/new).
3. Add the same `NEXT_PUBLIC_FIREBASE_*` variables in the Vercel project settings.
4. Deploy, then add the resulting `*.vercel.app` domain to Firebase **Authorized domains**.

---

## Data model (Phase 1)
```
users/{uid}
  uid:         string
  displayName: string | null
  email:       string | null
  photoURL:    string | null
  createdAt:   timestamp
```

## Project structure
```
src/
  app/
    layout.tsx        # root layout, AuthProvider, mobile gate, metadata
    page.tsx          # routes between loading / sign-in / profile
    globals.css       # dark mobile-first theme
  components/
    SignInScreen.tsx  # Google sign-in
    ProfileScreen.tsx # profile + sign-out
    MobileGate.tsx    # large-screen message (CSS-driven)
    Spinner.tsx
  context/
    AuthContext.tsx   # auth state + profile bootstrap
  lib/
    firebase.ts       # Firebase init
    types.ts          # shared types
firestore.rules       # starter security rules
```

## Notes for later phases
- Sign-in uses `signInWithPopup`. If an installed iOS PWA ever has popup
  trouble, switch to `signInWithRedirect` + `getRedirectResult`.
- PWA icons and an offline service worker are deferred to Phase 9 alongside
  install onboarding.
