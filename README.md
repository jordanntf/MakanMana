# MakanMana

A Malaysian food discovery PWA built with Next.js and Supabase. The discovery map uses Leaflet and OpenStreetMap. Navigation opens an ordered Google Maps directions URL.

## Run locally

1. Install packages with `npm ci`.
2. Copy `.env.example` to `.env.local` and set the Supabase URL and publishable key.
3. Apply the Supabase migration. Generate a strong random value for `RATE_LIMIT_SECRET` and store only its SHA-256 hex digest in `private.settings` under `rate_secret`.
4. Run `npm run dev`.

## Email sign-in

In Supabase Auth URL Configuration, set the Site URL to the production origin and allow its `/auth/callback` URL. For email codes, set both the Confirm signup and Magic Link templates to include `{{ .Token }}`. Configure custom SMTP before accepting public sign-ups.

## Rate limits

The request and verification endpoints enforce separate fixed windows per IP and email using atomic database counters. Supabase Auth also enforces its own endpoint limits. Authenticated writes go through a database RPC, which enforces hourly limits per account and action. Schedule periodic deletion of old rows from `private.rate_buckets` before sustained production traffic.

## Routing

A trail can contain up to four stops. The app uses the first three as intermediate waypoints and the final stop as the destination. This fits the limit for Google Maps links opened in mobile browsers.
