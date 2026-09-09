# Paid Scraping Service Setup for MileSplit / Athletic.net / TFRRS

## Why we need this

None of these sites offer a public API, and their Terms of Service forbid direct scraping. Attempting to hit them from our server yields 403/blocked responses (which is what you see today when you press "Fetch" on MileSplit inside the app).

A **third-party proxy / scraping service** solves this: they run browsers in datacenters and rotate residential IPs so the target sites don't block you. You pay them; they handle the ToS/legal side.

## Recommended services (pick one)

| Service | Cost | Best for | Notes |
|---|---|---|---|
| **Bright Data (Web Unlocker)** | $3.00 / GB (≈$50-150/mo typical) | High-volume, most reliable | Enterprise-grade, best success rate on hard sites like MileSplit |
| **ScraperAPI** | Free 5k reqs/mo, then $49/mo → $249/mo | Simple prices, quick to start | Good for TFRRS which is static HTML |
| **ZenRows** | $69/mo → $259/mo | Middle-ground, easy API | Cheaper than Bright Data, comparable success rate |
| **Apify** | $49/mo starter | Pre-built scrapers you can customize | Has ready-made "actors" for track & field sites |

For a nation-wide TrackTrail rollout, **Bright Data Web Unlocker** or **ZenRows** are the safer bets — they're the ones that actually get through MileSplit's blocking.

## Setup steps

### 1. Create an account
- Bright Data: https://brightdata.com → sign up → dashboard → Web Unlocker → get API token
- ZenRows: https://www.zenrows.com → sign up → dashboard → get API key
- ScraperAPI: https://www.scraperapi.com → sign up → dashboard → get API key

### 2. Give TrackTrail the key
Add one of these lines to `/app/backend/.env`:

```
SCRAPER_PROVIDER=zenrows            # or brightdata / scraperapi
SCRAPER_API_KEY=your-key-here
```

Then let us know and we'll swap the direct-fetch code in `server.py` (function `_scrape_milesplit`) to route all outbound calls through your chosen provider. Roughly:

```python
r = requests.get(
    f"https://api.zenrows.com/v1/",
    params={"apikey": SCRAPER_API_KEY, "url": target_url, "js_render": "true"},
    timeout=30,
)
```

Once wired, the exact same "Fetch races" button in the Import screen starts returning real races instead of "site blocked."

### 3. Cost planning
- ~200 KB per MileSplit athlete page
- 1000 athletes × 200 KB = ~200 MB/month = ~$0.60 on Bright Data
- Weekly ranking refresh across 3000 seeded athletes = 3000 × 200 KB × 4 = ~2.4 GB/month = ~$7
- **Realistic monthly cost for TrackTrail at ~10k active users: $50-100**

### 4. Nice-to-have: caching
Once the scrape works, cache scraped pages in MongoDB for 24-48 hours to cut cost by ~90% (most athletes don't run a new race every day).

## Which to buy first

If you're just testing the flow with your own MileSplit URL: **ScraperAPI's free 5000-request tier** is enough.

For real production: **Bright Data Web Unlocker** or **ZenRows**.

Ping the developer once you have the key and it's a 30-minute switch on our side.
