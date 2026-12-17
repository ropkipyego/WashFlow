import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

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
    const { action, business_id, branch_id, employee_id, full_name, phone, employee_no, role, reason, email, password } = body;
    if (action === "clear_password_change") {
      if (authData.user.app_metadata?.must_change_password !== true) return reply({ ok: true, must_change_password: false });
      const { error: securityError } = await admin.auth.admin.updateUserById(actorId, {
        app_metadata: { ...authData.user.app_metadata, must_change_password: false },
      });
      if (securityError) throw securityError;
      return reply({ ok: true, must_change_password: false });
    }
    if (!business_id || !["create", "create_account", "update", "deactivate", "reactivate", "refresh_account"].includes(action) || (!["create"].includes(action) && !employee_id)) {
      return reply({ error: "A valid employee action and business are required." }, 400);
    }

    const { data: actor, error: actorError } = await admin.from("business_memberships")
      .select("role").eq("business_id", business_id).eq("user_id", actorId).maybeSingle();
    if (actorError) throw actorError;
    if (!actor || !["owner", "admin"].includes(actor.role)) return reply({ error: "Only the owner or admin can manage employees." }, 403);

    if (action === "create") {
      if (!branch_id || !full_name?.trim() || !employee_no?.trim() || !["admin", "attendant"].includes(role) || !email?.trim() || !password) {
        return reply({ error: "Branch, full name, employee number, role, login email and temporary password are required." }, 400);
      }
      if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(String(email).trim()) || String(password).length < 10) {
        return reply({ error: "Enter a valid employee email and a temporary password of at least 10 characters." }, 400);
      }
      if (role === "admin" && actor.role !== "owner") return reply({ error: "Only the superadmin can create an admin employee." }, 403);
      const { data: branch, error: branchError } = await admin.from("branches").select("id")
        .eq("id", branch_id).eq("business_id", business_id).eq("is_active", true).maybeSingle();
      if (branchError) throw branchError;
      if (!branch) return reply({ error: "Choose an active branch belonging to this business." }, 400);
      const { data: duplicate, error: duplicateError } = await admin.from("employees").select("id")
        .eq("business_id", business_id).eq("employee_no", employee_no.trim()).maybeSingle();
      if (duplicateError) throw duplicateError;
      if (duplicate) return reply({ error: "That employee number is already assigned." }, 409);
      const normalizedEmail = String(email).trim().toLowerCase();
      const { data: duplicateEmail, error: duplicateEmailError } = await admin.from("employees").select("id")
        .eq("business_id", business_id).ilike("email", normalizedEmail).maybeSingle();
      if (duplicateEmailError) throw duplicateEmailError;
      if (duplicateEmail) return reply({ error: "That email is already assigned to another employee in this business." }, 409);
      const { data: created, error: createError } = await admin.from("employees").insert({
        business_id, branch_id, profile_id: null, employee_no: employee_no.trim(),
        full_name: full_name.trim(), phone: phone?.trim() || null, email: normalizedEmail,
        employment_status: "active", account_status: "not_created", intended_role: role,
        pay_type: "monthly", base_pay: 0, created_by: actorId,
      }).select("id,full_name,employee_no,account_status").single();
      if (createError) throw createError;
      let newUserId: string | null = null;
      try {
        const { data: authCreated, error: authCreateError } = await admin.auth.admin.createUser({
          email: normalizedEmail, password: String(password), email_confirm: true,
          user_metadata: { full_name: full_name.trim(), washflow_business_id: business_id, washflow_role: role },
          app_metadata: { must_change_password: true },
        });
        if (authCreateError) throw authCreateError;
        newUserId = authCreated.user.id;
        const { error: profileError } = await admin.from("profiles").upsert({
          id: newUserId, full_name: full_name.trim(), phone: phone?.trim() || null,
        }, { onConflict: "id" });
        if (profileError) throw profileError;
        const { error: memberError } = await admin.from("business_memberships").insert({
          business_id, user_id: newUserId, role, created_by: actorId,
        });
        if (memberError) throw memberError;
        const { error: branchMemberError } = await admin.from("branch_memberships").insert({
          business_id, branch_id, user_id: newUserId,
        });
        if (branchMemberError) throw branchMemberError;
        if (role === "attendant") {
          const defaultPinHash = await bcrypt.hash("000000", 12);
          const { error: pinError } = await admin.from("employee_pos_pins").insert({
            employee_id: created.id, pin_hash: defaultPinHash, pin_set_at: new Date().toISOString(),
            failed_attempts: 0, locked_until: null, must_change_pin: true,
          });
          if (pinError) throw pinError;
        }
        const { error: linkError } = await admin.from("employees").update({
          profile_id: newUserId, account_status: "active",
        }).eq("id", created.id).is("profile_id", null);
        if (linkError) throw linkError;
      } catch (provisionError) {
        if (newUserId) await admin.auth.admin.deleteUser(newUserId);
        await admin.from("employees").delete().eq("id", created.id);
        throw provisionError;
      }
      return reply({ ok: true, action, employee: { ...created, email: normalizedEmail, account_status: "active" }, temporary_password_must_be_changed: true, default_pos_pin: role === "attendant" ? "000000" : null });
    }


    const { data: employee, error: employeeError } = await admin.from("employees")
      .select("id,business_id,branch_id,profile_id,employee_no,full_name,phone,employment_status,intended_role")
      .eq("id", employee_id).eq("business_id", business_id).maybeSingle();
    if (employeeError) throw employeeError;
    if (!employee) return reply({ error: "Employee not found." }, 404);

    let targetRole = "attendant";
    if (employee.profile_id) {
      const { data: targetMembership, error: targetMembershipError } = await admin.from("business_memberships")
        .select("role").eq("business_id", business_id).eq("user_id", employee.profile_id).maybeSingle();
      if (targetMembershipError) throw targetMembershipError;
      targetRole = targetMembership?.role ?? "attendant";
    }
    if (targetRole === "owner") return reply({ error: "The superadmin account cannot be changed or deactivated here." }, 403);
    if (actor.role === "admin" && targetRole !== "attendant") return reply({ error: "Admins can manage attendants only. Only the superadmin can change admin accounts." }, 403);
    if (role === "admin" && actor.role !== "owner") return reply({ error: "Only the superadmin can promote an employee to admin." }, 403);
    if (role && !["admin", "attendant"].includes(role)) return reply({ error: "Only admin and attendant roles are supported." }, 400);


    if (action === "create_account") {
      if (!email?.trim() || !password || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(String(email).trim()) || String(password).length < 10) {
        return reply({ error: "Enter a valid login email and a temporary password of at least 10 characters." }, 400);
      }
      if (employee.profile_id) return reply({ error: "This employee already has a login account." }, 409);
      if (employee.employment_status !== "active") return reply({ error: "Restore this employee before creating login access." }, 409);
      if (employee.intended_role === "admin" && actor.role !== "owner") return reply({ error: "Only the superadmin can create an Admin login." }, 403);
      const normalizedEmail = String(email).trim().toLowerCase();
      const { data: duplicateEmail, error: duplicateEmailError } = await admin.from("employees").select("id")
        .eq("business_id", business_id).ilike("email", normalizedEmail).neq("id", employee_id).maybeSingle();
      if (duplicateEmailError) throw duplicateEmailError;
      if (duplicateEmail) return reply({ error: "That email is already assigned to another employee in this business." }, 409);
      let newUserId: string | null = null;
      try {
        const { data: authCreated, error: authCreateError } = await admin.auth.admin.createUser({
          email: normalizedEmail, password: String(password), email_confirm: true,
          user_metadata: { full_name: employee.full_name, washflow_business_id: business_id, washflow_role: employee.intended_role },
          app_metadata: { must_change_password: true },
        });
        if (authCreateError) throw authCreateError;
        newUserId = authCreated.user.id;
        const { error: profileError } = await admin.from("profiles").upsert({ id: newUserId, full_name: employee.full_name, phone: employee.phone || null }, { onConflict: "id" });
        if (profileError) throw profileError;
        const { error: memberError } = await admin.from("business_memberships").insert({ business_id, user_id: newUserId, role: employee.intended_role, created_by: actorId });
        if (memberError) throw memberError;
        const { error: branchError } = await admin.from("branch_memberships").insert({ business_id, branch_id: employee.branch_id, user_id: newUserId });
        if (branchError) throw branchError;
        if (employee.intended_role === "attendant") {
          const defaultPinHash = await bcrypt.hash("000000", 12);
          const { error: pinError } = await admin.from("employee_pos_pins").insert({ employee_id, pin_hash: defaultPinHash, pin_set_at: new Date().toISOString(), failed_attempts: 0, locked_until: null, must_change_pin: true });
          if (pinError) throw pinError;
        }
        const { error: linkError } = await admin.from("employees").update({ profile_id: newUserId, email: normalizedEmail, account_status: "active" }).eq("id", employee_id).is("profile_id", null);
        if (linkError) throw linkError;
      } catch (provisionError) {
        if (newUserId) await admin.auth.admin.deleteUser(newUserId);
        throw provisionError;
      }
      return reply({ ok: true, action, employee_id, email: normalizedEmail, account_status: "active", temporary_password_must_be_changed: true, default_pos_pin: employee.intended_role === "attendant" ? "000000" : null });
    }

    if (action === "refresh_account") {
      if (!employee.profile_id) return reply({ ok: true, account_status: "not_created" });
      const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(employee.profile_id);
      if (authUserError) throw authUserError;
      const accountStatus = authUser.user?.email_confirmed_at ? "active" : "invitation_pending";
      const { error: statusError } = await admin.from("employees").update({ account_status: accountStatus }).eq("id", employee_id);
      if (statusError) throw statusError;
      return reply({ ok: true, account_status: accountStatus });
    }

    if (action === "deactivate") {
      if (!reason?.trim()) return reply({ error: "A reason is required to deactivate an employee." }, 400);
      const { data: activeJobs, error: activeJobsError } = await admin.from("wash_jobs")
        .select("id,job_number,status").eq("business_id", business_id).eq("attendant_employee_id", employee_id)
        .not("status", "in", '("closed","cancelled")').limit(1);
      if (activeJobsError) throw activeJobsError;
      if (activeJobs?.length) return reply({ error: "Reassign this employee's active vehicles before deactivation." }, 409);

      if (employee.profile_id) {
        const { error: banError } = await admin.auth.admin.updateUserById(employee.profile_id, { ban_duration: "876000h" });
        if (banError) throw banError;
      }
      const { error: employeeUpdateError } = await admin.from("employees")
        .update({ employment_status: "inactive", account_status: employee.profile_id ? "disabled" : "not_created", archived_at: new Date().toISOString(), archived_by: actorId, archive_reason: reason.trim(), updated_by: actorId }).eq("id", employee_id);
      if (employeeUpdateError) {
        if (employee.profile_id) await admin.auth.admin.updateUserById(employee.profile_id, { ban_duration: "none" });
        throw employeeUpdateError;
      }
      if (employee.profile_id) {
        const { error: profileUpdateError } = await admin.from("profiles").update({ is_active: false }).eq("id", employee.profile_id);
        if (profileUpdateError) {
          await admin.from("employees").update({ employment_status: "active", archived_at: null, archived_by: null, archive_reason: null, updated_by: actorId }).eq("id", employee_id);
          await admin.auth.admin.updateUserById(employee.profile_id, { ban_duration: "none" });
          throw profileUpdateError;
        }
      }
    } else if (action === "reactivate") {
      if (employee.profile_id) {
        const { error: unbanError } = await admin.auth.admin.updateUserById(employee.profile_id, { ban_duration: "none" });
        if (unbanError) throw unbanError;
      }
      const { error: employeeUpdateError } = await admin.from("employees")
        .update({ employment_status: "active", account_status: employee.profile_id ? "invitation_pending" : "not_created", archived_at: null, archived_by: null, archive_reason: null }).eq("id", employee_id);
      if (employeeUpdateError) {
        if (employee.profile_id) await admin.auth.admin.updateUserById(employee.profile_id, { ban_duration: "876000h" });
        throw employeeUpdateError;
      }
      if (employee.profile_id) {
        const { error: profileUpdateError } = await admin.from("profiles").update({ is_active: true }).eq("id", employee.profile_id);
        if (profileUpdateError) {
          await admin.from("employees").update({ employment_status: "inactive", archived_at: new Date().toISOString(), archived_by: actorId, archive_reason: "Reactivation rollback", updated_by: actorId }).eq("id", employee_id);
          await admin.auth.admin.updateUserById(employee.profile_id, { ban_duration: "876000h" });
          throw profileUpdateError;
        }
      }
    } else {
      if (!full_name?.trim() || !employee_no?.trim()) return reply({ error: "Full name and employee number are required." }, 400);
      const { data: duplicate, error: duplicateError } = await admin.from("employees").select("id")
        .eq("business_id", business_id).eq("employee_no", employee_no.trim()).neq("id", employee_id).maybeSingle();
      if (duplicateError) throw duplicateError;
      if (duplicate) return reply({ error: "That employee number is already assigned." }, 409);
      const { error: updateError } = await admin.from("employees").update({
        full_name: full_name.trim(), employee_no: employee_no.trim(), phone: phone?.trim() || null, intended_role: role || employee.intended_role || targetRole, updated_by: actorId,
      }).eq("id", employee_id);
      if (updateError) throw updateError;
      if (employee.profile_id) {
        const { error: profileError } = await admin.from("profiles").update({
          full_name: full_name.trim(), phone: phone?.trim() || null,
        }).eq("id", employee.profile_id);
        if (profileError) throw profileError;
        if (role && role !== targetRole) {
          const { error: roleError } = await admin.from("business_memberships")
            .update({ role, updated_by: actorId }).eq("business_id", business_id).eq("user_id", employee.profile_id);
          if (roleError) throw roleError;
        }
      }
    }


    return reply({ ok: true, action, employee_id });
  } catch (error) {
    return reply({ error: error instanceof Error ? error.message : "Employee action failed." }, 400);
  }
});
