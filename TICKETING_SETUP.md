# Cavic ticketing setup

The festival's `/2026#tickets` section now uses the site's own checkout. `/dashboard` manages events, ticket types, registration forms, orders, CSV exports, email retries and online QR check-in. `/login` is the organiser sign-in page. The Tix Africa script and iframe have been removed.

## Production status — 5 October 2026

The portal is deployed on **https://www.cavicfestival.africa**, in Vercel project `festival-xxpi`. The production Turso database is connected in `iad1` on the free Starter plan. Cavic 2026 is published with the confirmed details below, Regular admission at ₦5,000 and total capacity 200. Production has no seeded purchases or tickets.

The Live Paystack secret is stored as a sensitive server environment variable. Production smoke checks passed for the checkout, published event, hosted database, organiser login, secure cookie, dashboard access control and unsigned webhook rejection. The private organiser credentials are saved in the ignored local file `data/organiser-access.txt`; keep it private.

The Live webhook URL **https://www.cavicfestival.africa/api/paystack/webhook** is saved in Paystack's Live API configuration. The account shows `Pre-Approved` and also a separate “Payments are currently disabled for this business” warning. Paystack's current [activation-status documentation](https://support.paystack.com/en/articles/6543554) says Pre-approved businesses normally can accept real payments; that status alone is not a blocker. The separate disabled warning remains unresolved, and an actual charge has not been verified. A controlled real purchase is needed to establish end-to-end payment readiness.

The free Resend service `cavic-ticket-delivery` is installed and connected to Production. Its API key is privately installed in Vercel, and the sender domain `mail.cavicfestival.africa` is created in `eu-west-1`. Remaining email setup: add the three records in [RESEND_DNS.md](RESEND_DNS.md) at Netim, verify the domain in Resend, then set `EMAIL_FROM` and redeploy. Resend delivery is not yet configured. A first purchase can access and print its QR tickets through the private on-screen confirmation link while email is unavailable; retain that link. Resolve the disabled warning and verify a real successful purchase and ticket before opening general sales.

## Event details

The seed uses the site's Cavic name, Abuja location, “Infinite Realms: Beyond Imagination” theme, and November 2026 programme. Total event capacity is **200**, shared across all ticket types. The existing public ticket listing confirms **5–7 November 2026**, **No. 30 Agadez Crescent, Wuse 2, Abuja**, and **Regular admission at ₦5,000**. Its 09:00–18:30 UTC schedule is stored with explicit UTC timestamps and displayed as 10:00–19:30 WAT. New databases seed these confirmed details as a draft; publish from the dashboard when the production connection is ready. The dashboard accepts incomplete drafts but blocks publishing without an exact date, venue and a priced active ticket type, or after the event has ended. An optional end date keeps ticket sales open throughout a multi-day event; without it, sales close at the start. Prices are entered in naira and stored as kobo.

## Local development

Use Node 22 or newer, run `npm ci`, then `npm run setup:ticketing` and `npm run dev`. The setup command adds missing variables to `.env.local`, generates private credentials and preserves existing values. Read `ADMIN_EMAIL` and `ADMIN_PASSWORD` in that file to sign in; never commit this file. Local development uses `data/cavic.sqlite`. No demo purchases are seeded and no Paystack test-mode key is accepted.

This Mac's original `node_modules` directory is owned by root, and macOS rejects both updates and moving it. Production installation and deployment succeed independently. To restore normal local installation, run `sudo chown -R "$(id -un)":staff node_modules` from this project in your terminal, then `npm ci`. Enter your Mac password yourself if requested. Until that repair, the localhost:3001 preview runs from an isolated dependency installation with the same local database.

## Vercel and persistent storage

Create a hosted Turso/libSQL database and obtain its connection URL and authentication token. Add these server environment variables in **Vercel → project → Settings → Environment Variables**, choosing Production and the appropriate Preview configuration:

