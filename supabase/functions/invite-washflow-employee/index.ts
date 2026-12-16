import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) return reply({ error: "Authentication required" }, 401);
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return reply({ error: "Invalid or expired session" }, 401);
    const actorId = authData.user.id;
    const body = await req.json();
    const business_id = String(body.business_id ?? "");
    const employee_id = String(body.employee_id ?? "");
    const email = String(body.email ?? "").trim().toLowerCase();
    if (!business_id || !employee_id || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return reply({ error: "Select an employee and enter a valid email address." }, 400);
    }
    const { data: membership, error: membershipError } = await admin.from("business_memberships")
      .select("role").eq("business_id", business_id).eq("user_id", actorId).maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership || !["owner", "admin"].includes(membership.role)) return reply({ error: "Only the owner or admin can manage employee accounts." }, 403);
    const { data: employee, error: employeeError } = await admin.from("employees")
      .select("id,business_id,branch_id,profile_id,full_name,phone,employee_no,intended_role,employment_status,account_status")
      .eq("id", employee_id).eq("business_id", business_id).maybeSingle();
    if (employeeError) throw employeeError;
    if (!employee) return reply({ error: "Employee record not found." }, 404);
    const targetRole = employee.intended_role || "attendant";
    if (targetRole === "admin" && membership.role !== "owner") return reply({ error: "Only the superadmin can activate an Admin login." }, 403);
    if (employee.employment_status !== "active") return reply({ error: "Restore this employee before activating their login." }, 409);
    if (employee.profile_id) return reply({ error: "This employee is already linked to a login. Use Refresh status or account recovery instead." }, 409);

    const { data: duplicate, error: duplicateError } = await admin.from("employees").select("id")
      .eq("business_id", business_id).ilike("email", email).neq("id", employee_id).maybeSingle();
    if (duplicateError) throw duplicateError;
    if (duplicate) return reply({ error: "That email is already assigned to another employee in this business." }, 409);

    const redirectTo = Deno.env.get("WASHFLOW_APP_URL") || "https://washflow-web.vercel.app";
    const { data: invite, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo,
      data: { full_name: employee.full_name, washflow_business_id: business_id, washflow_role: targetRole },
    });
    if (inviteError) {
      const message = inviteError.message || "Supabase could not send the invitation.";
      if (/already registered|already been registered|user already exists/i.test(message)) {
        return reply({ error: "This email already has a Supabase account. Use a unique email for this employee or add a secure existing-account linking workflow." }, 409);
      }
      if (/rate limit|email rate|too many requests/i.test(message)) {
        return reply({ error: "Supabase Auth is rate-limiting invitation emails. Wait before retrying and check the Auth email provider limits." }, 429);
      }
      return reply({ error: "Supabase could not send the invitation: " + message }, 502);
    }
    const invitedUserId = invite.user.id;
    const { error: profileError } = await admin.from("profiles").upsert({
      id: invitedUserId, full_name: employee.full_name, phone: employee.phone || null,
    }, { onConflict: "id" });
    if (profileError) throw profileError;
    const { error: memberError } = await admin.from("business_memberships").insert({
      business_id, user_id: invitedUserId, role: targetRole, created_by: actorId,
    });
    if (memberError) throw memberError;
    const { error: branchMemberError } = await admin.from("branch_memberships").insert({
      business_id, branch_id: employee.branch_id, user_id: invitedUserId,
    });
    if (branchMemberError) throw branchMemberError;
    const { error: updateError } = await admin.from("employees").update({
      profile_id: invitedUserId, email, account_status: "invitation_pending",
    }).eq("id", employee_id).is("profile_id", null);
    if (updateError) throw updateError;
    return reply({ ok: true, employee_id, invited_email: email, role: targetRole, account_status: "invitation_pending" });
  } catch (error) {
    return reply({ error: error instanceof Error ? error.message : "Employee account invitation failed." }, 400);
  }
});