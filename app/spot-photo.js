"use client";

import {useState} from "react";

export default function SpotPhoto({id,name}) {
  const [photo,setPhoto]=useState(null);
  const [message,setMessage]=useState("");
  const [loading,setLoading]=useState(false);

  async function loadPhoto() {
    setLoading(true);
    setMessage("");
    try {
      const response=await fetch("/api/spot-photo",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id})
      });
      const result=await response.json();
      if (!response.ok) throw Error(result.error);
      if (result.photo) setPhoto(result.photo);
      else setMessage("No Google Maps photo found for this spot.");
    } catch (cause) {
      setMessage(cause.message||"Could not load a photo.");
    } finally {
      setLoading(false);
    }
  }

  if (photo) return <figure className="spot-photo">
    <img src={photo.url} alt={"Photo of "+name+" from Google Maps"} loading="lazy" referrerPolicy="no-referrer"
      onError={()=>{setPhoto(null);setMessage("This photo is unavailable. Try again.");}}/>
    <figcaption><span className="google-maps-attribution">Google Maps</span>
      {photo.authors.map((author,index)=><span key={index}>
        {author.url ? <a href={author.url} target="_blank" rel="noreferrer">{author.name}</a> : author.name}
      </span>)}
    </figcaption>
  </figure>;

  return <div className="spot-photo">
    <button className="button" type="button" onClick={loadPhoto} disabled={loading}>{loading?"Loading photo…":"View Google Maps photo"}</button>
    {message&&<p className="muted" role="status">{message}</p>}
  </div>;
}
