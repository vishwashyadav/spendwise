# Spendwise — Cloudflare Pages Setup & Deployment Guide

This guide documents how to create a new Cloudflare Pages deployment of Spendwise with the same architecture and configuration as the existing application.

It covers the public React/Vite application, Cloudflare Pages Functions, GitHub OAuth sign-in, private GitHub data storage, and the optional OpenAI-powered insights and AI Agent.

> **Security:** This repository contains the public application code. Personal expenditure data and all API credentials must remain in private repositories or Cloudflare environment secrets. Never commit tokens, OAuth client secrets, session secrets, or OpenAI keys.

## 1. Architecture overview

| Component | Purpose |
|---|---|
| GitHub repository `vishwashyadav/spendwise` | Public frontend source and Cloudflare Pages Functions |
| Cloudflare Pages | Builds and hosts the frontend and runs the server-side Functions |
| GitHub OAuth App | Authenticates the permitted GitHub account |
| Private repository `vishwashyadav/spendwise-data` | Stores personal data in `data/spendwise.json` |
| Fine-grained GitHub Personal Access Token | Allows Pages Functions to read/write only the private data repository |
| OpenAI API | Optional AI spending insights and read-only Spendwise Agent |

The browser calls same-origin endpoints such as `/api/data`, `/api/insights`, and `/api/agent`. The Pages Functions authenticate the session and access GitHub/OpenAI server-side. The private data token and OpenAI key must never be exposed to browser code.

## 2. Prerequisites

Before creating the Pages project, have:

- A GitHub account with access to the Spendwise source repository.
- A Cloudflare account.
- A private GitHub repository for the expenditure data.
- A GitHub OAuth App.
- An OpenAI API key if AI features are required.
- A production domain, if using a custom domain.

## 3. Prepare the private data repository

1. In GitHub, create a repository named `spendwise-data`.
2. Set repository visibility to **Private**.
3. Create the directory `data` and the file `data/spendwise.json`.
4. Initialize it with this valid JSON:

```json
{
  "transactions": [],
  "rules": {},
  "categoryMappings": [],
  "expenseGroups": [],
  "categories": [],
  "subcategories": {},
  "schemaVersion": 1
}
```

The application writes the current Spendwise data payload to this file. Keep this repository private. Do not place the data file in the public `spendwise` source repository.

## 4. Create the GitHub fine-grained token

This token is used by server-side Pages Functions to access the private data repository.

1. Open GitHub → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens**.
2. Select **Generate new token**.
3. Give it a descriptive name, such as `Spendwise Cloudflare Pages`.
4. Set the resource owner to the owner of the private data repository.
5. Under repository access, choose **Only select repositories** and select `spendwise-data`.
6. Under repository permissions, grant **Contents: Read and write**. No other repository permissions are required by the current data API.
7. Generate the token and copy it once.
8. Store it as the Cloudflare secret `GITHUB_DATA_TOKEN` in the next section.

Do not add this token to GitHub source code, Vite variables, frontend settings, or a committed `.env` file.

## 5. Create the GitHub OAuth App

1. Open GitHub → **Settings** → **Developer settings** → **OAuth Apps**.
2. Select **New OAuth App**.
3. Set the application name to `Spendwise` (or a name identifying this deployment).
4. Set **Homepage URL** to the canonical production URL, for example:

   `https://YOUR-PRODUCTION-DOMAIN`

5. Set **Authorization callback URL** to:

   `https://YOUR-PRODUCTION-DOMAIN/api/auth/callback`

6. Register the app and note its **Client ID**.
7. Generate a **Client Secret** and keep it private.

The current login Function requests the `read:user` scope and builds the callback URL from the origin receiving the login request. The callback URL registered in GitHub must therefore match the domain used for that sign-in flow.

### Important: Preview deployment OAuth

Cloudflare Preview deployments use a different hostname from Production. GitHub OAuth Apps require the callback URL to match the registered callback URL. A Production OAuth App configured only with the Production callback URL should not be assumed to support arbitrary Preview URLs.

For a reliable setup:
- Use the Production domain for real sign-in and production data.
- For Preview sign-in testing, use a separate OAuth App configured with the stable Preview hostname/callback URL and set its Client ID and Client Secret in the **Preview** environment.
- If a stable Preview hostname is not configured, test preview builds without relying on OAuth, or use Production for authenticated end-to-end testing.

