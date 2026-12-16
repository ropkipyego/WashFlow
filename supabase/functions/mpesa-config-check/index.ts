import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const url=Deno.env.get("SUPABASE_URL")!,serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const token=req.headers.get("Authorization")?.replace(/^Bearer\\s+/i,"");
  if(!token)return json({error:"Authentication required"},401);
  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:auth,error:authError}=await admin.auth.getUser(token);
  if(authError||!auth.user)return json({error:"Invalid or expired session"},401);
  const {data:members,error:memberError}=await admin.from("business_memberships").select("role").eq("user_id",auth.user.id);
  if(memberError)throw memberError;
  if(!members?.some(m=>["owner","admin"].includes(m.role)))return json({error:"Only an owner or admin can inspect payment setup."},403);
  const required=["DARAJA_CONSUMER_KEY","DARAJA_CONSUMER_SECRET","DARAJA_SHORTCODE","DARAJA_PASSKEY","DARAJA_CALLBACK_TOKEN"];
  const checks=Object.fromEntries(required.map(key=>[key,!!Deno.env.get(key)?.trim()]));
  const missing=required.filter(key=>!checks[key]);
  return json({environment:"sandbox",ready:missing.length===0,checks,missing,callback_url_reachable_endpoint:`${url}/functions/v1/mpesa-callback`});
 }catch(error){return json({error:error instanceof Error?error.message:"Could not inspect M-Pesa setup."},500);}
});