| Variable              | Value                                                        |
| --------------------- | ------------------------------------------------------------ |
| `APP_URL`             | Your canonical HTTPS website origin, without a trailing path |
| `TURSO_DATABASE_URL`  | Hosted database URL, for example `libsql://…turso.io`        |
| `TURSO_AUTH_TOKEN`    | Database token                                               |
| `ADMIN_EMAIL`         | Organiser sign-in email                                      |
| `ADMIN_PASSWORD`      | A strong password of at least 12 characters                  |
| `AUTH_SECRET`         | Random secret of at least 32 characters                      |
| `TICKET_SECRET`       | A separate random secret of at least 32 characters           |
| `CRON_SECRET`         | Random secret for the scheduled reconciliation endpoint      |
| `PAYSTACK_SECRET_KEY` | Live secret key, beginning `sk_live_`                        |
| `RESEND_API_KEY`      | Resend key for delivery                                      |
| `EMAIL_FROM`          | Cavic sender on a domain verified in Resend                  |

Generate secrets locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and keep each generated value private. Keep `TICKET_SECRET` stable: changing it invalidates existing ticket QR codes and private order links. Production refuses local-file storage so a Vercel deployment cannot accidentally accept money into an ephemeral database. Schema creation and the Cavic draft seed are idempotent. Production and Preview should use separate databases and credentials; configure `APP_URL` for the domain used to access each environment. Redeploy after adding environment variables.

This app uses a single organiser account. The session cookie is HttpOnly, lasts 12 hours, and uses HTTPS in production. Registration forms collect one response per order; name and email are always required. Purchased ticket details are preserved in the order even if an event is later edited.

## Paystack dashboard

1. Sign in to https://dashboard.paystack.com/ and activate your business if Live Mode is unavailable.
2. Open **Settings → API Keys & Webhooks → API Configuration – Live Mode**.
3. Reveal and copy the **Live Secret Key** into Vercel's `PAYSTACK_SECRET_KEY`. Do not paste it into chat or use a `NEXT_PUBLIC_` environment variable. This integration initializes transactions on the server, so the public key is not needed.
4. In the same Live configuration, set **Webhook URL** to `https://YOUR-DOMAIN/api/paystack/webhook` and save it. Use your actual deployed domain and a publicly reachable endpoint.
5. The application supplies a private per-order callback URL when it initializes a transaction. You do not need to set a global callback; `/2026` can be a general fallback.
6. Redeploy, sign in to `/dashboard`, check Setup, enter the confirmed event details and prices, and publish Cavic 2026.

Payment opens in the Paystack modal over the festival page. Some payment methods or bank authentication may require an external banking page. Tickets are issued only after server verification of the live transaction, reference, amount, currency and buyer email. Amounts always come from the database. Signed webhooks also re-verify with Paystack; browser success messages cannot issue tickets.

