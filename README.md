# FinLedger

Personal income, expense, budget, and cashflow analytics dashboard built as an installable PWA on **React, TypeScript, Tailwind CSS, Hono, and Cloudflare Workers + D1 SQLite**.

FinLedger is designed around Indian personal finance workflows: integer-paise INR ledger accounting, Calendar (`Jan–Dec`) and Indian Financial Year (`Apr–Mar`) reporting, dynamic salary-anchored pay cycles, and privacy-first AI screenshot extraction with a 3-tier hybrid merchant categorization engine.

---

## Key Capabilities

- **Monthly, Quarterly & Yearly Analytics**: Track income, expenses, net savings, savings rate, and period-over-period percentage deltas across Calendar Year or Indian FY (`Apr–Mar`), with click-to-drill-down from Yearly/Quarterly bars into Monthly daily views.
- **Salary-Anchored Pay Cycles**: Late-month salary entries (`starts_cycle`) automatically anchor the next month's pay cycle and attribute subsequent expenses into that `accounting_month` (with 1-tap override per entry and rollover days prepended to monthly charts).
- **AI Screenshot Extraction & 3-Tier Categorization**: Scan single UPI receipts or multi-row bank statement screenshots using **Gemini 3.5 Flash-Lite** + **Gemini Decision 1** (`/v1beta/decisions`) with automatic **Cloudflare Workers AI** (`@cf/meta/llama-4-scout-17b-16e-instruct`) fallback.
- **Fluid UI & Responsive Loading**: GPU-composited shimmer skeletons, `page-enter` and `content-reveal` transitions, indeterminate header progress bar, `AbortController` cancellation on rapid tab/timeframe switches, and single-round-trip `DB.batch()` analytics queries.
- **Custom Categories, Budgets & Recurring Rules**: Customize expense/income categories, set overall and per-category monthly spending caps, and manage recurring templates with 1-tap logging or skipping.
- **CSV Portability & Mobile PWA**: Full CSV export/import with row-level validation, plus responsive mobile bottom navigation and Add to Home Screen support.

---

## System Architecture

Cloudflare serves the built SPA statically and routes `/api/*` directly to the Hono Worker (`run_worker_first: ["/api/*"]`), where middleware enforces security headers, same-origin CSRF validation, and session authentication before hitting D1 or AI services.

```mermaid
flowchart TB
  User["User Browser or Installed PWA (React 19 + Tailwind CSS)"]
  Assets["Cloudflare Workers Static Assets (SPA Bundle + PWA Manifest)"]
  Worker["Cloudflare Worker Entry (Hono App /api/*)"]

  subgraph Middleware["Security & Request Guardrails"]
    Headers["Security Headers (no-store, DENY, nosniff, no-referrer)"]
    CSRF["Same-Origin Origin Check (POST/PUT/PATCH/DELETE -> 403)"]
    Auth["Session Auth Guard (HMAC Cookie + PBKDF2)"]
  end

  subgraph Routes["Hono API Route Modules"]
    AuthR["/api/auth"]
    AnalyticsR["/api/analytics (Single DB.batch)"]
    TxR["/api/transactions & /api/categories"]
    PlanR["/api/budgets, /api/recurring & /api/settings"]
    ScanR["/api/scan & /api/scan/confirm"]
  end

  subgraph DataAndAI["Storage & AI Backends"]
    D1["Cloudflare D1 SQLite (finledger-db)"]
    GeminiVision["Gemini 3.5 Flash-Lite (Vision Extraction)"]
    GeminiDec["Gemini Decision 1 (/v1beta/decisions)"]
    WorkersAI["Cloudflare Workers AI Fallback (Llama 4 Scout)"]
    Secrets["Encrypted Worker Secrets (GEMINI_API_KEY, EMERGENCY_RESET_KEY)"]
  end

  User -->|"Static UI"| Assets
  User -->|"/api/* Requests"| Worker
  Worker --> Headers --> CSRF --> Auth --> Routes

  AuthR --> D1
  AnalyticsR --> D1
  TxR --> D1
  PlanR --> D1

  ScanR -->|"D1 Rate Limit & Rules"| D1
  ScanR -->|"Primary Vision"| GeminiVision
  ScanR -->|"Tier 3 Classification"| GeminiDec
  ScanR -->|"Fallback when Key Unset or Unavailable"| WorkersAI
  Secrets -.->|"Runtime Injection"| ScanR
  Secrets -.->|"Optional Recovery"| AuthR
```

