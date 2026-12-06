# Spendwise

A mobile-friendly personal expenditure tracker built with React + Vite and hosted on Cloudflare Pages.

## Features
- PhonePe CSV import and CSV export
- Manual income and expense entry
- Payee-to-category rules remembered across imports
- Monthly expense trend and category-wise breakdown
- Accounts with invite-only sign-up; each person's data is private to their account
- Data stored in Cloudflare D1, synced across devices


## Expense Groups

Users can select multiple existing transactions and create an Expense Group, or add ungrouped transactions to an existing group. Groups retain the original transaction records and store only their transaction IDs, name, category, optional description and creation timestamp in the private `data/spendwise.json` payload. Group detail views show gross payments, money received and net personal expense. Removing a transaction from a group never deletes the underlying transaction. A transaction can belong to only one group at a time.

## Events (tournaments, functions, trips)

**Events** in the menu lets one person run the money for a group event while everyone else follows along read-only. It is fully separate from personal data: event entries never appear in your transactions, totals or exports.

- **Roles:** the creator is always an admin. Admins add other Spendwise accounts by email as *Admin* (can record money) or *Viewer* (read-only). Permissions are checked on the server for every request.
- **Entries:** Collection (money in), Expense (money out, by category, optionally paid from someone's advance), Advance given (cash handed to a volunteer) and Advance returned.
- **Summary:** collected, spent, cash in hand with the organiser, money still with volunteers, and budget vs actual per category.
- **Upload CSV:** columns `Date, Type, Amount, Category, Party, Holder, Note` (a template is downloadable in the dialog). Any viewer can export entries to CSV.
- **Activity log:** every change is recorded and visible to all members.
- **Public link:** admins can turn on a read-only link (`/?event=TOKEN`) for people without an account. It hides member emails and can be rotated or turned off.
- **Close event:** locks entries until an admin reopens it. Only the creator can delete an event.

Tables (`events`, `event_members`, `event_entries`, `event_budget_lines`, `event_audit`) are created automatically (schema v3); existing tables are not changed.

## AI spending insights

The **Ask AI** page can generate an on-demand spending report through a Cloudflare Pages Function at `/api/insights`. It sends only aggregated totals, month buckets and category summaries to the OpenAI API; it does not send transaction descriptions, payee names or raw transaction rows. The endpoint requires a signed-in account with Ask AI enabled and the server-side `OPENAI_API_KEY` secret. AI observations are informational and are not financial advice.

## Architecture
- React + Vite frontend and Cloudflare Pages Functions (`functions/api`), hosted on Cloudflare Pages.
- Data lives in **Cloudflare D1** (SQLite). Every row carries a `user_id`, and every query is scoped to the signed-in user.
- Accounts use email + password (PBKDF2-SHA256 via Web Crypto) with an encrypted, HttpOnly session cookie. Sign-up is **invite-only**.
- Tables are created automatically on first use (`functions/api/_schema.js`); no manual SQL is needed.
- Saves send only what changed (`PATCH /api/data`), which keeps each request inside the Workers Free CPU limit.

## Deploy to Cloudflare Pages
Build command `npm run build`, output directory `dist`.

1. Create a D1 database (e.g. `spendwise-db`).
2. In the Pages project: **Settings → Bindings → Add → D1 database**, variable name `DB`.
3. In **Settings → Variables and Secrets** add:
   - `SESSION_SECRET` — long random secret (secret).
   - `ADMIN_SETUP_CODE` — used once to create the first (admin) account (secret).
   - `OPENAI_API_KEY` — optional, for Ask AI (secret).
   - `PASSWORD_ITERATIONS` — optional. Defaults to 30000 to fit the Workers Free 10 ms CPU limit; set `100000` on Workers Paid. Existing hashes upgrade at each user's next sign-in.
4. Redeploy, open the app and create the admin account with `ADMIN_SETUP_CODE`.
5. Invite people from **Account → Invites**. Each code works once and expires after 14 days.

Forgotten passwords: the admin resets them in **Account → People**, which shows a one-time temporary password. The user is asked to pick a new one after signing in.

Ask AI is on for the admin only. The admin can switch it on per person in **Account → People**.

### Moving data from the old GitHub data repo
While `GITHUB_DATA_TOKEN` (and optionally `GITHUB_DATA_REPO`) are still set, the admin can use **Account → Move data from GitHub**. It copies `data/spendwise.json` into the admin's account and shows a check table (counts and totals) comparing the file with what is now stored. Re-running it only adds rows that are missing. When you're happy, remove `GITHUB_DATA_TOKEN`; the GitHub OAuth variables (`GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_ALLOWED_USER`) are no longer used.

## Tests
- `npm test` — unit tests.
- `npx playwright test` — UI tests with mocked APIs.
- `npm run build && npm run test:api` — API tests against a local D1 through `wrangler pages dev` (sign-up, invites, per-user isolation, admin-only access, throttling, password reset) and event mode (roles, read-only viewers, public link, isolation from personal data).


## Spendwise AI Agent (Milestone 1)

The AI Agent is available from the **Ask AI** navigation item, alongside the on-demand spending report. It uses the server-side Cloudflare Pages Function at `/api/agent`, the existing authenticated Spendwise session, and the existing private GitHub data repository. It reads the signed-in user's data from D1 and requires `OPENAI_API_KEY`.

The first milestone is intentionally read-only. The agent uses OpenAI Responses API tool calling with five deterministic server-side tools:

- `get_spending_summary`: personal expenses, personal income and net cash flow, with reimbursements excluded from earned income.
- `search_transactions`: search transactions by text, month and type.
- `get_category_breakdown`: category totals using net expense-group costs.
- `get_monthly_trend`: month-by-month personal spending and income.
- `list_expense_groups`: group payment, reimbursement and net-cost totals.

The browser sends the user's question and a short conversation history. The server authenticates the session, loads that user's data from D1, executes only the tools selected by the model, and returns the answer plus the names of tools used. The OpenAI key never reaches the browser. Transaction-level results needed to answer a question are sent to OpenAI; avoid asking questions that expose information you do not want processed by the AI provider.

No transaction, category, group, budget or other financial record can be changed by this first version. Mutating tools and approval workflows are planned for a later milestone.
