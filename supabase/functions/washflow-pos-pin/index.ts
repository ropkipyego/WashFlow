import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const url=Deno.env.get("SUPABASE_URL")!,serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const token=req.headers.get("Authorization")?.replace(/^Bearer\s+/i,"");
  if(!token)throw new Error("Authentication required");
  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:auth,error:authError}=await admin.auth.getUser(token);
  if(authError||!auth.user)throw new Error("Your session has expired. Sign in again.");
  const body=await req.json(),action=body?.action;
  const {data:membership,error:memberError}=await admin.from("business_memberships").select("business_id,role").eq("user_id",auth.user.id).eq("role","attendant").limit(1).maybeSingle();
  if(memberError)throw memberError;
  if(!membership)return json({requires_pin:false});
  const {data:employee,error:employeeError}=await admin.from("employees").select("id,employment_status").eq("business_id",membership.business_id).eq("profile_id",auth.user.id).eq("employment_status","active").limit(1).maybeSingle();
  if(employeeError)throw employeeError;
  if(!employee)return json({requires_pin:false});
  const {data:pinRecord,error:pinError}=await admin.from("employee_pos_pins").select("pin_hash,pin_set_at,failed_attempts,locked_until,must_change_pin").eq("employee_id",employee.id).maybeSingle();
  if(pinError)throw pinError;
  if(action==="status"){
   const locked=!!pinRecord?.locked_until&&new Date(pinRecord.locked_until).getTime()>Date.now();
   return json({requires_pin:true,pin_configured:!!pinRecord?.pin_hash,must_change_pin:!!pinRecord?.must_change_pin,locked,locked_until:locked?pinRecord.locked_until:null});
  }
  const lockUntil=pinRecord?.locked_until?new Date(pinRecord.locked_until).getTime():0;
  if(lockUntil>Date.now())throw new Error("Too many incorrect PIN attempts. POS PIN access is locked for 15 minutes.");
  if(action==="change"){
   if(!pinRecord?.pin_hash)throw new Error("No temporary PIN is configured for this account.");
   const current=String(body?.current_pin??""),next=String(body?.new_pin??""),confirmation=String(body?.confirmation??"");
   if(!/^\d{6}$/.test(current)||!/^\d{6}$/.test(next))throw new Error("PINs must contain exactly 6 digits.");
   if(next==="000000")throw new Error("Choose a new PIN. The temporary PIN cannot be reused.");
   if(next!==confirmation)throw new Error("The new PIN confirmation does not match.");
   const valid=await bcrypt.compare(current,pinRecord.pin_hash);
   if(!valid){
    const attempts=Number(pinRecord.failed_attempts||0)+1,lockedUntil=attempts>=5?new Date(Date.now()+15*60*1000).toISOString():null;
    const {error}=await admin.from("employee_pos_pins").update({failed_attempts:lockedUntil?0:attempts,locked_until:lockedUntil}).eq("employee_id",employee.id);
    if(error)throw error;
    throw new Error(lockedUntil?"Five incorrect attempts. POS PIN access is locked for 15 minutes.":"Temporary PIN is incorrect.");
   }
   const pin_hash=await bcrypt.hash(next,12);
   const {error}=await admin.from("employee_pos_pins").update({pin_hash,pin_set_at:new Date().toISOString(),failed_attempts:0,locked_until:null,must_change_pin:false}).eq("employee_id",employee.id);
   if(error)throw error;
   return json({ok:true,verified:true,must_change_pin:false});
  }
  const pin=String(body?.pin??"");
  if(!/^\d{6}$/.test(pin))throw new Error("Your access PIN must contain exactly 6 digits.");
  if(action==="set"){
   if(pinRecord?.pin_hash)throw new Error("A PIN is already configured. Use the existing PIN to unlock the POS.");
   if(String(body?.confirmation??"")!==pin)throw new Error("The PINs do not match. Enter and confirm the same 6-digit PIN.");
   const pin_hash=await bcrypt.hash(pin,12);
   const {error}=await admin.from("employee_pos_pins").insert({employee_id:employee.id,pin_hash,pin_set_at:new Date().toISOString(),failed_attempts:0,locked_until:null,must_change_pin:false});
   if(error)throw error;
   return json({ok:true,pin_configured:true});
  }
  if(action==="verify"){
   if(!pinRecord?.pin_hash)throw new Error("Set your POS access PIN first.");
   const valid=await bcrypt.compare(pin,pinRecord.pin_hash);
   if(!valid){
    const attempts=Number(pinRecord.failed_attempts||0)+1,lockedUntil=attempts>=5?new Date(Date.now()+15*60*1000).toISOString():null;
    const {error}=await admin.from("employee_pos_pins").update({failed_attempts:lockedUntil?0:attempts,locked_until:lockedUntil}).eq("employee_id",employee.id);
    if(error)throw error;
    throw new Error(lockedUntil?"Five incorrect attempts. POS PIN access is locked for 15 minutes.":"Incorrect PIN. Try again.");
   }
   if(pinRecord.must_change_pin)return json({ok:true,verified:true,must_change_pin:true});
   const {error}=await admin.from("employee_pos_pins").update({failed_attempts:0,locked_until:null}).eq("employee_id",employee.id);
   if(error)throw error;
   return json({ok:true,verified:true,must_change_pin:false});
  }
  throw new Error("Unsupported PIN action.");
 }catch(error){return json({error:error instanceof Error?error.message:"PIN verification failed"},400);}
});