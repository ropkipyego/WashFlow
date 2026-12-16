import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json" },
});
const darajaTimestamp = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}${values.month}${values.day}${values.hour}${values.minute}${values.second}`;
};
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ResultCode: 1, ResultDesc: "Method not allowed" }, 405);
  try {
    const expected = Deno.env.get("DARAJA_CALLBACK_TOKEN") ?? "";
    const received = new URL(req.url).searchParams.get("token") ?? "";
    let mismatch = expected.length ^ received.length;
    for (let i = 0; i < Math.max(expected.length, received.length); i++) {
      mismatch |= (expected.charCodeAt(i) || 0) ^ (received.charCodeAt(i) || 0);
    }
    if (!expected || mismatch !== 0) return json({ ResultCode: 1, ResultDesc: "Unauthorized callback" }, 401);

    const payload = await req.json();
    const callback = payload?.Body?.stkCallback;
    if (!callback?.CheckoutRequestID || callback.ResultCode === undefined) {
      return json({ ResultCode: 1, ResultDesc: "Invalid callback payload" }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const secretKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default;
    const admin = createClient(supabaseUrl, secretKey, { auth: { persistSession: false } });
    const { data: payment, error: findError } = await admin.from("payments")
      .select("id,business_id,branch_id,status,job_id,created_by,amount,phone_number,merchant_request_id")
      .eq("checkout_request_id", callback.CheckoutRequestID).maybeSingle();
    if (findError) throw findError;
    if (!payment) {
      console.warn("Unmatched Daraja callback", callback.CheckoutRequestID);
      return json({ ResultCode: 0, ResultDesc: "Callback received; no matching payment" });
    }
    if (payment.status !== "pending") return json({ ResultCode: 0, ResultDesc: "Already processed" });

    const items = callback.CallbackMetadata?.Item ?? [];
    const read = (name: string) => items.find((item: any) => item.Name === name)?.Value;
    let succeeded = Number(callback.ResultCode) === 0;
    let resultCode = Number(callback.ResultCode);
    let resultDescription = String(callback.ResultDesc ?? (succeeded ? "Payment callback received" : "Payment failed"));
    if (succeeded) {
      const consumerKey = Deno.env.get("DARAJA_CONSUMER_KEY");
      const consumerSecret = Deno.env.get("DARAJA_CONSUMER_SECRET");
      const shortcode = Deno.env.get("DARAJA_SHORTCODE");
      const passkey = Deno.env.get("DARAJA_PASSKEY");
      if (!consumerKey || !consumerSecret || !shortcode || !passkey) throw new Error("Daraja verification secrets are not configured; payment remains pending.");

      const baseUrl = "https://sandbox.safaricom.co.ke";
      const basic = btoa(`${consumerKey}:${consumerSecret}`);
      const tokenResponse = await fetch(`${baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
        headers: { Authorization: `Basic ${basic}` },
      });
      const tokenData = await tokenResponse.json();
      if (!tokenResponse.ok || !tokenData.access_token) throw new Error(tokenData.errorMessage ?? "Could not authenticate for STK verification.");

      const timestamp = darajaTimestamp();
      const password = btoa(`${shortcode}${passkey}${timestamp}`);
      const queryResponse = await fetch(`${baseUrl}/mpesa/stkpushquery/v1/query`, {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenData.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ BusinessShortCode: shortcode, Password: password, Timestamp: timestamp, CheckoutRequestID: callback.CheckoutRequestID }),
      });
      const queryData = await queryResponse.json();
      if (!queryResponse.ok || queryData.ResponseCode !== "0" || queryData.ResultCode === undefined) {
        throw new Error(queryData.errorMessage ?? queryData.ResponseDescription ?? "Daraja STK Query could not verify the callback; payment remains pending.");
      }
      resultCode = Number(queryData.ResultCode);
      resultDescription = String(queryData.ResultDesc ?? resultDescription);
      succeeded = resultCode === 0;

      const callbackAmount = Number(read("Amount"));
      const callbackPhone = String(read("PhoneNumber") ?? "");
      if (succeeded && callbackAmount !== Number(payment.amount)) throw new Error("Callback amount does not match the pending payment; payment remains pending.");
      if (succeeded && callbackPhone && callbackPhone !== payment.phone_number) throw new Error("Callback phone number does not match the pending payment; payment remains pending.");
      if (succeeded && payment.merchant_request_id && callback.MerchantRequestID && payment.merchant_request_id !== callback.MerchantRequestID) {
        throw new Error("Merchant request ID mismatch; payment remains pending.");
      }
    }
    const receipt = succeeded ? String(read("MpesaReceiptNumber") ?? "") : null;
    const { error: updateError } = await admin.from("payments").update({
      status: succeeded ? "confirmed" : "failed",
      received_at: succeeded ? new Date().toISOString() : null,
      mpesa_receipt_number: receipt,
      external_reference: receipt ?? callback.CheckoutRequestID,
      provider_result_code: resultCode,
      provider_result_description: resultDescription,
    }).eq("id", payment.id);
    if (updateError) throw updateError;


    return json({ ResultCode: 0, ResultDesc: "Accepted" });
  } catch (error) {
    console.error("mpesa-callback error", error);
    return json({ ResultCode: 1, ResultDesc: "Callback processing failed" }, 500);
  }
});
