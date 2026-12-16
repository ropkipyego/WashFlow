import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: { ...cors, "Content-Type": "application/json" } });

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) throw new Error("Authentication required");

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) throw new Error("Invalid or expired session");
    const requesterId = authData.user.id;

    const body = await req.json();
    const { business_id, branch_id, email, full_name, phone, employee_no, role } = body;
    if (!business_id || !branch_id || !email || !full_name || !employee_no || !["admin", "attendant"].includes(role)) {
      throw new Error("Business, branch, email, full name, employee number and an admin/attendant role is required");
    }

    const { data: membership, error: membershipError } = await admin
      .from("business_memberships").select("role")
      .eq("business_id", business_id).eq("user_id", requesterId).maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership || !["owner", "admin"].includes(membership.role)) throw new Error("Only the owner or admin can invite staff");
    if (role === "admin" && membership.role !== "owner") throw new Error("Only the superadmin/owner can create another admin account.");
    if (role === "admin" && membership.role !== "owner") throw new Error("Only the superadmin/owner can create another admin account.");

    const { data: branch, error: branchError } = await admin
      .from("branches").select("id").eq("id", branch_id).eq("business_id", business_id).maybeSingle();
    if (branchError) throw branchError;
    if (!branch) throw new Error("Branch does not belong to this business");

    const { data: existing, error: existingError } = await admin
      .from("employees").select("id").eq("business_id", business_id).eq("employee_no", employee_no).maybeSingle();
    if (existingError) throw existingError;
    if (existing) throw new Error("That employee number is already in use");

    const { data: invite, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { full_name, washflow_business_id: business_id, washflow_role: role },
    });
    if (inviteError) throw inviteError;
    const invitedUserId = invite.user.id;

    const { error: profileError } = await admin.from("profiles")
      .upsert({ id: invitedUserId, full_name, phone: phone || null }, { onConflict: "id" });
    if (profileError) throw profileError;

    const { error: employeeError } = await admin.from("employees").insert({
      business_id, branch_id, profile_id: invitedUserId, employee_no,
      full_name, phone: phone || null, employment_status: "active", pay_type: "monthly", base_pay: 0,
    });
    if (employeeError) throw employeeError;

    const { error: businessMemberError } = await admin.from("business_memberships")
      .insert({ business_id, user_id: invitedUserId, role });
    if (businessMemberError) throw businessMemberError;

    const { error: branchMemberError } = await admin.from("branch_memberships")
      .insert({ business_id, branch_id, user_id: invitedUserId });
    if (branchMemberError) throw branchMemberError;

    return new Response(JSON.stringify({ ok: true, invited_email: email, role, employee_no }), {
      status: 200, headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Unexpected error" }), {
      status: 400, headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});