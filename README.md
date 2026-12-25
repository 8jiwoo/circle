# Circle 🫶

A friend-group app for iPhone: see when everyone's free, share wishlists without spoiling gifts, and plan hangouts.
Built as an installable web app (PWA) with an iOS look — SF font, inset grouped lists, blurred bars, card sheets, spring animations, light & dark mode.

## Features

- **Circles**: be in several friend groups and switch from the title on Home. Home shows everyone in the circle, with a green dot on whoever is free today.
- **Profile**: photo, name and birthday, shared across all your circles.
- **Availability**: set a usual week, override single days, or just type it, e.g. *"im free on saturday, i have school from 7 to 5 on weekdays"*. The assistant runs entirely on your phone (no AI service, no cost), shows what it understood and only saves when you tap **Add to Calendar**.
- **Suggested plans**: when friends' free times overlap, Circle suggests coffee, brunch, lunch, dinner, a movie night and so on.
- **Calendar**: a full month with holidays (Christmas, Pepero Day, White Day…), birthdays, plans and who's free; tap a day for a timeline of everyone's free hours.
- **Plans**: RSVP, plus a step-by-step itinerary (meet here at 17:30, then the café, then dinner) with Apple Maps directions between stops.
- **Albums**: every plan gets a shared photo album; you can also make your own. Tap a photo to view it full screen, share it or save it.
- **Wishlists**: sorted by occasion (birthday, Christmas, Secret Santa, Valentine's…). Friends can secretly claim gifts. **Secret Santa** draws names for you.
- **Settings**: Automatic, Light or Dark appearance; manage circles and invite codes.
- Works offline; live updates between friends when sync is on.

## Run locally

No build step. Serve the folder:

```sh
python -m http.server 8080
```

Open http://localhost:8080. Without sync it runs in **local mode** (data stays on that device) — use *Try it with demo friends* to look around.

## Turn on sync (so friends share data)

1. Create a free project at [supabase.com](https://supabase.com).
2. Authentication → Sign In / Providers → turn on **Allow anonymous sign-ins**.
3. SQL Editor → paste and run [`supabase.sql`](supabase.sql). It creates the tables, the access rules and the `photos` bucket for albums.
4. Project Settings → API → copy the **Project URL** and **anon public** key into [`config.js`](config.js). Never put the `service_role` key there.

> Nobody makes an account: each phone signs in anonymously in the background. A phone can only read or change a circle after joining it with the circle's 6-character code, so the public key alone can't read anyone's data. Keep circle codes among friends.
>
> Changes made without signal are kept on the phone and sent when it's back online. Joining a circle you were already in (a new phone, or Safari vs the Home Screen app) lets you pick your name and enter your **profile code** (Settings) to get your profile back; nobody else can take it over.
>
> A free scheduled job ([keepalive.yml](.github/workflows/keepalive.yml)) checks in every 3 days so the free Supabase project isn't paused for inactivity. Deleting a photo also deletes its stored file, freeing space.
>
> Whoever made a circle can remove people (on their profile page) and change the invite code (Settings), so a leaked code can be shut off.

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
| `nlp.js` | Free on-device availability parser (`node --test nlp.test.mjs`) |
| `config.js` | Supabase keys (optional) |
| `sw.js` | Offline cache |
| `supabase.sql` | Database table |
