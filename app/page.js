"use client";
import {useEffect,useRef,useState} from "react";
import {diets,venues,waits,directions,stopsLimit} from "../lib/catalog.mjs";

const empty = {places:[],reports:[],lists:[],inbox:[]};
const fields = (event) => Object.fromEntries(new FormData(event.currentTarget));
const title = (value) => value.split(" / ")[0];

function PlaceMap({places,onPick}) {
  const container = useRef(null);
  const map = useRef(null);
  const [ready,setReady] = useState(false);
  const [error,setError] = useState(false);
  useEffect(()=>{
    let live=true;
    import("leaflet").then(({default:L})=>{
      if (!live) return;
      const instance=L.map(container.current).setView([3.139,101.6869],11);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{
        maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(instance).on("tileerror",()=>{if(live)setError(true);});
      map.current={L,instance,layer:L.layerGroup().addTo(instance)};
      setReady(true);
    }).catch(()=>{if(live)setError(true);});
    return ()=>{live=false;map.current?.instance.remove();map.current=null;};
  },[]);
  useEffect(()=>{
    if (!ready||!map.current) return;
    const {L,instance,layer}=map.current;
    layer.clearLayers();
    for (const p of places) {
      const colour=p.closure?"#a84a2a":"#97702a";
      const marker=L.circleMarker([p.lat,p.lng],{radius:9,color:"#fff",weight:2,fillColor:colour,fillOpacity:1}).addTo(layer);
      const label=document.createElement("span");
      label.textContent=p.name;
      marker.bindTooltip(label).on("click",()=>onPick(p));
    }
    if (places.length) instance.fitBounds(L.latLngBounds(places.map(p=>[p.lat,p.lng])).pad(0.2),{maxZoom:15});
  },[places,onPick,ready]);
  return <><div className="map" ref={container} aria-label="Food spot map"/>{error&&<p className="muted">Some map tiles are unavailable. The venue list is still available.</p>}</>;
}

export default function Home() {
  const [data,setData]=useState(empty);
  const [tab,setTab]=useState("Explore");
  const [search,setSearch]=useState("");
  const [filter,setFilter]=useState([]);
  const [venue,setVenue]=useState("");
  const [map,setMap]=useState(false);
  const [modal,setModal]=useState(null);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [loadError,setLoadError]=useState("");
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [email,setEmail]=useState("");
  const [draft,setDraft]=useState([]);
  const [placeTags,setPlaceTags]=useState([]);
  const [coords,setCoords]=useState(null);
  async function refresh() {
    try {
      const response=await fetch("/api/view",{cache:"no-store"});
      const payload=await response.json();
      if (!response.ok) throw Error(payload.error);
      setData(payload);
      if (payload.user) {
        setModal(current=>["signin","code"].includes(current?.type) ? null : current);
      }
      setLoadError("");
    } catch(e) { setLoadError(e.message||"Unable to load MakanMana."); }
    finally {setLoading(false);}
  }
  useEffect(()=>{
    refresh();
    const url = new URL(location.href);
    const auth = url.searchParams.get("auth");
    if (auth === "error") setNotice("Sign-in link expired or was opened in a different browser. Request a new email.");
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("makanmana-auth");
    if (channel) channel.onmessage = () => refresh();
    if (auth === "complete") channel?.postMessage("signed-in");
    if (auth) {
      url.searchParams.delete("auth");
      history.replaceState(history.state,"",url);
    }
    window.addEventListener("focus",refresh);
    const interval=setInterval(refresh,60000);
    return ()=>{
      clearInterval(interval);
      window.removeEventListener("focus",refresh);
      channel?.close();
    };
  },[]);
  useEffect(()=>{
    if (!modal) return;
    const close=(event)=>{if(event.key==="Escape")setModal(null);};
    window.addEventListener("keydown",close);
    return ()=>window.removeEventListener("keydown",close);
  },[modal]);
  function show(type,place) {setError("");setNotice("");setCoords(null);setPlaceTags([]);setModal({type,place});}
  function requireUser(type,place){show(data.user?type:"signin",place);}
  async function write(action,values,success,keepOpen=false){
    setBusy(true);setError("");
    try {
      const response=await fetch("/api/"+action,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(values)});
      const result=await response.json();
      if (!response.ok) throw Error(result.error);
      if (!keepOpen) setModal(null);
      setNotice(success);
      if(action!=="request") await refresh();
      return true;
    } catch(e){ setError(e.message||"Something went wrong. Please try again.");return false; }
    finally {setBusy(false);}
  }
  const places=data.places.map(p=>({...p,
    queue:data.reports.find(r=>r.place_id===p.id&&r.kind==="queue"),
    closure:data.reports.find(r=>r.place_id===p.id&&r.kind==="closure")
  }));
  const shown=places.filter(p=>(p.name+" "+p.address).toLowerCase().includes(search.toLowerCase())&&(!venue||p.venue===venue)&&filter.every(tag=>p.tags.includes(tag)));
  const byId=Object.fromEntries(places.map(p=>[p.id,p]));
  function addStop(p){
    if(draft.some(s=>s.place===p.id)){setNotice(p.name+" is already in your trail.");return;}
    if(draft.length>=stopsLimit){setNotice("This trail already has four stops.");return;}
    setDraft([...draft,{place:p.id,note:""}]);setNotice(p.name+" added to your trail.");setModal(null);
  }
  function shift(index,delta) {
    const next=[...draft];[next[index],next[index+delta]]=[next[index+delta],next[index]];setDraft(next);
  }
  const trailLink=stops=>directions(stops.map(s=>byId[s.place]).filter(Boolean));
  const submit=(action,message,extra={})=> (event)=>{event.preventDefault();write(action,{...fields(event),...extra},message);};
  return <>
    <header className="top"><div className="bar"><a href="/" className="wordmark"><img src="/icon-192.png" alt=""/>MakanMana</a>
      <nav aria-label="Main navigation">{["Explore","My trails","Inbox"].map(t=><button key={t} aria-current={tab===t?"page":undefined} onClick={()=>{setTab(t);setError("");}}>{t}{t==="Inbox"&&data.inbox?.length>0&&<span className="count">{data.inbox.length}</span>}</button>)}</nav>
      <button className="button account" onClick={()=>show(data.user?"profile":"signin")}>{data.user?(data.handle?"@"+data.handle:"My account"):"Sign in"}</button>
    </div></header>
    <main className="shell">
      {tab==="Explore"&&<>
        <section className="hero"><div className="hero-copy"><h1>Where to <em>makan?</em></h1><p>Find a food spot, check the queue, and plan your next makan trail.</p>
          <label className="search"><span aria-hidden="true">⌕</span><input aria-label="Search food spots or areas" placeholder="Search food spots or areas" value={search} onChange={e=>setSearch(e.target.value)}/></label>
        </div><img className="hero-logo" src="/logo.jpg" alt="MakanMana logo"/></section>
        <div className="discovery"><div><h2>Explore food spots</h2><p className="muted">Dietary tags are community-submitted. Confirm with the venue before visiting.</p></div>
          <button className="button primary" onClick={()=>requireUser("place")}>＋ Add a food spot</button></div>
        <div className="filters" aria-label="Food spot filters">
          {diets.map(d=><button key={d} className="chip" aria-pressed={filter.includes(d)} onClick={()=>setFilter(filter.includes(d)?filter.filter(x=>x!==d):[...filter,d])}>{d}</button>)}
          <select aria-label="Venue type" value={venue} onChange={e=>setVenue(e.target.value)}><option value="">All venue types</option>{venues.map(v=><option key={v}>{v}</option>)}</select>
        </div>
        <div className="results"><span>{loading?"Loading food spots…":shown.length+" food "+(shown.length===1?"spot":"spots")}</span><button className="button" aria-pressed={map} onClick={()=>setMap(!map)}>{map?"Hide map":"Show map"}</button></div>
        {map&&<PlaceMap places={shown} onPick={p=>show("details",p)}/>}
        {loadError&&<p className="empty" role="alert">{loadError} <button className="button" onClick={refresh}>Retry</button></p>}
        {!loading&&!loadError&&shown.length===0&&<div className="empty"><h3>{places.length?"No matching spots":"Add your first food spot"}</h3><p>{places.length?"Try a broader search or clear the filters.":"Pin a favourite kopitiam, roadside stall, or neighbourhood restaurant."}</p></div>}
        <div className="cards">{shown.map(p=><article className="card" key={p.id}>
          <div className="card-head"><span>{title(p.venue)}</span><span className={p.closure?"status closure":"status"}>{p.closure?"Closure reported":"Hours unverified"}</span></div>
          <h3><button className="text-button" onClick={()=>show("details",p)}>{p.name}</button></h3><p>{p.address}</p>
          {p.tags.length>0&&<div className="tags">{p.tags.map(tag=><span key={tag}>{tag}</span>)}</div>}
          {p.queue&&<p className="muted">Reported wait · {p.queue.detail}</p>}
          {p.peak&&<p className="muted">Usually busy · {p.peak}</p>}
          <div className="card-actions"><button className="button" onClick={()=>addStop(p)}>＋ Trail</button><button className="button" onClick={()=>requireUser(data.handle?"send":"profile",p)}>Recommend</button><a className="button" href={directions([p])} target="_blank" rel="noreferrer">Directions ↗</a></div>
        </article>)}</div>
      </>}
      {tab==="My trails"&&<section className="secondary"><h1>My trails</h1>
        <div className="card"><h2>Plan a trail</h2>
          {!draft.length?<p>Add food spots from Explore to start a trail.</p>:<form onSubmit={event=>{event.preventDefault();if(!data.user){show("signin");return;}write("list",{...fields(event),public:new FormData(event.currentTarget).has("public"),stops:draft},"Trail saved.").then(ok=>{if(ok)setDraft([]);});}}>
            <label>Trail name<input name="title" required maxLength={100}/></label>
            <ol className="stops">{draft.map((s,i)=><li key={s.place}><div><strong>{byId[s.place]?.name}</strong><div className="row"><button type="button" className="button" disabled={!i} onClick={()=>shift(i,-1)} aria-label="Move stop up">↑</button><button type="button" className="button" disabled={i===draft.length-1} onClick={()=>shift(i,1)} aria-label="Move stop down">↓</button><button type="button" className="button" onClick={()=>setDraft(draft.filter(x=>x.place!==s.place))}>Remove</button></div></div>
              <input aria-label="Dish or stop note" placeholder="Dish or stop note" maxLength={280} value={s.note} onChange={e=>setDraft(draft.map((x,j)=>i===j?{...x,note:e.target.value}:x))}/></li>)}</ol>
            <label className="check"><input type="checkbox" name="public"/> Allow anyone with the link to view</label>
            <div className="row"><button className="button primary" disabled={busy}>Save trail</button><a className="button" href={trailLink(draft)} target="_blank" rel="noreferrer">Open in Google Maps ↗</a></div>
          </form>}
        </div>
        {data.lists?.map(l=><article className="card" key={l.slug}><h3>{l.title}</h3><p>{l.stops.map(s=>byId[s.place]?.name).filter(Boolean).join(" → ")}</p><div className="row"><a className="button" href={trailLink(l.stops)} target="_blank" rel="noreferrer">Open in Google Maps ↗</a>{l.is_public&&<a className="button" href={"/list/"+l.slug}>Share page</a>}<button className="button" onClick={()=>show("delete_list",l)}>Delete</button></div></article>)}
      </section>}
      {tab==="Inbox"&&<section className="secondary"><h1>Inbox</h1>
        {!data.user?<div className="empty"><p>Sign in to receive recommendations from friends.</p><button className="button primary" onClick={()=>show("signin")}>Sign in</button></div>:<>
          <p>{data.handle?"Share @"+data.handle+" with friends so they can send you food spots.":"Set a handle so friends can send you recommendations."} <button className="button" onClick={()=>show("profile")}>{data.handle?"Edit handle":"Set handle"}</button></p>
          {data.inbox?.length?<div className="cards">{data.inbox.map(r=><article className="card" key={r.id}><p>From @{r.sender}</p><h3>{byId[r.place_id]?.name||"Food spot"}</h3>{r.note&&<p>{r.note}</p>}{byId[r.place_id]&&<button className="button" onClick={()=>show("details",byId[r.place_id])}>View food spot</button>}</article>)}</div>:<div className="empty">No recommendations yet.</div>}
        </>}
      </section>}
      {error&&!modal&&<p className="notice" role="alert">{error}</p>}
    </main>
    {notice&&<div className="notice toast" role="status">{notice}<button className="text-button" aria-label="Dismiss" onClick={()=>setNotice("")}>×</button></div>}
    {modal&&<div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setModal(null);}}><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <button className="text-button close" aria-label="Close" onClick={()=>setModal(null)}>×</button>
      <h2 id="dialog-title">{{signin:"Sign in",code:"Check your email",profile:"Your account",place:"Add a food spot",send:"Send a recommendation",queue:"How long is the wait?",closure:"Report a closure",details:modal.place?.name,delete_list:"Delete this trail?"}[modal.type]}</h2>
      {error&&<p className="notice" role="alert">{error}</p>}
      {modal.type==="signin"&&<form onSubmit={e=>{e.preventDefault();const values=fields(e);setEmail(values.email);write("request",values,"",true).then(ok=>{if(ok)setModal({type:"code"});});}}>
        <label>Email<input name="email" type="email" placeholder="you@example.com" autoComplete="email" autoFocus required maxLength={254}/></label><button className="button primary" disabled={busy}>Send sign-in email</button></form>}
      {modal.type==="code"&&<>
        <p>Open the newest sign-in email sent to <strong>{email}</strong> and click its link in this browser. If it opens a new tab, this tab will sign in too.</p>
        <details>
          <summary>My email has a code</summary>
          <form onSubmit={submit("verify","You’re signed in.",{email})}>
            <label>One-time code<input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required/></label>
            <button className="button primary" disabled={busy}>Verify code</button>
          </form>
        </details>
        <button type="button" className="button" disabled={busy} onClick={()=>write("request",{email},"A new sign-in email was sent.",true)}>Resend email</button>
      </>}
      {modal.type==="profile"&&<><form onSubmit={e=>{e.preventDefault();write("profile",fields(e),"Handle saved.").then(ok=>{if(ok&&modal.place)show("send",modal.place);});}}><label>MakanMana handle<input name="handle" pattern="[a-z0-9_]{3,24}" required defaultValue={data.handle} placeholder="e.g. farah_eats" autoFocus/></label><p className="muted">3–24 lowercase letters, digits, or underscores.</p><button className="button primary" disabled={busy}>Save handle</button></form>
        <button className="button" disabled={busy} onClick={()=>write("logout",{},"Signed out.")}>Sign out</button></>}
      {modal.type==="place"&&<form onSubmit={submit("place","Food spot added.",{tags:placeTags})}>
        <label>Name<input name="name" required minLength={2} maxLength={100} autoFocus/></label>
        <label>Address or landmark<input name="address" required minLength={3} maxLength={240}/></label>
        <label>Venue type<select name="venue" required>{venues.map(v=><option key={v}>{v}</option>)}</select></label>
        <div className="coordinates"><label>Latitude<input name="lat" type="number" step="any" min={-90} max={90} required key={"lat"+coords?.lat} defaultValue={coords?.lat}/></label><label>Longitude<input name="lng" type="number" step="any" min={-180} max={180} required key={"lng"+coords?.lng} defaultValue={coords?.lng}/></label></div>
        <button className="button" type="button" onClick={()=>navigator.geolocation?.getCurrentPosition(({coords})=>setCoords({lat:coords.latitude,lng:coords.longitude}),()=>setError("Location unavailable. Enter the coordinates instead."))}>Use my location</button>
        <div className="tags">{diets.map(tag=><button type="button" key={tag} className="chip" aria-pressed={placeTags.includes(tag)} onClick={()=>setPlaceTags(placeTags.includes(tag)?placeTags.filter(x=>x!==tag):[...placeTags,tag])}>{tag}</button>)}</div>
        <label>Typical peak hours<input name="peak" placeholder="e.g. Weekdays, noon–2 pm" maxLength={100}/></label>
        <button className="button primary" disabled={busy}>Add food spot</button>
      </form>}
      {modal.type==="send"&&<form onSubmit={submit("send","Recommendation sent.",{place:modal.place.id})}><p>{modal.place.name}</p><label>Friend’s handle<input name="handle" required maxLength={25} placeholder="@farah" autoFocus/></label><label>Note<textarea name="note" maxLength={280} placeholder="What should they order?"/></label><button className="button primary" disabled={busy}>Send recommendation</button></form>}
      {modal.type==="queue"&&<div className="row">{waits.map(w=><button className="button" key={w} disabled={busy} onClick={()=>write("queue",{place:modal.place.id,detail:w},"Queue update posted for 75 minutes.")}>{w}</button>)}</div>}
      {modal.type==="closure"&&<form onSubmit={submit("closure","Closure report posted.",{place:modal.place.id})}><label>Reason<input name="detail" required maxLength={180} autoFocus/></label><label>Expires in (hours)<input name="hours" type="number" min={1} max={168} defaultValue={4} required/></label><button className="button primary" disabled={busy}>Post closure report</button></form>}
      {modal.type==="delete_list"&&<><p>{modal.place.title}</p><button className="button primary" disabled={busy} onClick={()=>write("delete_list",{slug:modal.place.slug},"Trail deleted.")}>Delete trail</button></>}
      {modal.type==="details"&&<><p>{modal.place.address}</p>
        {modal.place.closure&&<p className="notice">Community closure report · {modal.place.closure.detail}</p>}
        {modal.place.queue&&<p>Reported wait · {modal.place.queue.detail}</p>}
        {modal.place.peak&&<p>Usually busy · {modal.place.peak}</p>}
        <div className="row"><button className="button" onClick={()=>addStop(modal.place)}>＋ Trail</button>
        <button className="button" onClick={()=>requireUser(data.handle?"send":"profile",modal.place)}>Recommend</button>
        <button className="button" onClick={()=>requireUser("queue",modal.place)}>Report queue</button><button className="button" onClick={()=>requireUser("closure",modal.place)}>Report closure</button>
        <a className="button primary" href={directions([modal.place])} target="_blank" rel="noreferrer">Open in Google Maps ↗</a></div></>}
    </section></div>}
    <footer><span>MakanMana</span><span>Food spots worth sharing.</span></footer>
  </>;
}
