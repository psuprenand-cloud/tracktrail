# Strava OAuth Setup (5 minutes, free)

TrackTrail uses Strava's official OAuth API to pull each athlete's real running activities and auto-convert them into races. Every user connects their own Strava account — you don't need to pay Strava anything for typical usage.

## What you need to do (one time)

1. Go to **https://www.strava.com/settings/api**
2. Click **Create & Manage Your App**. Log in with any Strava account you own.
3. Fill in:
   - **Application Name**: TrackTrail
   - **Category**: Training
   - **Website**: `https://runner-track-4.preview.emergentagent.com` (or your production URL after deploy)
   - **Application Description**: TrackTrail helps middle- and high-school runners track their times and see rankings.
   - **Authorization Callback Domain**: `runner-track-4.preview.emergentagent.com` (or your production hostname — only the hostname, no `https://`, no path)
4. Save. Strava shows you two values on the same page:
   - **Client ID** (a short number)
   - **Client Secret** (a long alphanumeric string — click "Show" to reveal it)

## Give TrackTrail the keys

Paste them into `/app/backend/.env` in place of `REPLACE_ME`:

```
STRAVA_CLIENT_ID=123456
STRAVA_CLIENT_SECRET=your-long-secret-here
STRAVA_CALLBACK_URL=https://runner-track-4.preview.emergentagent.com/api/strava/callback
```

Then restart the backend (Emergent will do this automatically when you paste the values, or restart via the editor's supervisor controls).

## What happens next

- Any athlete opens the app → **Import Races → Strava tab → Connect Strava**
- They log into their own Strava account and approve the request
- TrackTrail pulls their last 50 activities and auto-adds any run that matches a track distance (100m/200m/400m/800m/1600m/3000m/3200m/5K within ±3%)
- Their tokens are encrypted with `STRAVA_TOKEN_KEY` on the server; the mobile app never sees the secret

## Rate limits

Strava's free tier allows **200 requests / 15 min** and **2,000 / day** per app. TrackTrail makes 1-2 requests per athlete per import, so this comfortably supports several thousand active users before you'd need to apply for a higher limit (free, request via the Strava API dashboard).

## Going to production

When you deploy to your production domain, add the production hostname to **Authorization Callback Domain** in the Strava app settings (comma-separated), and update `STRAVA_CALLBACK_URL` accordingly.
