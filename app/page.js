"use client";
import {useEffect,useState} from "react";
import {builtInTags,tagKey,waits,directions,stopsLimit} from "../lib/catalog.mjs";
import SpotPhoto from "./spot-photo";

const empty = {places:[],reports:[],lists:[]};
const fields = (event) => Object.fromEntries(new FormData(event.currentTarget));
const title = (value) => value.split(" / ")[0];

export default function Home() {
  const [data,setData]=useState(empty);
  const [tab,setTab]=useState("Explore");
  const [filter,setFilter]=useState([]);
  const [modal,setModal]=useState(null);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [loadError,setLoadError]=useState("");
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [draft,setDraft]=useState([]);
  const [trailEditor,setTrailEditor]=useState(null);
  const [selectedStop,setSelectedStop]=useState("");
  const [placeTags,setPlaceTags]=useState([]);
  const [customTag,setCustomTag]=useState("");
  const [mapsLink,setMapsLink]=useState("");
  const [spotFields,setSpotFields]=useState({name:"",address:""});
  const [importMessage,setImportMessage]=useState("");
  async function refresh() {
    try {
      const response=await fetch("/api/view",{cache:"no-store"});
      const payload=await response.json();
      if (!response.ok) throw Error(payload.error);
      setData(payload);
      if (payload.user) {
        setModal(current=>current?.type==="signin" ? null : current);
      }
      setLoadError("");
    } catch(e) { setLoadError(e.message||"Unable to load MakanMana."); }
    finally {setLoading(false);}
  }
  useEffect(()=>{
    refresh();
    const url = new URL(location.href);
    const auth = url.searchParams.get("auth");
    if (auth === "error") setNotice("Google sign-in could not be completed. Please try again.");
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
  function show(type,place) {
    setError("");setNotice("");setCustomTag("");setPlaceTags(type==="edit_place" ? place.tags : []);
    if (type==="place"||type==="edit_place") {
      setMapsLink("");
      setSpotFields(type==="edit_place" ? {
        name:place.name,address:place.address,openingHours:place.opening_hours??"",lat:place.lat??undefined,lng:place.lng??undefined
      } : {name:"",address:""});
      setImportMessage("");
    }
    setModal({type,place});
  }
  function requireUser(type,place){show(data.user?type:"signin",place);}
  async function write(action,values,success){
    setBusy(true);setError("");
    try {
      const response=await fetch("/api/"+action,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(values)});
      const result=await response.json();
      if (!response.ok) {
        if ((action==="edit_place"||action==="edit_list")&&response.status===409) await refresh();
        throw Error(result.error);
      }
      if (action==="google") { location.assign(result.url); return true; }
      setModal(null);
      setNotice(success);
      await refresh();
      return true;
    } catch(e){ setError(e.message||"Something went wrong. Please try again.");return false; }
    finally {setBusy(false);}
  }
  async function importSpot() {
    setBusy(true);
    setError("");
    setImportMessage("");
    try {
      const response=await fetch("/api/maps-link",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:mapsLink})});
      const details=await response.json();
      if (!response.ok) throw Error(details.error);
      setSpotFields(current=>({...current,name:details.name,address:details.address||current.address,openingHours:details.openingHours||current.openingHours,lat:details.lat,lng:details.lng}));
      setImportMessage(details.openingHours
        ? "Opening hours suggested from OpenStreetMap. Check them before saving."
        : details.addressSource==="openstreetmap"
        ? "Address suggested from OpenStreetMap. Check it before saving."
        : details.address?"Check the imported name and address before saving.":"Name imported. Check it and add the address or landmark.");
    } catch (cause) {
      setError(cause.message||"Unable to read this Google Maps link.");
    } finally {
      setBusy(false);
    }
  }
  const places=data.places.map(p=>({...p,
    queue:data.reports.find(r=>r.place_id===p.id&&r.kind==="queue"),
    closure:data.reports.find(r=>r.place_id===p.id&&r.kind==="closure")
  }));
  const availableTags=new Map(builtInTags.map(tag=>[tagKey(tag),tag]));
  for (const place of places) {
    for (const tag of place.tags) {
      if (!availableTags.has(tagKey(tag))) availableTags.set(tagKey(tag),tag);
    }
  }
  const shown=places.filter(p=>filter.every(key=>!availableTags.has(key)||p.tags.some(tag=>tagKey(tag)===key)));
  const builtInKeys=new Set(builtInTags.map(tagKey));
  const editableTags=[...builtInTags,...placeTags.filter(tag=>!builtInKeys.has(tagKey(tag)))];
  function updatePlaceTag(tag,allowRemove) {
    const trimmed=tag.trim().replace(/\s+/g," ");
    if (!trimmed||trimmed.length>48) return;
    setError("");
    const key=tagKey(trimmed);
    if (placeTags.some(value=>tagKey(value)===key)) {
      if (allowRemove) setPlaceTags(placeTags.filter(value=>tagKey(value)!==key));
      return;
    }
    if (placeTags.length>=20) {setError("You can add up to 20 tags per food spot.");return;}
    setPlaceTags([...placeTags,availableTags.get(key)||trimmed]);
  }
  function addCustomTag() {
    updatePlaceTag(customTag,false);
    setCustomTag("");
  }
  const byId=Object.fromEntries(places.map(p=>[p.id,p]));
  function addStop(p){
    if(draft.some(s=>s.place===p.id)){setNotice(p.name+" is already in your trail.");return;}
    if(draft.length>=stopsLimit){setNotice("This trail already has four stops.");return;}
    if(!trailEditor) setTrailEditor({title:"",is_public:false});
    setDraft([...draft,{place:p.id,note:""}]);setNotice(p.name+" added to your trail.");setModal(null);
  }
  function openTrailEditor(trail=null) {
    if (!data.user) { show("signin"); return; }
    setError("");
    setSelectedStop("");
    setTrailEditor(trail ? {slug:trail.slug,revision:trail.revision,title:trail.title,is_public:trail.is_public}
      : {title:"",is_public:false});
    setDraft(trail?.stops||[]);
  }
  function closeTrailEditor() {
    setTrailEditor(null);
    setDraft([]);
    setSelectedStop("");
    setError("");
  }
  async function saveTrail(event) {
    event.preventDefault();
    if (!data.user) { show("signin"); return; }
    if (!trailEditor||!draft.length) return;
    const editing=!!trailEditor.slug;
    const saved=await write(editing?"edit_list":"list",{
      slug:trailEditor.slug,revision:trailEditor.revision,title:trailEditor.title,
      public:trailEditor.is_public,stops:draft
    },editing?"Trail updated.":"Trail saved.");
    if (saved) closeTrailEditor();
  }
  function shift(index,delta) {
    const next=[...draft];[next[index],next[index+delta]]=[next[index+delta],next[index]];setDraft(next);
  }
  const trailLink=stops=>directions(stops.map(s=>byId[s.place]).filter(Boolean));
  const submit=(action,message,extra={})=> (event)=>{event.preventDefault();write(action,{...fields(event),...extra},message);};
  return <>
    <header className="top"><div className="bar"><a href="/" className="wordmark"><img src="/icon-192.png" alt=""/>MakanMana</a>
      <nav aria-label="Main navigation">{["Explore","My trails"].map(t=><button key={t} aria-current={tab===t?"page":undefined} onClick={()=>{setTab(t);setError("");}}>{t}</button>)}</nav>
      <button className="button account" onClick={()=>show(data.user?"profile":"signin")}>{data.user?(data.handle?"@"+data.handle:"My account"):"Sign in"}</button>
    </div></header>
    <main className="shell">
      {tab==="Explore"&&<>
        <section className="hero"><div className="hero-copy"><h1>Where to <em>makan?</em></h1><p>Find a food spot, check the queue, and plan your next makan trail.</p>
        </div><img className="hero-logo" src="/logo.jpg" alt="MakanMana logo"/></section>
        <div className="discovery"><div><h2>Explore food spots</h2><p className="muted">Dietary tags are community-submitted. Confirm with the venue before visiting.</p></div>
          <button className="button primary" onClick={()=>requireUser("place")}>＋ Add a food spot</button></div>
        <div className="filters" aria-label="Food spot filters">
          {[...availableTags].map(([key,tag])=><button key={key} className="chip" aria-pressed={filter.includes(key)} onClick={()=>setFilter(filter.includes(key)?filter.filter(value=>value!==key):[...filter,key])}>{tag}</button>)}
        </div>
        <div className="results"><span>{loading?"Loading food spots…":shown.length+" food "+(shown.length===1?"spot":"spots")}</span></div>
        {loadError&&<p className="empty" role="alert">{loadError} <button className="button" onClick={refresh}>Retry</button></p>}
        {!loading&&!loadError&&shown.length===0&&<div className="empty"><h3>{places.length?"No matching spots":"Add your first food spot"}</h3><p>{places.length?"Try clearing the filters.":"Pin a favourite kopitiam, roadside stall, or neighbourhood restaurant."}</p></div>}
        <div className="cards">{shown.map(p=><article className="card" key={p.id}>
          {data.googlePhotos&&<SpotPhoto id={p.id} name={p.name}/>}
          {(p.venue||p.closure)&&<div className="card-head">{p.venue&&<span>{title(p.venue)}</span>}{p.closure&&<span className="status closure">Closure reported</span>}</div>}
          <h3><button className="text-button" onClick={()=>show("details",p)}>{p.name}</button></h3><p>{p.address}</p>
          {p.opening_hours&&<p className="muted">Opening hours · {p.opening_hours}</p>}
          {p.tags.length>0&&<div className="tags">{p.tags.map(tag=><span key={tag}>{availableTags.get(tagKey(tag))}</span>)}</div>}
          {p.queue&&<p className="muted">Reported wait · {p.queue.detail}</p>}
          {p.peak&&<p className="muted">Usually busy · {p.peak}</p>}
          {p.note&&<p className="place-note"><strong>Note</strong> · {p.note}</p>}
          <div className="card-actions"><button className="button" onClick={()=>addStop(p)}>＋ Trail</button><a className="button" href={directions([p])} target="_blank" rel="noreferrer">Directions ↗</a><button className="button" onClick={()=>requireUser("edit_place",p)}>Edit</button></div>
        </article>)}</div>
      </>}
      {tab==="My trails"&&<section className="secondary"><h1>My trails</h1>
        {!trailEditor&&<button className="button primary trail-create" onClick={()=>openTrailEditor()}>＋ New food trail</button>}
        {trailEditor&&<article className="card">
          <h2>{trailEditor.slug?"Edit food trail":"New food trail"}</h2>
          <form onSubmit={saveTrail}>
            <label>Trail name<input name="title" required maxLength={100} value={trailEditor.title} onChange={e=>setTrailEditor({...trailEditor,title:e.target.value})}/></label>
            {draft.length<stopsLimit&&<div className="row">
              <label>Add a food spot
                <select value={selectedStop} onChange={e=>setSelectedStop(e.target.value)}>
                  <option value="">Choose a food spot</option>
                  {places.filter(p=>!draft.some(stop=>stop.place===p.id)).map(p=><option key={p.id} value={p.id}>{p.name} · {p.address}</option>)}
                </select>
              </label>
              <button type="button" className="button" disabled={!byId[selectedStop]||busy} onClick={()=>{addStop(byId[selectedStop]);setSelectedStop("");}}>Add stop</button>
            </div>}
            {!draft.length&&<p className="muted">Add at least one food spot to save your trail.</p>}
            {draft.length>0&&<ol className="stops">{draft.map((s,i)=><li key={s.place}><div><strong>{byId[s.place]?.name||"Food spot unavailable"}</strong><div className="row">
              <button type="button" className="button" disabled={!i||busy} onClick={()=>shift(i,-1)} aria-label="Move stop up">↑</button>
              <button type="button" className="button" disabled={i===draft.length-1||busy} onClick={()=>shift(i,1)} aria-label="Move stop down">↓</button>
              <button type="button" className="button" disabled={busy} onClick={()=>setDraft(draft.filter((_,j)=>j!==i))}>Remove</button>
            </div></div><input aria-label="Dish or stop note" placeholder="Dish or stop note" maxLength={280} value={s.note||""} onChange={e=>setDraft(draft.map((x,j)=>i===j?{...x,note:e.target.value}:x))}/></li>)}</ol>}
            <label className="check"><input type="checkbox" checked={trailEditor.is_public} onChange={e=>setTrailEditor({...trailEditor,is_public:e.target.checked})}/> Allow anyone with the link to view</label>
            <div className="row">
              <button className="button primary" disabled={busy||!draft.length}>{trailEditor.slug?"Save changes":"Save trail"}</button>
              <button type="button" className="button" disabled={busy} onClick={closeTrailEditor}>Cancel</button>
              {trailLink(draft)&&<a className="button" href={trailLink(draft)} target="_blank" rel="noreferrer">Open in Google Maps ↗</a>}
            </div>
          </form>
        </article>}
        {data.lists?.map(l=><article className="card" key={l.slug}><h3>{l.title}</h3><p>{l.stops.map(s=>byId[s.place]?.name).filter(Boolean).join(" → ")}</p><div className="row">
          {trailLink(l.stops)&&<a className="button" href={trailLink(l.stops)} target="_blank" rel="noreferrer">Open in Google Maps ↗</a>}
          {l.is_public&&<button className="button" onClick={()=>show("share_list",{url:new URL("/list/"+l.slug,location.origin).href})}>Share page</button>}
          <button className="button" disabled={busy||!!trailEditor} onClick={()=>openTrailEditor(l)}>Edit</button>
          <button className="button" disabled={busy||trailEditor?.slug===l.slug} onClick={()=>show("delete_list",l)}>Delete</button>
        </div></article>)}
      </section>}
      {error&&!modal&&<p className="notice" role="alert">{error}</p>}
    </main>
    {notice&&<div className="notice toast" role="status">{notice}<button className="text-button" aria-label="Dismiss" onClick={()=>setNotice("")}>×</button></div>}
    {modal&&<div className="overlay" onClick={e=>{if(e.target===e.currentTarget)setModal(null);}}><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <button className="text-button close" aria-label="Close" onClick={()=>setModal(null)}>×</button>
      <h2 id="dialog-title">{{signin:"Sign in",profile:"Your account",place:"Add a food spot",edit_place:"Edit food spot",queue:"How long is the wait?",closure:"Report a closure",details:modal.place?.name,share_list:"Share trail",delete_list:"Delete this trail?"}[modal.type]}</h2>
      {error&&<p className="notice" role="alert">{error}</p>}
      {modal.type==="signin"&&<button className="button primary" disabled={busy} onClick={()=>write("google",{},"")}>Continue with Google</button>}
      {modal.type==="profile"&&<><form onSubmit={e=>{e.preventDefault();write("profile",fields(e),"Handle saved.");}}><label>MakanMana handle<input name="handle" pattern="[a-z0-9_]{3,24}" required defaultValue={data.handle} placeholder="e.g. farah_eats" autoFocus/></label><p className="muted">3–24 lowercase letters, digits, or underscores.</p><button className="button primary" disabled={busy}>Save handle</button></form>
        <button className="button" disabled={busy} onClick={()=>write("logout",{},"Signed out.")}>Sign out</button></>}
      {(modal.type==="place"||modal.type==="edit_place")&&<form onSubmit={submit(
        modal.type,modal.type==="place"?"Food spot added.":"Food spot updated.",
        {tags:placeTags,place:modal.place?.id,revision:modal.place?.revision}
      )}>
        <label>Google Maps link (optional)<input type="url" value={mapsLink} onChange={e=>setMapsLink(e.target.value)} placeholder="Paste a place or share link" maxLength={2048}/></label>
        <button className="button" type="button" disabled={busy||!mapsLink.trim()} onClick={importSpot}>Fill from Google Maps</button>
        {importMessage&&<p role="status" className="muted">{importMessage}</p>}
        <label>Name<input name="name" value={spotFields.name} onChange={e=>setSpotFields({...spotFields,name:e.target.value,lat:undefined,lng:undefined})} required minLength={2} maxLength={100} autoFocus/></label>
        <label>Address or landmark<input name="address" value={spotFields.address} onChange={e=>setSpotFields({...spotFields,address:e.target.value,...(modal.type==="edit_place"&&{lat:undefined,lng:undefined})})} required minLength={3} maxLength={240}/></label>
        <label>Opening hours (optional)<input name="opening_hours" value={spotFields.openingHours??""} onChange={e=>setSpotFields({...spotFields,openingHours:e.target.value})} placeholder="e.g. Mon–Sat, 9 am–8 pm" maxLength={240}/></label>
        {spotFields.lat!==undefined&&<><input type="hidden" name="lat" value={spotFields.lat}/><input type="hidden" name="lng" value={spotFields.lng}/></>}
        <div className="tags" aria-label="Selected food spot tags">{editableTags.map(tag=><button type="button" key={tagKey(tag)} className="chip" aria-pressed={placeTags.some(value=>tagKey(value)===tagKey(tag))} onClick={()=>updatePlaceTag(tag,true)}>{tag}</button>)}</div>
        <label>Custom tag<input value={customTag} maxLength={48} onChange={e=>setCustomTag(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();addCustomTag();}}}/></label>
        <button type="button" className="button" disabled={!customTag.trim()} onClick={addCustomTag}>Add tag</button>
        <label>Typical peak hours<input name="peak" defaultValue={modal.place?.peak??""} placeholder="e.g. Weekdays, noon–2 pm" maxLength={100}/></label>
        <fieldset className="place-others"><legend>Others</legend>
          <label>Note<textarea name="note" rows={3} maxLength={280} defaultValue={modal.place?.note??""}/></label>
        </fieldset>
        <button className="button primary" disabled={busy}>{modal.type==="place"?"Add food spot":"Save changes"}</button>
      </form>}
      {modal.type==="queue"&&<div className="row">{waits.map(w=><button className="button" key={w} disabled={busy} onClick={()=>write("queue",{place:modal.place.id,detail:w},"Queue update posted for 75 minutes.")}>{w}</button>)}</div>}
      {modal.type==="closure"&&<form onSubmit={submit("closure","Closure report posted.",{place:modal.place.id})}><label>Reason<input name="detail" required maxLength={180} autoFocus/></label><label>Expires in (hours)<input name="hours" type="number" min={1} max={168} defaultValue={4} required/></label><button className="button primary" disabled={busy}>Post closure report</button></form>}
      {modal.type==="share_list"&&<form onSubmit={async event=>{
        event.preventDefault();
        setError("");
        try {
          await navigator.clipboard.writeText(modal.place.url);
          setNotice("Trail link copied.");
        } catch {
          setError("Select the link to copy it manually.");
        }
      }}>
        <label>Public trail link<input value={modal.place.url} readOnly autoFocus onFocus={event=>event.currentTarget.select()}/></label>
        <button className="button primary">Copy link</button>
      </form>}
      {modal.type==="delete_list"&&<><p>{modal.place.title}</p><button className="button primary" disabled={busy} onClick={()=>write("delete_list",{slug:modal.place.slug},"Trail deleted.")}>Delete trail</button></>}
      {modal.type==="details"&&<><p>{modal.place.address}</p>
        {modal.place.opening_hours&&<p>Opening hours · {modal.place.opening_hours}</p>}
        {modal.place.note&&<p className="place-note">{modal.place.note}</p>}
        {modal.place.closure&&<p className="notice">Community closure report · {modal.place.closure.detail}</p>}
        {modal.place.queue&&<p>Reported wait · {modal.place.queue.detail}</p>}
        {modal.place.peak&&<p>Usually busy · {modal.place.peak}</p>}
        <div className="row"><button className="button" onClick={()=>addStop(modal.place)}>＋ Trail</button>
        <button className="button" onClick={()=>requireUser("queue",modal.place)}>Report queue</button><button className="button" onClick={()=>requireUser("closure",modal.place)}>Report closure</button>
        <a className="button primary" href={directions([modal.place])} target="_blank" rel="noreferrer">Open in Google Maps ↗</a></div></>}
    </section></div>}
    <footer><span>MakanMana</span><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">Place data © OpenStreetMap contributors</a></footer>
  </>;
}
