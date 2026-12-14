import { useMemo, useState } from "react";
import { Activity, ArrowDownRight, ArrowUpRight, Bell, CarFront, CheckCircle2, Clock3, Droplets, LayoutDashboard, Menu, Plus, Search, Settings2, Users, Wallet, Warehouse, X } from "lucide-react";

type Job = { id: string; plate: string; vehicle: string; service: string; price: number; attendant: string; branch: string; status: "Queued" | "Assigned" | "Washing" | "Ready" | "Closed" };

const seed: Job[] = [
  { id: "WF-00124", plate: "KDA 123A", vehicle: "Toyota Prado", service: "Full wash", price: 1200, attendant: "James Mwangi", branch: "Nakuru Town", status: "Washing" },
  { id: "WF-00125", plate: "KCB 456B", vehicle: "Mazda Demio", service: "Exterior wash", price: 400, attendant: "Peter Otieno", branch: "Nakuru Town", status: "Assigned" },
  { id: "WF-00126", plate: "KDD 789C", vehicle: "Subaru Forester", service: "Interior + exterior", price: 1500, attendant: "Mary Wanjiku", branch: "Section 58", status: "Ready" },
  { id: "WF-00127", plate: "KDE 234D", vehicle: "Toyota Vitz", service: "Exterior wash", price: 400, attendant: "Unassigned", branch: "Lanet", status: "Queued" }
];
const kes = (n: number) => new Intl.NumberFormat("en-KE", { style: "currency", currency: "KES", maximumFractionDigits: 0 }).format(n);