---

## AI Screenshot Extraction & 3-Tier Auto-Categorization

Uploaded screenshots are compressed client-side, checked against a D1-backed sliding-window rate limit (`20` scans / `15 min`), processed completely in memory (never written to disk, D1, or R2), and categorized through three progressive tiers before saving.

```mermaid
flowchart LR
  Img["Client Image (JPEG/PNG/WebP, <= 4 MB)"] --> Guard["POST /api/scan (Auth + CSRF + D1 Rate Limit)"]
  Guard --> Vision{"GEMINI_API_KEY Set?"}

  Vision -->|"Yes (25s Timeout)"| GVision["Gemini 3.5 Flash-Lite (thinkingLevel minimal)"]
  GVision -->|"Error / Timeout"| FallbackAI["Workers AI Fallback (Llama 4 Scout)"]
  Vision -->|"No"| FallbackAI

  GVision --> Drafts["Structured Line Items + UPI/Vendor Fields"]
  FallbackAI --> Drafts

  Drafts --> T1{"Tier 1: D1 merchant_category_rules?"}
  T1 -->|"Exact Vendor/UPI Match"| HighRule["100% Confidence (Learned Rule)"]
  T1 -->|"Miss"| T2{"Tier 2: Built-in Indian Vendor Rules?"}
  T2 -->|"Regex / Dictionary Match"| HighDict["95% Confidence (Curated Rule)"]
  T2 -->|"Miss"| T3["Tier 3: Batched Gemini Decision 1"]

  T3 -->|">= 70% Prob"| AutoCat["High Confidence Match"]
  T3 -->|"45% to 69% Prob"| VerifyCat["Medium Confidence (Needs Verify)"]
  T3 -->|"< 45% or Unknown"| ManualCat["Needs Category (+ Inline Creator)"]

  HighRule --> Review["ScanSheet Review + Duplicate Flag Check"]
  HighDict --> Review
  AutoCat --> Review
  VerifyCat --> Review
  ManualCat --> Review

  Review -->|"User Confirms"| Confirm["POST /api/scan/confirm (Save Transactions + Upsert Learned Rules)"]
```

---

## Database Schema (Cloudflare D1 SQLite)

All monetary amounts are stored as integer **paise** (`100 paise = ₹1`) to prevent floating-point rounding drift. Schema migrations live under [`migrations/`](migrations/).

```mermaid
erDiagram
  auth_config {
    INTEGER id PK
    TEXT password_hash
    TEXT recovery_code_hash
    TEXT session_secret
    TEXT fiscal_year_mode
    INTEGER overall_monthly_budget_paise
  }

  categories {
    TEXT id PK
    TEXT name
    TEXT type
    TEXT color
    TEXT icon
    INTEGER sort_order
  }

  transactions {
    TEXT id PK
    TEXT type
    INTEGER amount_paise
    TEXT category_id FK
    TEXT date
    TEXT accounting_month
    INTEGER starts_cycle
    TEXT payment_method
    TEXT recurring_id FK
    TEXT note
  }

  budgets {
    TEXT id PK
    TEXT category_id FK
    INTEGER monthly_limit_paise
  }

  recurring_rules {
    TEXT id PK
    TEXT title
    TEXT type
    INTEGER amount_paise
    TEXT category_id FK
    TEXT frequency
    INTEGER day_of_month
    TEXT next_due_date
    INTEGER counts_next_month
    INTEGER active
  }

  merchant_category_rules {
    TEXT id PK
    TEXT match_key
    TEXT display_vendor
    TEXT type
    TEXT category_id FK
    INTEGER hit_count
  }

  auth_rate_limits {
    TEXT ip_hash PK
    INTEGER attempts
    INTEGER window_start
  }

  categories ||--o{ transactions : "categorizes"
  categories ||--o| budgets : "caps spend"
  categories ||--o{ recurring_rules : "templates"
  categories ||--o{ merchant_category_rules : "maps vendor"
  recurring_rules ||--o{ transactions : "logs"
```

