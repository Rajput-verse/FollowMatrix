import { NextRequest } from "next/server";
import { getSupabaseServer } from "@/lib/supabaseServer";
import {
  clearDemoAuditData,
  clearLocalLogs,
  deleteLocalSnapshot,
  deleteLocalUser,
  readLocalAuditDb,
  writeLocalAuditDb,
} from "@/lib/localAuditStore";
import { noStoreJson, requireAdmin } from "@/lib/apiHelpers";
import { isUuid } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  const body = await req.json().catch(() => ({}));
  const userId = String(body?.userId || "").trim();
  const plan = body?.plan === "pro" ? "pro" : body?.plan === "free" ? "free" : null;

  if (!userId || !isUuid(userId)) {
    return noStoreJson({ error: "Valid userId is required." }, 400);
  }
  if (!plan) {
    return noStoreJson({ error: 'plan must be "free" or "pro".' }, 400);
  }

  const supabase = getSupabaseServer();
  if (supabase) {
    const { error } = await supabase
      .from("app_users")
      .update({ plan })
      .eq("id", userId);
    if (error) {
      return noStoreJson({ error: error.message }, 500);
    }
  }

  const db = readLocalAuditDb();
  if (db.users[userId]) {
    db.users[userId].plan = plan;
    writeLocalAuditDb(db);
  }

  return noStoreJson({ ok: true, userId, plan });
}

export async function DELETE(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  const body = await req.json().catch(() => ({}));
  const action = typeof body?.action === "string" ? body.action : "";
  const supabase = getSupabaseServer();

  // 1. Clear demo data (krish_personal / demo_scan)
  if (action === "clear_demo") {
    clearDemoAuditData();
    if (supabase) {
      const [uErr, sErr, lErr] = await Promise.all([
        supabase.from("app_users").delete().eq("ig_username", "krish_personal"),
        supabase.from("snapshots").delete().eq("account_username", "krish_personal"),
        supabase
          .from("activity_logs")
          .delete()
          .or("event_type.eq.demo_scan,ig_username.eq.krish_personal"),
      ]);
      const err = uErr.error || sErr.error || lErr.error;
      if (err) return noStoreJson({ error: err.message }, 500);
    }
    return noStoreJson({ ok: true, cleared: "demo" });
  }

  // 2. Clear all activity logs
  if (action === "clear_logs") {
    clearLocalLogs();
    if (supabase) {
      const { error } = await supabase
        .from("activity_logs")
        .delete()
        .neq("id", "00000000-0000-0000-0000-000000000000");
      if (error) return noStoreJson({ error: error.message }, 500);
    }
    return noStoreJson({ ok: true, cleared: "logs" });
  }

  // 3. Delete a single snapshot
  if (typeof body?.snapshotId === "string" && body.snapshotId.trim()) {
    const snapshotId = body.snapshotId.trim();
    if (supabase && isUuid(snapshotId)) {
      const { error } = await supabase
        .from("snapshots")
        .delete()
        .eq("id", snapshotId);
      if (error) return noStoreJson({ error: error.message }, 500);
    }
    deleteLocalSnapshot(snapshotId);
    return noStoreJson({ ok: true, deletedSnapshot: snapshotId });
  }

  // 4. Delete a user + all their snapshots & logs
  const userId = String(body?.userId || "").trim();
  if (!userId || !isUuid(userId)) {
    return noStoreJson(
      { error: "Provide a valid userId, snapshotId, or action." },
      400
    );
  }

  if (supabase) {
    const [sErr, lErr, uErr] = await Promise.all([
      supabase.from("snapshots").delete().eq("user_id", userId),
      supabase.from("activity_logs").delete().eq("user_id", userId),
      supabase.from("app_users").delete().eq("id", userId),
    ]);
    const err = sErr.error || lErr.error || uErr.error;
    if (err) return noStoreJson({ error: err.message }, 500);
  }

  deleteLocalUser(userId);
  return noStoreJson({ ok: true, deletedUser: userId });
}
