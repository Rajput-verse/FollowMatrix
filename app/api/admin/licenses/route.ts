import { NextRequest } from "next/server";
import { nanoid } from "nanoid";
import { getSupabaseServer } from "@/lib/supabaseServer";
import {
  clearDemoAuditData,
  deleteLocalLicense,
  readLocalAuditDb,
  writeLocalAuditDb,
} from "@/lib/localAuditStore";
import { noStoreJson, requireAdmin } from "@/lib/apiHelpers";

export const dynamic = "force-dynamic";

const ALLOWED_TIERS = new Set(["1w", "1m", "3m", "6m", "lifetime", "demo"]);

export async function GET(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  const supabase = getSupabaseServer();
  if (supabase) {
    const { data, error } = await supabase
      .from("pro_licenses")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (!error && data) {
      return noStoreJson({ ok: true, licenses: data });
    }
  }

  const localDb = readLocalAuditDb();
  return noStoreJson({
    ok: true,
    licenses: Object.values(localDb.licenses).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    ),
  });
}

export async function POST(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  const body = await req.json().catch(() => ({}));
  const action = body?.action;
  const supabase = getSupabaseServer();

  // Backwards-compatible helpers
  if (action === "clear_demo") {
    clearDemoAuditData();
    if (supabase) {
      await supabase.from("app_users").delete().eq("ig_username", "krish_personal");
      await supabase
        .from("snapshots")
        .delete()
        .eq("account_username", "krish_personal");
      await supabase
        .from("activity_logs")
        .delete()
        .or("event_type.eq.demo_scan,ig_username.eq.krish_personal");
    }
    return noStoreJson({ ok: true });
  }

  if (action === "toggle") {
    const keyCode = String(body?.keyCode || "").trim().toUpperCase();
    const active = Boolean(body?.active);
    if (!keyCode) {
      return noStoreJson({ error: "keyCode is required." }, 400);
    }
    if (supabase) {
      const { error } = await supabase
        .from("pro_licenses")
        .update({ active })
        .eq("key_code", keyCode);
      if (error) {
        return noStoreJson({ error: error.message }, 500);
      }
    }
    const db = readLocalAuditDb();
    if (db.licenses[keyCode]) {
      db.licenses[keyCode].active = active;
      writeLocalAuditDb(db);
    }
    return noStoreJson({ ok: true, keyCode, active });
  }

  const rawCustom =
    typeof body?.keyCode === "string"
      ? body.keyCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "")
      : "";
  const keyCode =
    rawCustom || `FM-PRO-${nanoid(6).toUpperCase().replace(/[^A-Z0-9]/g, "X")}`;

  if (keyCode.length < 6 || keyCode.length > 40) {
    return noStoreJson(
      { error: "Key code must be between 6 and 40 characters." },
      400
    );
  }

  const planTier = ALLOWED_TIERS.has(body?.planTier) ? body.planTier : "1m";
  const maxUses = Math.min(Math.max(Number(body?.maxUses) || 1, 1), 999999);
  const expiresDays = Number(body?.expiresDays) || 0;
  const expiresAt =
    expiresDays > 0
      ? new Date(Date.now() + expiresDays * 24 * 60 * 60 * 1000).toISOString()
      : null;
  const notes = typeof body?.notes === "string" ? body.notes.trim().slice(0, 140) : "";

  const newLic = {
    key_code: keyCode,
    plan_tier: planTier,
    max_uses: maxUses,
    used_count: 0,
    active: true,
    expires_at: expiresAt,
    notes,
    created_at: new Date().toISOString(),
  };

  if (supabase) {
    const { error } = await supabase.from("pro_licenses").insert({
      key_code: keyCode,
      plan_tier: planTier,
      max_uses: maxUses,
      active: true,
      expires_at: expiresAt,
      notes,
    });
    if (error) {
      const isDuplicate =
        error.code === "23505" || /duplicate key/i.test(error.message || "");
      return noStoreJson(
        { error: isDuplicate ? `Key "${keyCode}" already exists.` : error.message },
        isDuplicate ? 409 : 500
      );
    }
  }

  const db = readLocalAuditDb();
  if (!supabase && db.licenses[keyCode]) {
    return noStoreJson({ error: `Key "${keyCode}" already exists.` }, 409);
  }
  db.licenses[keyCode] = newLic;
  writeLocalAuditDb(db);

  return noStoreJson({ ok: true, license: newLic }, 201);
}

export async function PATCH(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  const body = await req.json().catch(() => ({}));
  const supabase = getSupabaseServer();

  // Backwards-compatible user plan toggle
  if (body?.userId) {
    const userId = String(body.userId).trim();
    const plan = body?.plan === "pro" ? "pro" : "free";
    if (supabase) {
      const { error } = await supabase
        .from("app_users")
        .update({ plan })
        .eq("id", userId);
      if (error) return noStoreJson({ error: error.message }, 500);
    }
    const db = readLocalAuditDb();
    if (db.users[userId]) {
      db.users[userId].plan = plan;
      writeLocalAuditDb(db);
    }
    return noStoreJson({ ok: true, userId, plan });
  }

  const keyCode = String(body?.keyCode || "").trim().toUpperCase();
  if (!keyCode) {
    return noStoreJson({ error: "keyCode is required." }, 400);
  }

  const patch: Record<string, unknown> = {};
  if (typeof body?.active === "boolean") patch.active = body.active;
  if (typeof body?.maxUses === "number" && body.maxUses >= 1) {
    patch.max_uses = Math.min(Math.floor(body.maxUses), 999999);
  }
  if (typeof body?.notes === "string") {
    patch.notes = body.notes.trim().slice(0, 140);
  }

  if (Object.keys(patch).length === 0) {
    return noStoreJson({ error: "No valid fields to update." }, 400);
  }

  if (supabase) {
    const { error } = await supabase
      .from("pro_licenses")
      .update(patch)
      .eq("key_code", keyCode);
    if (error) {
      return noStoreJson({ error: error.message }, 500);
    }
  }

  const db = readLocalAuditDb();
  if (db.licenses[keyCode]) {
    db.licenses[keyCode] = { ...db.licenses[keyCode], ...patch };
    writeLocalAuditDb(db);
  }

  return noStoreJson({ ok: true, keyCode, updated: patch });
}

export async function DELETE(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const body = await req.json().catch(() => ({}));
  const keyCode = String(
    url.searchParams.get("keyCode") || body?.keyCode || ""
  )
    .trim()
    .toUpperCase();

  if (!keyCode) {
    return noStoreJson({ error: "keyCode is required." }, 400);
  }
  if (keyCode === "FM-PRO-2026") {
    return noStoreJson(
      { error: "Built-in demo key FM-PRO-2026 cannot be deleted (use Revoke instead)." },
      400
    );
  }

  const supabase = getSupabaseServer();
  if (supabase) {
    const { error } = await supabase
      .from("pro_licenses")
      .delete()
      .eq("key_code", keyCode);
    if (error) {
      return noStoreJson({ error: error.message }, 500);
    }
  }

  deleteLocalLicense(keyCode);
  return noStoreJson({ ok: true, deleted: keyCode });
}
