import { getSupabaseServer, isSupabaseConfigured } from "@/lib/supabaseServer";
import { noStoreJson } from "@/lib/apiHelpers";
import { getRazorpayConfig } from "@/lib/razorpay";

export const dynamic = "force-dynamic";

export async function GET() {
  const hasSupabaseUrl = Boolean(process.env.SUPABASE_URL?.trim());
  const hasServiceKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  const hasAdminSecret = Boolean(process.env.ADMIN_SECRET?.trim());
  const razorpay = getRazorpayConfig();

  let dbConnected = false;
  let dbError: string | null = null;
  let latencyMs: number | null = null;
  const tables = {
    app_users: 0,
    snapshots: 0,
    activity_logs: 0,
    pro_licenses: 0,
  };

  const supabase = getSupabaseServer();
  if (supabase && isSupabaseConfigured()) {
    const start = Date.now();
    try {
      const [uRes, sRes, lRes, kRes] = await Promise.all([
        supabase.from("app_users").select("id", { count: "exact", head: true }),
        supabase.from("snapshots").select("id", { count: "exact", head: true }),
        supabase.from("activity_logs").select("id", { count: "exact", head: true }),
        supabase.from("pro_licenses").select("key_code", { count: "exact", head: true }),
      ]);
      latencyMs = Date.now() - start;

      const firstErr = uRes.error || sRes.error || lRes.error || kRes.error;
      if (!firstErr) {
        dbConnected = true;
        tables.app_users = uRes.count ?? 0;
        tables.snapshots = sRes.count ?? 0;
        tables.activity_logs = lRes.count ?? 0;
        tables.pro_licenses = kRes.count ?? 0;
      } else {
        dbError = firstErr.message;
      }
    } catch (err) {
      latencyMs = Date.now() - start;
      dbError = err instanceof Error ? err.message : "Database check failed";
    }
  }

  const ok = hasSupabaseUrl && hasServiceKey && hasAdminSecret && dbConnected;

  return noStoreJson(
    {
      ok,
      status: ok ? "healthy" : "degraded",
      storageMode: dbConnected ? "Supabase Cloud" : "Local Fallback",
      env: {
        supabaseUrl: hasSupabaseUrl,
        supabaseServiceKey: hasServiceKey,
        adminSecret: hasAdminSecret,
        razorpayConfigured: razorpay.configured,
        razorpayMode: razorpay.mode,
        razorpayWebhook: razorpay.webhookConfigured,
      },
      razorpay: {
        configured: razorpay.configured,
        mode: razorpay.mode,
        webhookConfigured: razorpay.webhookConfigured,
      },
      database: {
        connected: dbConnected,
        latencyMs,
        error: dbError,
        tables,
      },
      timestamp: new Date().toISOString(),
    },
    ok ? 200 : 503
  );
}
