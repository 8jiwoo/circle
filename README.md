# Circle 🫶

A friend-group app for iPhone: see when everyone's free, share wishlists without spoiling gifts, and plan hangouts.
Built as an installable web app (PWA) with an iOS look — SF font, inset grouped lists, blurred bars, card sheets, spring animations, light & dark mode.

## Features

- **Home** — next hangout, "are you free today?" toggle, who's free, best upcoming days, birthdays.
- **Calendar** — month view shaded by how many friends are free; tap a day to set your status and see everyone's. Swipe to change months.
- **Wishlists** — your list plus each friend's. Tap **I'll get it** to secretly claim a gift; the owner never sees claims.
- **Hangouts** — create plans with emoji, date, time and place; RSVP Going / Maybe / Can't.
- **Invite** — 6-letter circle code or a share link (`?join=CODE`).
- Works offline with the last-synced data; live updates between friends when sync is on.

## Run locally

No build step. Serve the folder:

```sh
python -m http.server 8080
```

Open http://localhost:8080. Without sync it runs in **local mode** (data stays on that device) — use *Try it with demo friends* to look around.

## Turn on sync (so friends share data)

1. Create a free project at [supabase.com](https://supabase.com).
2. SQL Editor → paste and run [`supabase.sql`](supabase.sql).
3. Project Settings → API → copy the **Project URL** and **anon public** key into [`config.js`](config.js).

> There are no accounts: anyone with your site and a circle code can join that circle. Good for friends, not for strangers.

## Put it on your iPhone

1. Host the folder (GitHub Pages: repo **Settings → Pages → Deploy from branch → main / root**; Pages needs a public repo on the free plan, or use Netlify/Vercel).
2. Open the site in **Safari** → Share → **Add to Home Screen**.
3. Launch it from the home screen icon — it opens full-screen like a native app.

## Files

| File | What |
| --- | --- |
| `index.html` | App shell |
| `style.css` | iOS design system and animations |
| `app.js` | Data store, views, gestures |
| `config.js` | Supabase keys (optional) |
| `sw.js` | Offline cache |
| `supabase.sql` | Database table |