Official references: [Paystack keys and webhooks](https://support.paystack.com/en/articles/2123458), [InlineJS](https://paystack.com/docs/developer-tools/inlinejs/), [Turso TypeScript SDK](https://docs.turso.tech/sdk/ts/reference), [Vercel environment variables](https://vercel.com/docs/environment-variables).

## Delivery and reconciliation

Use a verified Resend sending domain for `EMAIL_FROM`; the existing contact form's `RESEND_API_KEY` can also serve ticket delivery. If email is unconfigured, buyers can still view, print and download tickets using their private confirmation link, and the dashboard indicates missing delivery setup. Configure email before opening normal sales.

`vercel.json` schedules `/api/jobs` once daily at 04:00 UTC (05:00 WAT). Vercel sends `CRON_SECRET` as a Bearer token. The endpoint also supports authenticated POST requests for a more frequent external scheduler. It retries recent payment verification and unsent ticket email within a bounded execution window; successful payments normally fulfill immediately through the browser verification endpoint or webhook. More frequent reconciliation is recommended for active sales; choose a Vercel plan or external scheduler that supports the desired frequency. Monitor paid orders with failed or unconfigured email in the dashboard and use Retry email. Delivery is idempotent for normal retries; providers may limit their idempotency retention.

Inventory is held for 30 minutes. Successful late payments that cannot be allocated are marked `review`, with no QR tickets issued; organise a refund or resolution in Paystack and with the buyer. QR codes are signed and tied to one event. Online check-in is atomic and rejects repeated, altered, voided and wrong-event tickets. Full transaction reversals invalidate tickets when verified. Partial refunds, refund initiation, offline multi-device check-in and per-attendee names are outside this MVP.

## Verification

- `npm run test:ticketing`: inventory, concurrency, amount matching, live-only fulfillment, replay protection, registration validation, QR admission, drafts and shared event capacity.
- `npm run typecheck:ticketing`: strict TypeScript checks for the integrated ticketing files and tests.
- `npm run test:ticketing:browser`: isolated local browser/API tests; never calls a live payment gateway or writes production storage.
- `npm run build`: production build. The existing project suppresses global TypeScript build errors; unrelated older pages and the splash cursor currently have existing typing errors. Ticketing has its own strict check instead of expanding this task into a site-wide typing cleanup.

Hosted production database connectivity and organiser authentication have been verified. A real live payment, Paystack webhook delivery and Resend delivery still require the remaining account configuration and an actual purchase. Local automated tests do not substitute for that live validation.

## 2027 additions (December 2026)

Added on branch `ticketing-2027`; all of it is managed from `/dashboard`, no code needed.

- **Cavic 2027 draft.** On first run the database gains a private draft, `cavic-2027` (4–6 November 2027): day passes ₦10,000 and student day passes ₦5,000 for each day (300 and 150 per day), and a VIP pass for all three days at ₦30,000 (60). Review it under Events & tickets and publish when sales should open. Its public page is `/tickets` (`/events/cavicfestival2027` and the redesign's Buy tickets buttons lead there). Until it is published, the public sees "Tickets opening soon" and only signed-in organisers see the passes and prices. The rest of the public site is the static redesign in `public/*.html`; edit those files (not `/cms`) to change its text.
- **Early-bird pricing.** Per event, a percentage and an end date (Event details → Early-bird pricing). 2027 starts with 20% off until 31 August 2027, 23:59 WAT. Full prices return automatically.
- **Day passes.** A ticket type can be limited to one festival day ("Valid on"). Check-in refuses a day pass on any other day. Leave it empty for passes valid every day: on a multi-day event such as 2027, those passes (the VIP pass) admit once per festival day; any other ticket admits once.
- **Promo codes.** Percentage codes per event, with an optional use limit and expiry, applied on top of early-bird prices. Buyers enter them at checkout; the server re-prices every order.
- **Guest (complimentary) tickets.** Orders & attendees → Add guest tickets. They use capacity, are emailed like normal tickets and admit at the door, but are excluded from sales figures.
- **Refunds and cancellations.** Admins can refund a paid order in full through Paystack, or cancel tickets without a refund (for example when money was returned another way). Either way the tickets stop working at once.
- **Team accounts.** Team → add people with their own password: *Door* (check-in only), *Manager* (orders, guest tickets, promo codes, check-in) or *Admin* (everything). The ADMIN_EMAIL owner account always has full access. Changing or switching off an account signs that person out everywhere.
- **Mailing list.** The home page and 2027 page sign-up boxes save to the `subscribers` table (email, name, phone, newsletter yes/no). Dashboard → Mailing list shows, searches and removes contacts, Download CSV exports them, and admins can Import contacts from a pasted table or CSV (columns: email, name, phone, source, signed_up, newsletter). People marked newsletter "no" are kept but never emailed.
- **Newsletters.** Admins write a newsletter under Dashboard → Mailing list, send themselves a test, then send it to everyone. It goes out as a Resend Broadcast to the segment "Cavic Festival mailing list" (created automatically; new sign-ups are copied there as they join). Resend adds the unsubscribe link; people who unsubscribe are removed from the dashboard list before the next send. Broadcasts are free for up to 1,000 contacts; sending needs the verified domain and `EMAIL_FROM` (optionally `NEWSLETTER_FROM`, for example `Cavic Festival <news@mail.cavicfestival.africa>`).
- **Audit log.** Event saves, guest tickets, promo codes, refunds, cancellations and team changes are recorded in the `audit_log` table with who did them.

Database changes are additive: new tables (`ticket_days`, `promo_codes`, `staff`, `audit_log`) and new columns on `events` and `orders` only, so the previous release keeps working against an upgraded database. Tests: `npm run test:ticketing` (32 tests).

**Preview deployments.** Every Vercel preview deployment runs in safe preview mode: a temporary database, no payments, no email and no CMS editing. Set `TICKETING_PREVIEW=off` only on a preview environment that has its own separate database and credentials.
