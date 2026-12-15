import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json" },
});
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ResultCode: 1, ResultDesc: "Method not allowed" }, 405);
  try {
    const expected = Deno.env.get("DARAJA_CALLBACK_TOKEN") ?? "";
    const received = new URL(req.url).searchParams.get("token") ?? "";
    if (!expected || received.length !== expected.length || !crypto.subtle.timingSafeEqual) {
      // Deno runtimes without timingSafeEqual still perform a strict equality check below.
      if (!expected || received !== expected) return json({ ResultCode: 1, ResultDesc: "Unauthorized callback" }, 401);
    } else if (!crypto.subtle.timingSafeEqual(new TextEncoder().encode(received), new TextEncoder().encode(expected))) {
      return json({ ResultCode: 1, ResultDesc: "Unauthorized callback" }, 401);
    }

    const payload = await req.json();
    const callback = payload?.Body?.stkCallback;
    if (!callback?.CheckoutRequestID || callback.ResultCode === undefined) {
      return json({ ResultCode: 1, ResultDesc: "Invalid callback payload" }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const secretKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default;
    const admin = createClient(supabaseUrl, secretKey, { auth: { persistSession: false } });
    const { data: payment, error: findError } = await admin.from("payments")
      .select("id,business_id,branch_id,status,job_id")
      .eq("checkout_request_id", callback.CheckoutRequestID).maybeSingle();
    if (findError) throw findError;
    if (!payment) {
      console.warn("Unmatched Daraja callback", callback.CheckoutRequestID);
      return json({ ResultCode: 0, ResultDesc: "Callback received; no matching payment" });
    }
    if (payment.status === "confirmed") return json({ ResultCode: 0, ResultDesc: "Already processed" });

    const items = callback.CallbackMetadata?.Item ?? [];
    const read = (name: string) => items.find((item: any) => item.Name === name)?.Value;
    const succeeded = Number(callback.ResultCode) === 0;
    const receipt = succeeded ? String(read("MpesaReceiptNumber") ?? "") : null;
    const resultDescription = String(callback.ResultDesc ?? (succeeded ? "Payment confirmed" : "Payment failed"));
    const { error: updateError } = await admin.from("payments").update({
      status: succeeded ? "confirmed" : "failed",
      received_at: succeeded ? new Date().toISOString() : null,
      mpesa_receipt_number: receipt,
      external_reference: receipt ?? callback.CheckoutRequestID,
      provider_result_code: Number(callback.ResultCode),
      provider_result_description: resultDescription,
    }).eq("id", payment.id);
    if (updateError) throw updateError;

    await admin.from("audit_logs").insert({
      business_id: payment.business_id, branch_id: payment.branch_id,
      actor_id: null, action: succeeded ? "mpesa_payment_confirmed" : "mpesa_payment_failed",
      entity_type: "payment", entity_id: payment.id,
      after_data: { result_code: Number(callback.ResultCode), receipt, checkout_request_id: callback.CheckoutRequestID, result_description: resultDescription },
    });
    return json({ ResultCode: 0, ResultDesc: "Accepted" });
  } catch (error) {
    console.error("mpesa-callback error", error);
    return json({ ResultCode: 1, ResultDesc: "Callback processing failed" }, 500);
  }
});
