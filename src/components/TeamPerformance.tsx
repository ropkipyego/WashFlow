import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";

type Employee = { id:string; full_name:string; employee_no:string; profile_id:string|null; employment_status:string };
type Props = { businessId:string; branchId:string; employees:Employee[]; from:string; to:string; setFrom:(v:string)=>void; setTo:(v:string)=>void };
type Job = { id:string; job_number:number; status:string; price:number; attendant_employee_id:string|null; created_at:string; started_at:string|null; completed_at:string|null; vehicles:{registration:string;make_model:string|null;vehicle_type:string}|{registration:string;make_model:string|null;vehicle_type:string}[]|null; wash_job_items:{service_name:string;quantity:number}[] };
type Event = { id:string; job_id:string; actor_id:string|null; event_type:string; occurred_at:string; reason:string|null; metadata:Record<string,unknown>|null };
type Assignment = { job_id:string; employee_id:string; assigned_at:string; unassigned_at:string|null; reason:string|null };

const fmtTime=(v:string|null|undefined)=>v?new Date(v).toLocaleTimeString("en-KE",{hour:"2-digit",minute:"2-digit",timeZone:"Africa/Nairobi"}):"—";
const fmtDuration=(mins:number|null)=>mins===null?"—":mins<60?Math.round(mins)+" min":(mins/60).toFixed(1)+" hr";
const kes=(v:number)=>new Intl.NumberFormat("en-KE",{style:"currency",currency:"KES",maximumFractionDigits:0}).format(v||0);

