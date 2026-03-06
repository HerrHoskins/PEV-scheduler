# PEV Jazz & Pop 2026 — Rehearsal Scheduler

A React app using Firebase Realtime Database so all singers share the same data.

---

## Deploy in 4 steps

### Step 1 — Install Node.js (if you don't have it)
Go to https://nodejs.org and download the **LTS** version. Install it. This gives you `npm`.

### Step 2 — Set up the project on your computer
Open **Terminal** (Mac: search "Terminal" in Spotlight) and run these commands one at a time:

```bash
# Move into the project folder (adjust path to wherever you unzipped it)
cd ~/Downloads/pev-scheduler

# Install all dependencies (takes ~1 minute, downloads ~200MB)
npm install
```

### Step 3 — Test it locally first
```bash
npm start
```
This opens http://localhost:3000 in your browser. Check that the app loads and you can save singer availability — it should write to Firebase in real time.

### Step 4 — Deploy to Vercel (free, takes 5 minutes)

1. Go to https://github.com and create a free account if you don't have one
2. Create a new repository called `pev-scheduler` (click the **+** icon → New repository)
3. In Terminal, run:
```bash
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/YOUR_GITHUB_USERNAME/pev-scheduler.git
git push -u origin main
```
4. Go to https://vercel.com and sign in with your GitHub account
5. Click **"Add New Project"** → select your `pev-scheduler` repository
6. Leave all settings as defaults and click **"Deploy"**
7. In ~90 seconds you get a public URL like `pev-scheduler.vercel.app`

**Share that URL with your singers and they can fill in availability immediately.**

---

## Firebase Security (optional, after launch)

Right now the database is in "test mode" — anyone with the URL can read/write.
That's fine for this use case. But if you want to lock it down later:

1. Go to https://console.firebase.google.com
2. Select your project → Realtime Database → Rules
3. Replace the rules with:
```json
{
  "rules": {
    "availability": {
      ".read": true,
      ".write": true
    },
    "song_locations": {
      ".read": true,
      ".write": true
    },
    "rehearsal_counts": {
      ".read": true,
      ".write": true
    },
    "chart_organizers": {
      ".read": true,
      ".write": true
    },
    "schedule": {
      ".read": true,
      ".write": true
    }
  }
}
```

---

## Project structure

```
pev-scheduler/
  src/
    App.js          ← All UI tabs and scheduler logic
    firebase.js     ← Firebase config and database helpers
    index.js        ← React entry point
  public/
    index.html      ← HTML shell
  package.json      ← Dependencies
  README.md         ← This file
```
