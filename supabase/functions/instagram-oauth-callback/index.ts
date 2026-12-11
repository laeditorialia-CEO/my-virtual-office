import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SECRET_KEYS = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
const SERVICE_KEY = SECRET_KEYS.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

const REDIRECT_URI = "https://bqmpwkqkvtdjtloqdiub.supabase.co/functions/v1/instagram-oauth-callback";
const OFFICE_URL = "https://laeditorialia-ceo.github.io/my-virtual-office/";
const META_APP_ID = Deno.env.get("META_APP_ID") || Deno.env.get("INSTAGRAM_CLIENT_ID") || "1690105762659674";
const META_APP_SECRET = Deno.env.get("META_APP_SECRET") || Deno.env.get("INSTAGRAM_CLIENT_SECRET") || "";
const CONFIG_ID = Deno.env.get("INSTAGRAM_CONFIG_ID") || "1722041619273423";
const GRAPH_VERSION = "v26.0";
const TARGET_USERNAME = "lapandillademedianoche";
const SCOPES = [
  "instagram_basic",
  "instagram_manage_insights",
  "instagram_content_publish",
  "instagram_manage_comments",
  "instagram_manage_messages",
];
const CORS = {
  "Access-Control-Allow-Origin": "https://laeditorialia-ceo.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Vary": "Origin",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { ...CORS, "Content-Type": "application/json" },
  });
}
function redirectResult(status: string) {
  return Response.redirect(`${OFFICE_URL}?instagram_oauth=${encodeURIComponent(status)}`, 302);
}
async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function start(req: Request) {
  const auth = req.headers.get("Authorization") || "";
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) return json({ ok: false, error: "authentication_required" }, 401);
  const { data: { user }, error } = await admin.auth.getUser(match[1]);
  if (error || !user) return json({ ok: false, error: "invalid_session" }, 401);

  if (!META_APP_ID || !META_APP_SECRET || !CONFIG_ID) {
    return json({
      ok: false,
      error: "meta_unified_login_credentials_missing",
      required_secrets: ["META_APP_ID (or INSTAGRAM_CLIENT_ID)", "META_APP_SECRET (or INSTAGRAM_CLIENT_SECRET)", "INSTAGRAM_CONFIG_ID"],
    }, 503);
  }

  const stateBytes = crypto.getRandomValues(new Uint8Array(32));
  const state = btoa(String.fromCharCode(...stateBytes))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const { error: stateError } = await admin.rpc("create_instagram_oauth_state", {
    p_state_hash: await sha256(state),
    p_owner_id: user.id,
  });
  if (stateError) return json({ ok: false, error: "could_not_create_oauth_state" }, 500);

  const url = new URL(`https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`);
  url.searchParams.set("client_id", META_APP_ID);
  url.searchParams.set("config_id", CONFIG_ID);
  url.searchParams.set("redirect_uri", REDIRECT_URI);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("override_default_response_type", "true");
  url.searchParams.set("state", state);
  return json({ ok: true, authorization_url: url.toString(), expires_in: 600, login_mode: "meta_unified_login" });
}

async function callback(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const providerError = url.searchParams.get("error");
  if (providerError) return redirectResult("authorization_denied");
  if (!code || !state) return redirectResult("invalid_callback");
  if (!META_APP_ID || !META_APP_SECRET) return redirectResult("credentials_missing");

  const stateHash = await sha256(state);
  const { data: ownerId, error: stateError } = await admin.rpc("consume_instagram_oauth_state", {
    p_state_hash: stateHash,
  });
  if (stateError || !ownerId) return redirectResult("state_expired");

  try {
    const tokenUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token`);
    tokenUrl.searchParams.set("client_id", META_APP_ID);
    tokenUrl.searchParams.set("client_secret", META_APP_SECRET);
    tokenUrl.searchParams.set("redirect_uri", REDIRECT_URI);
    tokenUrl.searchParams.set("code", code);
    const exchange = await fetch(tokenUrl, { signal: AbortSignal.timeout(20000) });
    const tokenData = await exchange.json().catch(() => ({}));
    if (!exchange.ok || typeof tokenData.access_token !== "string") {
      console.error("Meta Unified Login code exchange failed", exchange.status);
      return redirectResult("token_exchange_failed");
    }

    const accountsUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/me/assigned_instagram_accounts`);
    accountsUrl.searchParams.set("fields", "id,username");
    accountsUrl.searchParams.set("limit", "100");
    accountsUrl.searchParams.set("access_token", tokenData.access_token);
    const accountsResponse = await fetch(accountsUrl, { signal: AbortSignal.timeout(20000) });
    const accountsData = await accountsResponse.json().catch(() => ({}));
    if (!accountsResponse.ok || !Array.isArray(accountsData.data)) {
      console.error("Meta assigned Instagram accounts lookup failed", accountsResponse.status);
      return redirectResult("instagram_asset_lookup_failed");
    }

    const account = accountsData.data.find((item: any) =>
      String(item.username || "").replace(/^@/, "").toLowerCase() === TARGET_USERNAME
    );
    if (!account?.id || !account?.username) {
      console.error("Target Instagram account is not assigned to this Unified Login configuration");
      return redirectResult("instagram_asset_not_assigned");
    }

    const expiresIn = Number(tokenData.expires_in || 0);
    const expiresAt = expiresIn > 0
      ? new Date(Date.now() + expiresIn * 1000).toISOString()
      : null;

    const { error: saveError } = await admin.rpc("save_instagram_oauth_connection", {
      p_owner_id: ownerId,
      p_instagram_user_id: String(account.id),
      p_username: String(account.username),
      p_access_token: tokenData.access_token,
      p_expires_at: expiresAt,
      p_scopes: SCOPES,
    });
    if (saveError) {
      console.error("Meta Unified Login token storage failed", saveError.message);
      return redirectResult("secure_storage_failed");
    }
    return redirectResult("connected");
  } catch (error) {
    console.error("Meta Unified Login callback failed", error instanceof Error ? error.message : "unknown");
    return redirectResult("callback_failed");
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method === "POST") {
    let body: Record<string, unknown> = {};
    try { body = await req.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
    if (body.action !== "start") return json({ ok: false, error: "unsupported_action" }, 400);
    return await start(req);
  }
  if (req.method === "GET") return await callback(req);
  return json({ ok: false, error: "method_not_allowed" }, 405);
});