export default function TeamPerformance({businessId,branchId,employees,from,to,setFrom,setTo}:Props){
 const [jobs,setJobs]=useState<Job[]>([]),[events,setEvents]=useState<Event[]>([]),[assignments,setAssignments]=useState<Assignment[]>([]);
 const [loading,setLoading]=useState(true),[error,setError]=useState("");
 const load=async()=>{
  setLoading(true);setError("");
  try{
   const [j,e,a]=await Promise.all([
    supabase.from("wash_jobs").select("id,job_number,status,price,attendant_employee_id,created_at,started_at,completed_at,vehicles(registration,make_model,vehicle_type),wash_job_items(service_name,quantity)").eq("business_id",businessId).eq("branch_id",branchId).order("created_at",{ascending:false}).limit(1000),
    supabase.from("job_events").select("id,job_id,actor_id,event_type,occurred_at,reason,metadata").eq("business_id",businessId).eq("branch_id",branchId).gte("occurred_at",from+"T00:00:00+03:00").lt("occurred_at",to+"T23:59:59.999+03:00").order("occurred_at",{ascending:false}).limit(2000),
    supabase.from("job_assignments").select("job_id,employee_id,assigned_at,unassigned_at,reason").eq("business_id",businessId).gte("assigned_at",from+"T00:00:00+03:00").lt("assigned_at",to+"T23:59:59.999+03:00").order("assigned_at",{ascending:false}).limit(2000)
   ]);
   if(j.error||e.error||a.error)throw j.error||e.error||a.error;
   setJobs((j.data||[]) as Job[]);setEvents((e.data||[]) as Event[]);setAssignments((a.data||[]) as Assignment[]);
  }catch(err:any){setError(err.message||"Could not load team performance.");}
  finally{setLoading(false);}
 };
 useEffect(()=>{void load();const channel=supabase.channel("team-performance-"+branchId).on("postgres_changes",{event:"*",schema:"public",table:"wash_jobs",filter:"branch_id=eq."+branchId},()=>void load()).on("postgres_changes",{event:"*",schema:"public",table:"job_events",filter:"branch_id=eq."+branchId},()=>void load()).subscribe();const timer=window.setInterval(()=>void load(),30000);return()=>{window.clearInterval(timer);void supabase.removeChannel(channel)};},[businessId,branchId,from,to]);
 const completedEvents=useMemo(()=>events.filter(e=>e.event_type==="complete"),[events]);
 const actorEmployee=(actorId:string|null)=>employees.find(e=>e.profile_id===actorId);
 const completedRows=useMemo(()=>completedEvents.map(event=>({event,job:jobs.find(j=>j.id===event.job_id)||null,employee:actorEmployee(event.actor_id)})).filter(x=>x.job).sort((a,b)=>b.event.occurred_at.localeCompare(a.event.occurred_at)),[completedEvents,jobs,employees]);
 const visibleAssignments=useMemo(()=>assignments.filter(a=>jobs.some(j=>j.id===a.job_id)),[assignments,jobs]);
 const teamStats=useMemo(()=>employees.filter(e=>e.employment_status==="active").map(employee=>{
  const done=completedRows.filter(x=>x.employee?.id===employee.id);
  const assignedJobIds=new Set(visibleAssignments.filter(a=>a.employee_id===employee.id).map(a=>a.job_id));
  const active=jobs.filter(j=>j.attendant_employee_id===employee.id&&!["closed","cancelled","ready"].includes(j.status)).length;
  const mins=done.map(x=>x.job?.started_at&&x.job?.completed_at?(new Date(x.job.completed_at).getTime()-new Date(x.job.started_at).getTime())/60000:null).filter((x):x is number=>x!==null&&x>=0);
  return {employee,completed:done.length,assigned:assignedJobIds.size,active,avg:mins.length?mins.reduce((a,b)=>a+b,0)/mins.length:null,value:done.reduce((n,x)=>n+Number(x.job?.price||0),0)};
 }).sort((a,b)=>{const count=b.completed-a.completed;if(count!==0)return count;if(a.avg===null)return 1;if(b.avg===null)return -1;return a.avg-b.avg;}),[employees,completedRows,visibleAssignments,jobs]);
 const activeJobs=jobs.filter(j=>!["closed","cancelled"].includes(j.status));
 const totalCompleted=completedEvents.length;
 const attributed=completedRows.filter(x=>x.employee).length;
 return <div className="ops-grid">
  <section className="panel">
   <div className="panel-head"><div><h2>Daily team performance</h2><p>Completion credit comes from the staff account that actually marked each vehicle ready.</p></div><div className="panel-tools"><button type="button" className="secondary" onClick={()=>{const d=new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Nairobi"});setFrom(d);setTo(d)}}>Today</button><button type="button" className="secondary" onClick={()=>void load()} disabled={loading}>Refresh</button></div></div>
   <div className="staff-form"><label>From<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To<input type="date" value={to} min={from} onChange={e=>setTo(e.target.value)}/></label></div>
   {error&&<p className="error">{error}</p>}
   <div className="metrics">
    <article className="metric"><span>Vehicles completed</span><strong>{totalCompleted}</strong><small>Based on completion events</small></article>
    <article className="metric"><span>Still active</span><strong>{activeJobs.length}</strong><small>Jobs created in selected period</small></article>
    <article className="metric"><span>Attributed completions</span><strong>{attributed}/{totalCompleted}</strong><small>Matched to an employee login</small></article>
    <article className="metric"><span>Team job value</span><strong>{kes(completedRows.reduce((n,x)=>n+Number(x.job?.price||0),0))}</strong><small>Value of completed jobs, not cash collected</small></article>
   </div>
   {loading?<div className="empty-state">Loading performance…</div>:<div className="table-wrap"><table><thead><tr><th>ATTENDANT</th><th>ASSIGNED</th><th>COMPLETED</th><th>ACTIVE</th><th>AVG. WASH TIME</th><th>JOB VALUE</th></tr></thead><tbody>{teamStats.map(s=><tr key={s.employee.id}><td><b>{s.employee.full_name}</b><small>{s.employee.employee_no}</small></td><td>{s.assigned}</td><td><b>{s.completed}</b></td><td>{s.active}</td><td>{fmtDuration(s.avg)}</td><td>{kes(s.value)}</td></tr>)}</tbody></table></div>}
   <p className="auth-note">A reassigned vehicle is credited to the employee who completes it. Previous assignments remain visible in the vehicle history. Legacy jobs without completion events are not falsely credited.</p>
  </section>
  <section className="panel">
   <div className="panel-head"><div><h2>Completed vehicles</h2><p>Who completed each car during the selected period.</p></div><strong>{completedRows.length} records</strong></div>
   {loading?<div className="empty-state">Loading completed vehicles…</div>:<div className="table-wrap"><table><thead><tr><th>COMPLETED</th><th>VEHICLE</th><th>JOB</th><th>COMPLETED BY</th><th>SERVICES</th><th>WASH TIME</th></tr></thead><tbody>{completedRows.map(({event,job,employee})=>{const vehicle=Array.isArray(job?.vehicles)?job.vehicles[0]:job?.vehicles;const duration=job?.started_at&&job?.completed_at?(new Date(job.completed_at).getTime()-new Date(job.started_at).getTime())/60000:null;return <tr key={event.id}><td>{fmtTime(event.occurred_at)}</td><td><b>{vehicle?.registration||"Vehicle"}</b><small>{vehicle?.make_model||vehicle?.vehicle_type||""}</small></td><td>#{job?.job_number}</td><td><b>{employee?.full_name||"Unattributed"}</b><small>{employee?.employee_no||"No employee match"}</small></td><td>{(job?.wash_job_items||[]).map(x=>x.service_name).join(", ")||"—"}</td><td>{fmtDuration(duration)}</td></tr>})}</tbody></table>{!completedRows.length&&<div className="empty-state">No completion events in this date range. Completed cars will appear here as attendants finish jobs.</div>}</div>}
  </section>
  <section className="panel">
   <div className="panel-head"><div><h2>Assignment & handover history</h2><p>See allocation changes instead of losing the original assignment.</p></div><strong>{visibleAssignments.length} assignments</strong></div>
   <div className="table-wrap"><table><thead><tr><th>ASSIGNED</th><th>VEHICLE / JOB</th><th>ATTENDANT</th><th>UNASSIGNED</th><th>REASON</th></tr></thead><tbody>{visibleAssignments.map((a,i)=>{const employee=employees.find(x=>x.id===a.employee_id);const job=jobs.find(x=>x.id===a.job_id);const vehicle=Array.isArray(job?.vehicles)?job.vehicles[0]:job?.vehicles;return <tr key={a.job_id+"-"+a.assigned_at+"-"+i}><td>{fmtTime(a.assigned_at)}</td><td><b>{vehicle?.registration||"Vehicle"}</b><small>#{job?.job_number||"—"}</small></td><td>{employee?.full_name||"Unknown employee"}</td><td>{a.unassigned_at?fmtTime(a.unassigned_at):"Current"}</td><td>{a.reason||"—"}</td></tr>})}</tbody></table>{!visibleAssignments.length&&<div className="empty-state">No assignment changes recorded in this date range.</div>}</div>
  </section>
 </div>;
}
