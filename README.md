# RigLookahead Pro

Offline-first **14 & 21-Day Drilling & Well Operations Lookahead System** built for Drilling Supervisors (DSV), Logistics Coordinators, and Radio Operators.

Developed by **Ammar Thaqif**.

## Key Capabilities
- **Lookahead Board (7 Days/Page + Print to PDF)**: 24-hour (`0:00–23:00`) rolling operations timeline, Equipment To/From Rig, Weather Ratings, Vessel Placements, and Crewchange (`ON / CREWCHANGE / OFF`) with running POB calculation. Click any cell directly on the board to edit and update in place.
- **DSV Input Sheet**: Sequential drilling & well operations time log with `0.00`-capable AFE/Actual/ILT/NPT hour inputs and automatic downstream start-time recalculation across midnight.
- **Excel Imports**: Client-side `.xlsx / .xls / .csv` import for Radio Operator Crew Change lists and Contractor Equipment Call-Out / Demob packages.
- **Offline-First + Google (Gmail) Cloud Sync**: Local IndexedDB storage works 100% offline; sign in with Gmail to securely sync your campaign to dedicated Cloud Firestore storage.
- **Live View-Only Shortened Links**: Generate a shortened `?s=<code>` link for stakeholders to view live Lookahead Board updates without signing in.

## Deploying to Vercel & GitHub Actions

### Option A: Zero-Config Vercel Git Integration (Recommended)
1. Push this repository to GitHub (`main` branch).
2. Import the repository in **Vercel** (`vercel.json` automatically configures Vite build, `dist/` output, SPA rewrites, and PWA service worker headers).
3. **Firebase Auth Domain**: In [Firebase Console](https://console.firebase.google.com/) -> Authentication -> Settings -> **Authorized domains**, add your deployed `*.vercel.app` (or custom) domain so Gmail sign-in popups work in production.

### Option B: GitHub Actions Auto-Deploy
`.github/workflows/ci-deploy.yml` runs TypeScript checks (`npm run lint`), Firestore rules linting (`npx eslint firestore.rules`), and production build (`npm run build`) on every push/PR to `main`.
To trigger automatic Vercel deploys from GitHub Actions, add these 3 repository secrets in GitHub Settings -> Secrets and variables -> Actions:
- `VERCEL_TOKEN`
- `VERCEL_ORG_ID`
- `VERCEL_PROJECT_ID`