Do not solve a callback mismatch by exposing credentials or weakening the session checks.

## 6. Create the Cloudflare Pages project

1. Sign in to the Cloudflare dashboard.
2. Open **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Authorize Cloudflare to access GitHub if prompted.
4. Select the repository `vishwashyadav/spendwise`.
5. Configure the build:

| Setting | Value |
|---|---|
| Project name | `spendwise` (or your chosen Pages project name) |
| Production branch | `main` |
| Framework preset | `Vite` (if offered) |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Root directory | `/` (repository root) |

6. Save and start the first deployment.

The `functions/api` directory is at the repository root. Cloudflare Pages detects these files as Pages Functions automatically; do not move them into the Vite source directory or configure them as browser-side API code.

## 7. Configure environment variables and secrets

Open the Pages project → **Settings** → **Variables and Secrets** (the dashboard wording may vary). Add the following to the correct environment.

| Name | Value / purpose | Secret? |
|---|---|---|
| `GITHUB_CLIENT_ID` | Client ID from the GitHub OAuth App | No |
| `GITHUB_CLIENT_SECRET` | Client secret from the GitHub OAuth App | **Yes** |
| `GITHUB_ALLOWED_USER` | `vishwashyadav` for the existing single-account deployment | No |
| `GITHUB_DATA_REPO` | `vishwashyadav/spendwise-data` | No |
| `GITHUB_DATA_TOKEN` | Fine-grained token restricted to the private data repository, Contents read/write | **Yes** |
| `SESSION_SECRET` | Long, random secret used to encrypt/authenticate the session payload | **Yes** |
| `OPENAI_API_KEY` | OpenAI API key for AI Insights and the AI Agent | **Yes; optional if AI is not used** |

Generate a strong session secret locally, for example:

```bash
openssl rand -base64 48
```

Copy the generated value into Cloudflare as `SESSION_SECRET`. Do not commit it or share it in chat, logs, screenshots, or source control.

### Production and Preview scopes

Cloudflare Pages separates **Production** and **Preview** environment settings. Configure the required variables for each environment where the corresponding feature is expected to work.

- **Production:** Use the Production OAuth App credentials, production allowed GitHub username, private data repository/token, and a unique strong session secret.
- **Preview:** Add the required variables explicitly. Use Preview-specific OAuth credentials if authenticating on a stable Preview hostname. Do not assume Production variables or OAuth callback configuration automatically make arbitrary Preview URLs work.
- Keep `GITHUB_DATA_TOKEN` and `SESSION_SECRET` marked as secrets in both environments.
- Use a separate session secret for Preview. Consider a separate test data repository/token if Preview testing could modify real expenditure data.
- Add `OPENAI_API_KEY` only if the AI endpoints should be enabled in that environment.

Never prefix these secrets with `VITE_`. Vite-prefixed variables are intended for client-side exposure and are not appropriate for credentials.

## 8. Add the production custom domain

1. Open the Pages project → **Custom domains**.
2. Select **Set up a custom domain**.
3. Enter the domain or subdomain you want to use.
4. Follow Cloudflare's DNS instructions. If the domain is managed by Cloudflare, the required DNS record may be configured automatically.
5. Wait until Cloudflare reports the domain as active and HTTPS is available.
6. Update the GitHub OAuth App Homepage URL and callback URL to the final canonical domain:

   - Homepage: `https://YOUR-PRODUCTION-DOMAIN`
   - Callback: `https://YOUR-PRODUCTION-DOMAIN/api/auth/callback`

Use the same canonical host consistently. If you change the production domain later, update the OAuth callback URL too.

## 9. Deployments and branch workflow

With Git integration enabled:

- Commits and merges to `main` trigger Production deployments.
- Pull requests and non-production branches trigger Preview deployments (subject to the Pages project configuration).
- A Preview deployment is separate from Production; verify the Preview URL before merging.
- After changing Pages environment variables/secrets, trigger a new deployment so the Functions run with the updated configuration.

Recommended workflow:

1. Create a feature branch in GitHub.
2. Make changes and open a pull request against `main`.
3. Wait for the Cloudflare Preview deployment.
4. Test the UI and relevant API flows. For authenticated tests, use the configured stable OAuth callback arrangement.
5. Fix any failed build or runtime issue.
6. Merge the pull request only after the required checks pass.
7. Confirm the Production deployment completes and test the production URL.

## 10. Post-deployment verification checklist

Run through these checks after the first deployment and after major configuration changes.

- [ ] Pages deployment reports **Success**.
- [ ] The production URL loads over HTTPS.
- [ ] GitHub sign-in redirects to GitHub and returns to the application.
- [ ] An allowed GitHub account can sign in.
- [ ] An unapproved GitHub account is rejected.
- [ ] The dashboard loads without API errors.
- [ ] `GET /api/me` returns the signed-in user when authenticated.
- [ ] `GET /api/data` loads the private data file.
- [ ] A small test transaction can be saved and is written to the private data repository.
- [ ] The same data appears after refreshing or signing in from another device.
- [ ] AI Insights works if `OPENAI_API_KEY` is configured.
- [ ] The AI Agent works if `OPENAI_API_KEY` is configured.
- [ ] No secrets or private transaction data appear in browser source, public repository files, or client-side environment variables.

For a safe first test, use a test data repository and non-sensitive sample transaction, then remove the test record after verifying sync.

## 11. Troubleshooting

| Symptom | What to check |
|---|---|
| Build fails | Confirm build command is `npm run build`, output directory is `dist`, root directory is `/`, and review the Cloudflare build log for the first actual error. |
| Sign-in reports missing Client ID | Confirm `GITHUB_CLIENT_ID` exists in the environment (Production or Preview) for the deployment being tested, then redeploy. |
| GitHub reports redirect URI mismatch | The callback URL in the OAuth App must match the hostname and `/api/auth/callback` used by the current login request. Check Production vs Preview OAuth configuration. |
| Sign-in says account is not authorized | Check that `GITHUB_ALLOWED_USER` exactly matches the intended GitHub login. |
| Session is not retained | Confirm `SESSION_SECRET` exists and is identical across requests in that environment. Use HTTPS and the same host throughout the OAuth flow. |
| Private data cannot be read or saved | Check `GITHUB_DATA_REPO`, confirm `data/spendwise.json` exists, and verify the fine-grained token has access to that exact private repository with Contents read/write. |
| AI Insights or Agent says not configured | Confirm `OPENAI_API_KEY` is present as a server-side secret in the active environment, then redeploy. |
| AI provider returns an error | Check the OpenAI key, API account/project access, billing/usage limits, and the Cloudflare Function response/logs. |
| New secret does not seem active | Verify it was saved to the correct environment and trigger a fresh deployment. |

## 12. Security and operational notes

- Keep the source repository and private data repository separate.
- Keep the private data repository private.
- Restrict the GitHub data token to the one data repository and Contents read/write.
- Rotate the GitHub token, OAuth client secret, OpenAI key, or session secret if exposed.
- When rotating `SESSION_SECRET`, existing sessions become invalid and users will need to sign in again.
- Do not store credentials in source files, README examples, browser local storage, or `VITE_*` variables.
- The current app restricts sign-in to the configured `GITHUB_ALLOWED_USER`; this is an allowlist, not a multi-user account system.
- AI Insights sends aggregate spending summaries to OpenAI. The read-only AI Agent can send transaction-level results needed to answer a question. Review the application README and privacy implications before enabling AI features.
- Back up the private `data/spendwise.json` file and periodically verify that it can be restored.

## 13. Configuration quick reference

**Build**
- Build command: `npm run build`
- Output directory: `dist`
- Production branch: `main`
- Pages Functions: `functions/api/**`

**Required server-side settings**
- `GITHUB_CLIENT_ID`
- `GITHUB_CLIENT_SECRET` (secret)
- `GITHUB_ALLOWED_USER`
- `GITHUB_DATA_REPO`
- `GITHUB_DATA_TOKEN` (secret)
- `SESSION_SECRET` (secret)

**Optional AI setting**
- `OPENAI_API_KEY` (secret)

**GitHub OAuth callback**
- `https://YOUR-PRODUCTION-DOMAIN/api/auth/callback`

---

This guide reflects the current Spendwise repository implementation. Re-check the function code and environment requirements whenever authentication, storage, or deployment architecture changes.