---

## Security & Request Protection Architecture

FinLedger runs as a single-user encrypted vault with zero credentials or API keys stored in client bundles or Wrangler config files.

```mermaid
sequenceDiagram
  participant Client as Browser / PWA
  participant Guard as Hono Security Middleware
  participant Auth as Auth Route (/api/auth)
  participant D1 as Cloudflare D1

  Client->>Guard: POST /api/auth/login (Same-Origin Header)
  Guard->>Guard: Verify Origin == Request Origin (403 on mismatch)
  Guard->>Auth: Forward validated request
  Auth->>D1: Check sliding-window rate limit (auth_rate_limits)
  Auth->>D1: Load PBKDF2 hash & session_secret (auth_config)
  Auth->>Auth: Verify PBKDF2-SHA256 (100,000 iterations)
  Auth-->>Client: Set HttpOnly SameSite=Lax Secure Cookie (30-day HMAC-SHA256)
  Guard-->>Client: Attach no-store, nosniff, X-Frame-Options DENY, no-referrer

  Note over Client,D1: Subsequent /api/* calls require valid HMAC session cookie verified against D1 session_secret
```

**Defense-in-Depth Controls:**
- **Zero Secrets in Git or Config**: `GEMINI_API_KEY` and optional `EMERGENCY_RESET_KEY` are injected exclusively via encrypted Cloudflare Worker **Secrets** (never in `wrangler.jsonc`, `.env`, or frontend code).
- **Password & Session Cryptography**: Web Crypto PBKDF2-SHA256 (`100,000` iterations, constant-time comparison) with rotating HMAC-SHA256 `session_secret` stored in D1 (`HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS, 30-day TTL).
- **API Hardening Headers**: Applied globally across `/api/*` (`Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`).
- **CSRF & Abuse Protection**: Cross-origin state-changing requests (`POST`/`PUT`/`PATCH`/`DELETE`) are rejected with `403`, login/recovery attempts (`10 / 15 min`) and AI screenshot scans (`20 / 15 min`) are rate-limited in D1 (`429`), and scan payloads enforce strict `JPEG`/`PNG`/`WebP` validation (`400`) plus a `4 MB` limit (`413`).
- **Zero Image Retention**: Uploaded receipts/statements are processed strictly in Worker memory and immediately discarded after extraction.

---

## Salary-Anchored Pay Cycles

When you log a late-month salary entry (last 8 days of a month) or enable *"Starts next month's pay cycle"* (`startsCycle: true`), FinLedger anchors the upcoming pay cycle to the next `accounting_month`:
- Subsequent expenses logged on or after that payday default to the anchored `accounting_month` (with 1-tap override in the Entry/Scan sheet).
- Monthly cashflow bar charts prepend the rollover days from the previous calendar month so the full salary-to-salary spending curve stays continuous.
- Quarterly and Yearly views roll up by `accounting_month`, keeping budgets and period-over-period comparisons aligned with your real pay schedule.

---

## Project Structure

```text
finance-dashboard/
├── migrations/                  # D1 SQLite migrations (init, accounting_month, merchant_rules)
├── public/                      # PWA icons, manifest.webmanifest, service worker (sw.js)
├── src/
│   ├── client/
│   │   ├── components/          # AppShell, AuthGate, CashflowChart, CategoryBreakdown, EntrySheet, ScanSheet, CsvImportModal
│   │   ├── lib/                 # API client with AbortSignal support, category icons, client image compressor
│   │   ├── pages/               # OverviewPage, TransactionsPage, BudgetsPage, RecurringPage, SettingsPage
│   │   ├── App.tsx
│   │   └── index.css            # Dark fintech tokens & GPU-composited motion primitives
│   ├── shared/                  # INR formatting, Fiscal/Pay-Cycle date helpers, shared TS contracts
│   └── worker/
│       ├── routes/              # auth, analytics (DB.batch), transactions, categories, budgets, recurring, settings, scan
│       ├── crypto.ts            # PBKDF2 hashing, HMAC session tokens, recovery code helpers
│       ├── defaults.ts          # Default Indian expense/income categories seeded on first setup
│       ├── middleware.ts        # Security headers, CSRF check, auth guard, D1 rate limiters
│       ├── vendorRules.ts       # Curated Indian merchant/UPI category rules + personal-payee filter
│       └── index.ts             # Hono entry point
├── .dev.vars.example            # Safe placeholder template for local Wrangler secrets
├── .gitignore                   # Ignores node_modules, dist, .wrangler, .dev.vars, .env*, keys, DB files
├── wrangler.jsonc               # Cloudflare Workers + D1 + Workers AI bindings & non-secret vars
└── vite.config.ts
```

---

## API Endpoints

All routes except `/api/health` and `/api/auth/status|setup|login|recover` require an authenticated session cookie.

| Route Group | Purpose |
| --- | --- |
| `/api/auth` | Vault initialization (`setup`), login, logout, password rotation, recovery code regeneration & emergency reset |
| `/api/analytics` | Single-batch `DB.batch()` KPIs, deltas, daily/monthly chart buckets, category/payment breakdowns, budget pace |
| `/api/transactions` | Filtered transaction CRUD, pay-cycle anchors lookup, CSV import & export |
| `/api/categories` | Custom income/expense categories with safe transaction reassignment on delete |
| `/api/budgets` | Overall monthly cap + per-category monthly limits and burn rates |
| `/api/recurring` | Recurring rule CRUD plus 1-tap `log` and `skip` actions |
| `/api/settings` | Calendar vs. Indian FY mode and overall monthly cap settings |
| `/api/scan` | Rate-limited receipt/statement extraction (`POST /api/scan`), confirmation (`POST /api/scan/confirm`), learned vendor rules CRUD |

---

## Local Development

```bash
npm install
cp .dev.vars.example .dev.vars   # optionally add GEMINI_API_KEY for local screenshot scanning
npm run db:migrate:local
npm run dev
```

Run typechecking and production bundling:

```bash
npm run typecheck
npm run build
```

---

## Production Deployment & Secrets Management

1. Authenticate Wrangler (one-time):
   ```bash
   npx wrangler login
   ```
2. Create the remote D1 database and update `database_id` in `wrangler.jsonc`:
   ```bash
   npx wrangler d1 create finledger-db
   ```
3. Store API keys strictly as encrypted Cloudflare Worker **Secrets** (never in `wrangler.jsonc`, `.env`, or plaintext dashboard `vars`):
   ```bash
   npx wrangler secret put GEMINI_API_KEY
   ```
4. Apply D1 migrations remotely and deploy:
   ```bash
   npm run db:migrate:remote
   npm run deploy
   ```

---

## Installing on Your Phone (PWA)

- **Android (Chrome)**: Open your deployed `*.workers.dev` URL, tap `⋮`, and choose **Install app** / **Add to Home screen**.
- **iPhone (Safari)**: Open the URL in Safari, tap **Share**, and choose **Add to Home Screen**.

## Emergency Password Reset

If you ever lose both your password and saved Recovery Code, set a temporary reset key via Wrangler:

```bash
npx wrangler secret put EMERGENCY_RESET_KEY
```

Open **Forgot password?** on the login screen, enter that key in the Recovery Code field, set a new password, and delete the temporary secret afterward:

```bash
npx wrangler secret delete EMERGENCY_RESET_KEY
```
