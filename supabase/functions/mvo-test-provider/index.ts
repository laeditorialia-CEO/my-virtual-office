import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
const secretKeys = secretKeysRaw ? JSON.parse(secretKeysRaw) : {};
const serviceKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl || !serviceKey) throw new Error("Missing server-managed Supabase credentials");

const admin = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
});
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const defaults: Record<string,string> = {
  gemini: "gemini-3.6-flash",
  groq: "openai/gpt-oss-20b",
  cloudflare: "@cf/meta/llama-3.1-8b-instruct",
};
const endpoints: Record<string,string> = {
  groq: "https://api.groq.com/openai/v1",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({ ok:false, error:"method_not_allowed" }, { status:405, headers:cors });

  const auth = req.headers.get("Authorization") || "";
  const token = auth.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return Response.json({ ok:false, error:"Inicia sesión en My Virtual Office." }, { status:401, headers:cors });

  const { data:userData, error:userError } = await admin.auth.getUser(token);
  const user = userData?.user;
  if (userError || !user) return Response.json({ ok:false, error:"La sesión no es válida. Vuelve a iniciar sesión." }, { status:401, headers:cors });

  let body: Record<string,unknown>;
  try { body = await req.json(); } catch { return Response.json({ok:false,error:"invalid_json"},{status:400,headers:cors}); }
  const provider = String(body.provider || "").toLowerCase();
  if (!["gemini", "groq", "cloudflare"].includes(provider) || !Object.hasOwn(defaults, provider)) return Response.json({ok:false,error:"Proveedor no admitido."},{status:400,headers:cors});

  const { data:key, error:keyError } = await admin.rpc("get_mvo_provider_key", {
    p_owner_id:user.id, p_provider:provider
  });
  if (keyError || typeof key !== "string" || !key) {
    return Response.json({ok:false,error:"Guarda primero la clave API de "+provider+"."},{status:400,headers:cors});
  }

  let model = defaults[provider];
  let cloudflare: {accountId:string;apiToken:string}|null = null;
  if (provider === "cloudflare") {
    try {
      cloudflare = JSON.parse(key);
      if (!/^[a-f0-9]{32}$/i.test(cloudflare?.accountId || "") || typeof cloudflare?.apiToken !== "string" || cloudflare.apiToken.length < 20) throw new Error("invalid");
    } catch { return Response.json({ok:false,error:"Las credenciales de Cloudflare guardadas no tienen un formato válido."},{status:200,headers:cors}); }
  }
  try {
    let response: Response;
    if (provider === "gemini") {
      response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+encodeURIComponent(model)+":generateContent", {
        method:"POST",
        headers:{"x-goog-api-key":key,"Content-Type":"application/json"},
        body:JSON.stringify({contents:[{role:"user",parts:[{text:"Responde únicamente OK."}]}],generationConfig:{maxOutputTokens:8,temperature:0}}),
        signal:AbortSignal.timeout(25000)
      });
    } else if (provider === "cloudflare" && cloudflare) {
      response = await fetch("https://api.cloudflare.com/client/v4/accounts/"+cloudflare.accountId+"/ai/run/"+encodeURI(model), {
        method:"POST",
        headers:{"Authorization":"Bearer "+cloudflare.apiToken,"Content-Type":"application/json"},
        body:JSON.stringify({prompt:"Responde únicamente OK."}),
        signal:AbortSignal.timeout(25000)
      });
    } else {
      response = await fetch(endpoints[provider]+"/chat/completions", {
        method:"POST",
        headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},
        body:JSON.stringify({model,messages:[{role:"user",content:"Responde únicamente OK."}],max_tokens:8,temperature:0}),
        signal:AbortSignal.timeout(25000)
      });
    }
    const result = await response.json().catch(()=>({}));
    if (!response.ok) {
      const status = response.status;
      const message = status===401 || status===403 ? "La API ha rechazado la clave (HTTP "+status+")."
        : status===429 ? "La API ha limitado temporalmente las solicitudes (HTTP 429)."
        : status===402 ? "La cuenta del proveedor no tiene crédito disponible."
        : "El proveedor ha rechazado la prueba (HTTP "+status+").";
      return Response.json({ok:false,error:message},{status:200,headers:cors});
    }
    const answer = provider==="gemini"
      ? (result?.candidates?.[0]?.content?.parts || []).map((p:any)=>typeof p.text==="string"?p.text:"").join("")
      : provider==="cloudflare" ? result?.result?.response : result?.choices?.[0]?.message?.content;
    if (typeof answer!=="string" || !answer.trim()) return Response.json({ok:false,error:"La API respondió, pero no devolvió texto."},{status:200,headers:cors});
    return Response.json({ok:true,provider,model,message:"Conexión verificada."},{headers:cors});
  } catch (_error) {
    return Response.json({ok:false,error:"No se pudo alcanzar la API del proveedor. Comprueba la conexión e inténtalo de nuevo."},{status:200,headers:cors});
  }
});
