import { useEffect, useState, type FormEvent } from "react";
import { Printer, Save, Building2 } from "lucide-react";
import { supabase } from "../lib/supabase";

type Props = { businessId:string; businessName:string; userId:string; role:"owner"|"admin"|"attendant" };
type Settings = { company_name:string; phone:string; email:string; address:string; kra_pin:string; logo_url:string; receipt_prefix:string; receipt_footer:string };
const defaults=(name:string):Settings=>({company_name:name||"",phone:"",email:"",address:"",kra_pin:"",logo_url:"",receipt_prefix:"WF",receipt_footer:"Thank you for choosing us. We appreciate your business."});

export default function BusinessSettingsPanel({businessId,businessName,userId,role}:Props){
 const [form,setForm]=useState<Settings>(()=>defaults(businessName));
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState(""),[missingTable,setMissingTable]=useState(false);
 const editable=role==="owner"||role==="admin";
 useEffect(()=>{let alive=true;setLoading(true);supabase.from("business_settings").select("company_name,phone,email,address,kra_pin,logo_url,receipt_prefix,receipt_footer").eq("business_id",businessId).maybeSingle().then(({data,error})=>{if(!alive)return;if(error){if(["42P01","PGRST205","PGRST204"].includes(error.code)||error.message?.toLowerCase().includes("business_settings"))setMissingTable(true);else setError(error.message);}else if(data)setForm({...defaults(businessName),...data});setLoading(false);});return()=>{alive=false}},[businessId,businessName]);
 const update=(key:keyof Settings,value:string)=>setForm(old=>({...old,[key]:value}));
 const save=async(e:FormEvent)=>{e.preventDefault();setSaving(true);setError("");setMessage("");try{const {error}=await supabase.from("business_settings").upsert({business_id:businessId,...form,updated_at:new Date().toISOString(),updated_by:userId},{onConflict:"business_id"});if(error)throw error;setMessage("Company details and receipt settings saved.");}catch(e:any){setError(e?.message||"Could not save company settings.");}finally{setSaving(false);}};
 const print=()=>window.print();
 return <div className="settings-workspace">
  <section className="panel company-settings-panel">
   <div className="panel-head"><div><h2><Building2 size={17}/> Company information</h2><p>These details appear on printed customer receipts.</p></div><span className="settings-tag">BUSINESS PROFILE</span></div>
   {missingTable&&<div className="alert error">The company settings database migration has not been applied yet. The form is ready, but saving is disabled until the migration is approved and applied.</div>}
   {error&&<div className="alert error">{error}</div>}{message&&<div className="alert success">{message}</div>}
   <form className="company-settings-form" onSubmit={save}>
    <label>Company / trading name<input value={form.company_name} onChange={e=>update("company_name",e.target.value)} placeholder={businessName} disabled={!editable||loading}/></label>
    <label>Business phone<input type="tel" value={form.phone} onChange={e=>update("phone",e.target.value)} placeholder="07XX XXX XXX" disabled={!editable||loading}/></label>
    <label>Business email<input type="email" value={form.email} onChange={e=>update("email",e.target.value)} placeholder="info@yourbusiness.co.ke" disabled={!editable||loading}/></label>
    <label>Physical address<input value={form.address} onChange={e=>update("address",e.target.value)} placeholder="Town, street or location" disabled={!editable||loading}/></label>
    <label>KRA PIN (optional)<input value={form.kra_pin} onChange={e=>update("kra_pin",e.target.value.toUpperCase())} placeholder="PXXXXXXXXX" disabled={!editable||loading}/></label>
    <label>Logo URL (optional)<input type="url" value={form.logo_url} onChange={e=>update("logo_url",e.target.value)} placeholder="https://…" disabled={!editable||loading}/></label>
    <label>Receipt number prefix<input value={form.receipt_prefix} onChange={e=>update("receipt_prefix",e.target.value.toUpperCase().slice(0,8))} maxLength={8} disabled={!editable||loading}/></label>
    <label className="full">Receipt footer<textarea value={form.receipt_footer} onChange={e=>update("receipt_footer",e.target.value)} rows={2} disabled={!editable||loading}/></label>
    <div className="settings-actions"><button className="primary" disabled={!editable||saving||loading||missingTable}><Save size={15}/>{saving?"Saving…":"Save company details"}</button><button type="button" className="secondary" onClick={print}><Printer size={15}/> Print receipt preview</button></div>
   </form>
  </section>
  <section className="panel receipt-preview-panel">
   <div className="panel-head"><div><h2>Receipt preview</h2><p>Preview the layout before using it at the counter.</p></div></div>
   <div className="receipt-preview">
    {form.logo_url&&<img className="receipt-logo" src={form.logo_url} alt="" onError={e=>{e.currentTarget.style.display="none"}}/>}<div className="receipt-brand">{form.company_name||businessName}</div>
    {form.phone&&<div>{form.phone}</div>}{form.email&&<div>{form.email}</div>}{form.address&&<div>{form.address}</div>}{form.kra_pin&&<div>KRA PIN: {form.kra_pin}</div>}
    <div className="receipt-rule"/>
    <strong>PAYMENT RECEIPT</strong><div>Receipt: {form.receipt_prefix||"WF"}-SAMPLE-0001</div><div>Date: {new Date().toLocaleString("en-KE")}</div><div>Customer: Sample customer</div><div>Vehicle: KDA 123A</div>
    <div className="receipt-rule"/><div className="receipt-total"><span>TOTAL PAID</span><b>KES 1,700</b></div><div className="receipt-rule"/>
    <p>{form.receipt_footer}</p><small>Sample preview — not a valid transaction receipt.</small>
   </div>
  </section>
 </div>;
}
