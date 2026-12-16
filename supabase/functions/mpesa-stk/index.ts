import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const darajaTimestamp = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}${values.month}${values.day}${values.hour}${values.minute}${values.second}`;
};
const normalizePhone = (raw: string) => {
  const digits = raw.replace(/[^0-9]/g, "");
  if (/^0[17]\d{8}$/.test(digits)) return "254" + digits.slice(1);
  if (/^[17]\d{8}$/.test(digits)) return "254" + digits;
  if (/^254[17]\d{8}$/.test(digits)) return digits;
  return null;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  let pendingPaymentId: string | null = null;
  let providerAccepted = false;
  let cleanupAdmin: any = null;

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Sign in required" }, 401);
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default;
    const secretKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default;
    if (!supabaseUrl || !anonKey || !secretKey) throw new Error("Supabase function credentials are not configured.");

    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) return json({ error: "Your session is invalid. Sign in again." }, 401);
    const admin = createClient(supabaseUrl, secretKey, { auth: { persistSession: false } });
    cleanupAdmin = admin;

    const body = await req.json();
    const jobId = String(body.job_id ?? "");
    const amount = Number(body.amount);
    const phone = normalizePhone(String(body.phone_number ?? ""));
    if (!jobId || !Number.isInteger(amount) || amount < 1 || !phone) {
      return json({ error: "Enter a valid job, whole-number KES amount, and Kenyan Safaricom phone number." }, 400);
    }

    const { data: job, error: jobError } = await admin.from("wash_jobs")
      .select("id,business_id,branch_id,price,status")
      .eq("id", jobId).maybeSingle();
    if (jobError || !job) return json({ error: "Wash job not found." }, 404);
    if (job.status === "cancelled") return json({ error: "Cancelled jobs cannot accept payments." }, 409);

    const { data: membership, error: membershipError } = await admin.from("business_memberships")
      .select("role").eq("business_id", job.business_id).eq("user_id", userData.user.id).maybeSingle();
    if (membershipError || !membership || !["owner", "admin"].includes(membership.role)) {
      return json({ error: "You do not have permission to collect payment for this job." }, 403);
    }


    const { data: outstandingRows, error: paymentsError } = await admin.from("payments")
      .select("amount,status").eq("job_id", jobId).in("status", ["confirmed", "pending"]);
    if (paymentsError) throw paymentsError;
    const committed = (outstandingRows ?? []).reduce((sum, row) => sum + Number(row.amount), 0);
    const outstanding = Math.max(0, Number(job.price) - committed);
    if (amount > outstanding || outstanding <= 0) {
      return json({ error: outstanding <= 0 ? "This job is already fully paid." : `Amount exceeds the outstanding balance of KES ${outstanding}.` }, 409);
    }

    const consumerKey = Deno.env.get("DARAJA_CONSUMER_KEY");
    const consumerSecret = Deno.env.get("DARAJA_CONSUMER_SECRET");
    const shortcode = Deno.env.get("DARAJA_SHORTCODE");
    const passkey = Deno.env.get("DARAJA_PASSKEY");
    const callbackToken = Deno.env.get("DARAJA_CALLBACK_TOKEN");
    if (!consumerKey || !consumerSecret || !shortcode || !passkey || !callbackToken) {
      return json({ error: "M-Pesa sandbox is not configured yet. Ask the WashFlow administrator to add Daraja sandbox secrets." }, 503);
    }

    const { data: payment, error: insertError } = await admin.from("payments").insert({
      business_id: job.business_id, branch_id: job.branch_id, job_id: job.id,
      method: "mpesa", amount, status: "pending", created_by: userData.user.id,
      phone_number: phone, provider: "safaricom_sandbox",
    }).select("id").single();
    if (insertError) throw insertError;
    pendingPaymentId = payment.id;

    const baseUrl = "https://sandbox.safaricom.co.ke";
    const basic = btoa(`${consumerKey}:${consumerSecret}`);
    const tokenResponse = await fetch(`${baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
      headers: { Authorization: `Basic ${basic}` },
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.access_token) throw new Error(tokenData.errorMessage ?? "Could not authenticate with Daraja sandbox.");

    const timestamp = darajaTimestamp();
    const password = btoa(`${shortcode}${passkey}${timestamp}`);
    const callbackUrl = `${supabaseUrl}/functions/v1/mpesa-callback?token=${encodeURIComponent(callbackToken)}`;
    const stkResponse = await fetch(`${baseUrl}/mpesa/stkpush/v1/processrequest`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenData.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        BusinessShortCode: shortcode,
        Password: password,
        Timestamp: timestamp,
        TransactionType: "CustomerPayBillOnline",
        Amount: amount,
        PartyA: phone,
        PartyB: shortcode,
        PhoneNumber: phone,
        CallBackURL: callbackUrl,
        AccountReference: `WF${payment.id.replace(/-/g, "").slice(0, 10)}`,
        TransactionDesc: "WashFlow Wash",
      }),
    });
    const stkData = await stkResponse.json();
    if (!stkResponse.ok || stkData.ResponseCode !== "0" || !stkData.CheckoutRequestID) {
      await admin.from("payments").update({
        status: "failed", provider_result_description: stkData.errorMessage ?? stkData.ResponseDescription ?? "Daraja rejected the STK request.",
      }).eq("id", payment.id);
      return json({ error: stkData.errorMessage ?? stkData.ResponseDescription ?? "Daraja rejected the STK request." }, 502);
    }

    providerAccepted = true;
    const { error: updateError } = await admin.from("payments").update({
      checkout_request_id: stkData.CheckoutRequestID,
      merchant_request_id: stkData.MerchantRequestID,
      external_reference: stkData.CheckoutRequestID,
    }).eq("id", payment.id);
    if (updateError) throw updateError;

    return json({
      ok: true, payment_id: payment.id, checkout_request_id: stkData.CheckoutRequestID,
      customer_message: stkData.CustomerMessage ?? "STK Push sent. Check the phone and enter your M-Pesa PIN.",
      environment: "sandbox",
    });
  } catch (error) {
    console.error("mpesa-stk error", error);
    if (pendingPaymentId && !providerAccepted && cleanupAdmin) {
      const description = error instanceof Error ? error.message : "STK request could not be completed.";
      const { error: cleanupError } = await cleanupAdmin.from("payments").update({status:"failed",provider_result_description:description}).eq("id",pendingPaymentId).eq("status","pending");
      if (cleanupError) console.error("Could not close failed STK attempt", cleanupError);
    }
    return json({ error: error instanceof Error ? error.message : "Unable to initiate M-Pesa sandbox payment." }, 500);
  }
});
