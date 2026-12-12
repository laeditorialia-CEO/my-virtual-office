# My Virtual Office — isolated Cloudflare Workers AI gateway

This Worker is deliberately isolated from the existing web app, Supabase Edge Functions, Gemini and Groq integrations.

## Free-tier deployment

1. In Cloudflare, select the account approved for My Virtual Office.
2. Open **Workers & Pages → Create application → Connect to Git** and authorize the GitHub repository.
3. Select `laeditorialia-CEO/my-virtual-office` and branch `feat/cloudflare-workers-ai-isolated`.
4. Set the project root directory to `cloudflare/mvo-ai-worker`.
5. Use `npx wrangler deploy` as the deploy/build command if the dashboard requests one. The Wrangler configuration binds the native `AI` service.
6. Keep the Worker on the Free plan. Do not enable Paid Workers or any paid add-on.
7. In **Settings → Variables and Secrets**, add a secret named `MVO_WORKER_SECRET` with at least 32 random characters. Never commit its value to GitHub or expose it in the browser.

## API

- `GET /health`: non-sensitive health response.
- `POST /v1/generate`: authenticated model request.

The POST request must contain:
- `x-mvo-timestamp`: current Unix timestamp in seconds.
- `x-mvo-signature`: lowercase or uppercase hex HMAC-SHA256 of `timestamp + "." + rawRequestBody`, using `MVO_WORKER_SECRET`.
- JSON body: `{"system":"...","prompt":"..."}`.

The endpoint accepts only the fixed Llama 3.1 model, limits request size and prompt length, caps output tokens, rejects stale signatures, and does not expose CORS access. It never falls back to or modifies Gemini/Groq.

## Integration gate

Do not change the production `mvo-job-runner` until:
1. the Worker deploys successfully on the Free plan;
2. `GET /health` returns `ok: true`;
3. an authenticated signed prompt returns a non-empty response;
4. an unsigned request returns HTTP 401;
5. the Supabase caller can sign requests without placing the secret in client-side code.

The shared secret must be provisioned independently in Cloudflare and Supabase's server-side secret store. A dashboard authorization for GitHub builds does not provision this runtime secret. No paid automation or browser wallet is required for these steps.

## Rollback

This Worker is a separate service. Roll it back by disabling or deleting only `mvo-ai-gateway`; the existing GitHub Pages site and Supabase providers are unaffected. Do not merge this branch into `main` until the integration gate is passed.
