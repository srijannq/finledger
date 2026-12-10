# FinLedger

Personal income, expense, budget, and cashflow dashboard built with **React, TypeScript, Tailwind CSS, Hono, and Cloudflare Workers + D1 SQLite**.

## Features
- **Monthly, Quarterly, and Yearly Views**: Track income, expenses, net savings, savings rate, and period-over-period % comparisons. Supports both **Calendar Year** (`Jan–Dec`) and **Indian Financial Year** (`Apr–Mar`) in Settings, with click-to-drill-down from Yearly/Quarterly bars into Monthly breakdowns.
- **Salary-Anchored Pay Cycles**: Late-month salary entries automatically start the next month's pay cycle and attribute subsequent expenses accordingly (with 1-tap override per entry).
- **AI Screenshot Extraction & Auto-Categorization**: Scan UPI receipts or bank statement screenshots with `gemini-3.5-flash-lite` + `gemini-decision-1` (with automatic Cloudflare Workers AI fallback) and a 3-tier vendor learning system.
- **INR Formatting**: All amounts formatted in Indian Rupees (`₹1,25,000`) and stored in D1 as integer paise.
- **Custom Categories, Budgets & Recurring Rules**: Create/edit custom income & expense categories, set overall and per-category monthly spending caps, and manage recurring templates with 1-tap logging.
- **CSV Portability**: Export all transactions to CSV or bulk import from CSV with live row preview.
- **Installable Mobile PWA**: Mobile bottom navigation bar, quick-add entry sheet, and Add to Home Screen support for iOS and Android.
- **Built-in Auth & Security Hardening**: Single-user PBKDF2 password login with a persistent 30-day HTTP-only session cookie, a one-time Recovery Code, an optional Cloudflare `EMERGENCY_RESET_KEY` secret fallback, same-origin CSRF checks, D1 scan rate limiting, and `no-store` / `DENY` / `nosniff` API headers.

## Local Development

```bash
npm install
cp .dev.vars.example .dev.vars   # optionally add GEMINI_API_KEY for local screenshot scanning
npm run db:migrate:local
npm run dev
```

## Production Deployment & Secrets (Cloudflare Workers + D1)

1. Sign in to Cloudflare (one-time):
   ```bash
   npx wrangler login
   ```
2. Create the remote D1 database and copy its `database_id` into `wrangler.jsonc`:
   ```bash
   npx wrangler d1 create finledger-db
   ```
3. Store sensitive API keys strictly as encrypted Cloudflare Worker **Secrets** (never put them in `wrangler.jsonc`, `.env`, or plaintext dashboard variables):
   ```bash
   npx wrangler secret put GEMINI_API_KEY
   ```
4. Apply database migrations remotely and deploy:
   ```bash
   npm run db:migrate:remote
   npm run deploy
   ```

## Installing on Your Phone (PWA)
- **Android (Chrome)**: Open the deployed `*.workers.dev` URL, tap the menu (`⋮`), and choose **Add to Home screen** / **Install app**.
- **iPhone (Safari)**: Open the URL in Safari, tap the **Share** button, and choose **Add to Home Screen**.

## Emergency Password Reset
If you ever lose both your password and your saved Recovery Code, set a temporary reset key via Wrangler:
```bash
npx wrangler secret put EMERGENCY_RESET_KEY
```
Then open the **Forgot password?** screen on the login page, enter that key in the Recovery Code field, choose a new password, and remove the temporary secret afterward (`npx wrangler secret delete EMERGENCY_RESET_KEY`).
