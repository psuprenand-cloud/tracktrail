# TrackTrail — PRD (v1 MVP)

## Overview
Mobile app (iOS/Android/Web via Expo) for middle-school & high-school runners tracking cross-country and track & field performance. Athletes log races, see county/region/state/national ranks, set goal times with trajectory charts, share race results with a selfie, and receive an AI-powered college recruitment (D1/D2/D3) forecast.

## Users
Athletes ages 11–18 (grades 6–12). Age-appropriate UI. Parents may co-manage in future.

## Features (v1)
- **Sign in with Google** (Emergent managed OAuth, no keys required).
- **Profile**: name, grade, school, county, state, region, gender, MileSplit / Athletic.net / Strava URLs. AI avatar (Gemini Nano Banana headshot from selfie + kit/background attributes).
- **Log Race**: event (100m … 5K, incl. 3K), time (MM:SS.ss), meet name, date, place, selfie photo. Upload to Emergent Object Storage.
- **Auto Import**: fetch races from the athlete's linked MileSplit / Athletic.net URL via server-side scrape (best-effort, gracefully falls back with a clear message if blocked). User previews & confirms which rows to save.
- **PRs**: auto-computed per event on the Home dashboard bento grid.
- **Rankings**: county / region / state / national leaderboard per event using a seeded demo athlete database + real user PRs.
- **Goals & Trajectory**: enter target time & date, see 7-point linear trajectory chart.
- **AI Recruitment Forecast**: Claude Sonnet 5 returns D1/D2/D3 fit %, tier, example schools, next milestone.
- **Team Roster**: create a team (6-char code), teammates join with the code, everyone's PRs compared side-by-side per event.
- **Coach Mode**: team owner can flip their role to Coach in Edit Profile; unlocks a Coach dashboard with a weekly digest (per-athlete race counts + PRs) and workout planning (title / description / date / target event & pace).
- **Rival Alerts**: when someone in your county + gender + event runs faster than your PR, an in-app alert appears with an unread badge on Home. Real push needs a native build.
- **Season Recap**: aggregate season stats + AI-written headline/body wrapped in a shareable card, plus a **Recap Story** — an animated 15-second in-app player (tap to skip, hold to pause) you can screen-record and post to Instagram Stories. Native MP4 export needs a future ffmpeg module.
- **Share to Instagram / Facebook**: native share sheet with selfie & auto-generated caption.

## Data sources
- **Seeded demo athletes DB** (`db.seed_athletes`) drives rankings for MVP.
- Web-scraping MileSplit/Athletic.net/TFRRS is **not** implemented (fragile + ToS). Manual entry + demo DB used per user decision.
- Post-launch: integrate `RUNNERSPACE` / `TFRRS` official feeds or scraping service (Bright Data / ScraperAPI, requires key).

## Tech
- **Frontend**: Expo SDK 54, expo-router, expo-image, expo-linear-gradient, expo-image-picker, expo-camera, expo-sharing, react-native-gifted-charts, @gorhom/bottom-sheet.
- **Backend**: FastAPI + MongoDB (motor).
- **Integrations**: Emergent Google Auth, Emergent Object Storage, Emergentintegrations LLM (Claude Sonnet 5 + Gemini Nano Banana).

## Non-goals (v1)
- Direct posting to FB/IG via Graph API (needs Meta review).
- Live scraping of MileSplit/Strava.
- Coach/parent role.
- In-app payment.

## Next milestones
- Real-time TFRRS pull via 3rd-party scraping service.
- Weekly national leaderboard cron.
- Coach dashboards + team invites.
- Stripe subscription for premium AI forecasts.