export default function App() {
  const [jobs, setJobs] = useState(seed);
  const [tab, setTab] = useState("Overview");
  const [query, setQuery] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [plate, setPlate] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [service, setService] = useState("Full wash");
  const [price, setPrice] = useState("1200");
  const [mobileNav, setMobileNav] = useState(false);
  const visible = useMemo(() => jobs.filter(j => [j.plate,j.vehicle,j.attendant,j.id].join(" ").toLowerCase().includes(query.toLowerCase())), [jobs, query]);
  const counts = { active: jobs.filter(j => ["Queued","Assigned","Washing","Ready"].includes(j.status)).length, washing: jobs.filter(j => j.status === "Washing").length, ready: jobs.filter(j => j.status === "Ready").length, closed: jobs.filter(j => j.status === "Closed").length };
  const update = (id: string, status: Job["status"]) => setJobs(old => old.map(j => j.id === id ? { ...j, status } : j));
  const addJob = () => {
    if (!plate.trim() || !vehicle.trim() || Number(price) < 0) return;
    setJobs(old => [{ id: "WF-" + String(128 + old.length - seed.length).padStart(5,"0"), plate: plate.toUpperCase(), vehicle, service, price: Number(price), attendant: "Unassigned", branch: "Nakuru Town", status: "Queued" }, ...old]);
    setPlate(""); setVehicle(""); setShowNew(false);
  };
  const nav = [{ label: "Overview", icon: LayoutDashboard }, { label: "Point of sale", icon: Wallet }, { label: "Wash jobs", icon: CarFront }, { label: "Employees", icon: Users }, { label: "Inventory", icon: Warehouse }, { label: "Expenses", icon: Activity }, { label: "Settings", icon: Settings2 }];
  return <div className="shell">
    <aside className={mobileNav ? "sidebar open" : "sidebar"}>
      <div className="brand"><div className="brand-icon"><Droplets size={22}/></div><div><b>WashFlow</b><small>OPERATIONS</small></div><button className="mobile-close" onClick={() => setMobileNav(false)}><X/></button></div>
      <div className="branch"><span className="pulse"/> <div><b>Nakuru Town</b><small>Branch workspace</small></div><span className="chevron">⌄</span></div>
      <p className="nav-caption">WORKSPACE</p>
      {nav.map(n => <button key={n.label} className={"nav-item " + (tab === n.label ? "active" : "")} onClick={() => {setTab(n.label);setMobileNav(false)}}><n.icon size={18}/><span>{n.label}</span>{n.label === "Wash jobs" && <em>{counts.active}</em>}</button>)}
      <div className="sidebar-bottom"><div className="user-avatar">OW</div><div><b>Operator workspace</b><small>Demo account</small></div><Settings2 size={17}/></div>
    </aside>
    {mobileNav && <button className="scrim" onClick={() => setMobileNav(false)} aria-label="Close navigation"/>}
    <main className="main">
      <header className="topbar"><button className="mobile-menu" onClick={() => setMobileNav(true)}><Menu/></button><div className="crumb">Workspace <span>/</span> {tab}</div><div className="top-actions"><span className="live-dot"/> <span className="today">Today · 14 Dec 2026</span><button className="icon-btn"><Bell size={18}/></button><div className="avatar">OW</div></div></header>
      <div className="content">
        <div className="welcome"><div><div className="eyebrow">MONDAY, 14 DECEMBER 2026</div><h1>{tab === "Overview" ? "Good evening, Operator" : tab}</h1><p>Here’s what’s happening across your branch today.</p></div><button className="primary" onClick={() => setShowNew(true)}><Plus size={17}/> Register vehicle</button></div>
        {tab === "Overview" || tab === "Wash jobs" || tab === "Point of sale" ? <>
          <section className="metrics">
            <article className="metric"><div className="metric-top"><span>Active jobs</span><span className="metric-icon teal"><CarFront size={18}/></span></div><strong>{counts.active}</strong><small><span className="positive"><ArrowUpRight size={13}/> Live</span> across this branch</small></article>
            <article className="metric"><div className="metric-top"><span>Currently washing</span><span className="metric-icon blue"><Droplets size={18}/></span></div><strong>{counts.washing}</strong><small>Attendants on active jobs</small></article>
            <article className="metric"><div className="metric-top"><span>Ready for handover</span><span className="metric-icon amber"><CheckCircle2 size={18}/></span></div><strong>{counts.ready}</strong><small>Awaiting cashier confirmation</small></article>
            <article className="metric"><div className="metric-top"><span>Closed today</span><span className="metric-icon violet"><Wallet size={18}/></span></div><strong>{counts.closed}</strong><small><span className="positive"><ArrowDownRight size={13}/> Updated</span> in this demo</small></article>
          </section>
          <section className="panel">
            <div className="panel-head"><div><h2>Wash floor</h2><p>Track vehicle progress and handovers</p></div><div className="panel-tools"><div className="search"><Search size={16}/><input placeholder="Search plate, vehicle or attendant" value={query} onChange={e=>setQuery(e.target.value)}/></div><button className="filter">All jobs⌄</button></div></div>
            <div className="table-wrap"><table><thead><tr><th>VEHICLE</th><th>SERVICE</th><th>ATTENDANT</th><th>PRICE</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>
              {visible.map(j=><tr key={j.id}><td><b>{j.plate}</b><small>{j.vehicle} · {j.id}</small></td><td>{j.service}<small>{j.branch}</small></td><td>{j.attendant}</td><td className="money">{kes(j.price)}</td><td><span className={"status "+j.status.toLowerCase()}>{j.status}</span></td><td>{j.status==="Assigned"?<button className="small-action" onClick={()=>update(j.id,"Washing")}>Start job</button>:j.status==="Washing"?<button className="small-action" onClick={()=>update(j.id,"Ready")}>Complete</button>:j.status==="Ready"?<button className="small-action" onClick={()=>update(j.id,"Closed")}>Handover</button>:j.status==="Queued"?<button className="small-action" onClick={()=>update(j.id,"Assigned")}>Assign</button>:<span className="muted">—</span>}</td></tr>)}
              {!visible.length && <tr><td colSpan={6} className="empty">No matching jobs found.</td></tr>}
            </tbody></table></div>
            <div className="panel-foot"><span>Showing {visible.length} of {jobs.length} jobs</span><span>Demo data · Not connected to live records</span></div>
          </section>
        </> : <section className="empty-page"><div className="empty-icon"><Clock3 size={25}/></div><h2>{tab} workspace</h2><p>This module is planned for the WashFlow build. It is not wired to live records yet.</p></section>}
      </div>
    </main>
    {showNew && <div className="modal-backdrop" onClick={()=>setShowNew(false)}><div className="modal" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><h2>Register vehicle</h2><p>Create a new wash job for this branch.</p></div><button className="icon-btn" onClick={()=>setShowNew(false)}><X/></button></div><label>Vehicle registration<input value={plate} onChange={e=>setPlate(e.target.value)} placeholder="e.g. KDA 123A"/></label><label>Vehicle / model<input value={vehicle} onChange={e=>setVehicle(e.target.value)} placeholder="e.g. Toyota Prado"/></label><label>Service<select value={service} onChange={e=>setService(e.target.value)}><option>Full wash</option><option>Exterior wash</option><option>Interior + exterior</option><option>Engine wash</option></select></label><label>Price (KES)<input type="number" min="0" value={price} onChange={e=>setPrice(e.target.value)}/></label><div className="modal-actions"><button className="secondary" onClick={()=>setShowNew(false)}>Cancel</button><button className="primary" onClick={addJob}>Create job</button></div></div></div>}
  </div>;
}
