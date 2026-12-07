import {cache} from "react";
import {createClient} from "@supabase/supabase-js";
import {notFound} from "next/navigation";
import {directions} from "../../../lib/catalog.mjs";

const load = cache(async (slug) => {
  if (!/^[0-9a-f-]{36}$/i.test(slug)) return null;
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  const {data:list} = await db.from("makan_lists").select("title,stops").eq("slug",slug).maybeSingle();
  if (!list) return null;
  const {data:places} = await db.from("makan_places").select("id,name,address,lat,lng").in("id",list.stops.map(s=>s.place));
  return {...list,stops:list.stops.map(s=>({...places?.find(p=>p.id===s.place),note:s.note})).filter(s=>s.id)};
});

export async function generateMetadata({params}) {
  const {slug} = await params;
  const list = await load(slug);
  if (!list) return {};
  const description = list.stops.map(s=>s.name).join(" → ");
  return {title:list.title+" | MakanMana",description,openGraph:{title:list.title,description,images:["/list/"+slug+"/opengraph-image"]}};
}

export default async function SharedTrail({params}) {
  const {slug} = await params;
  const list = await load(slug);
  if (!list) notFound();
  return <main className="shared"><a className="wordmark" href="/">MakanMana</a><h1>{list.title}</h1>
    <ol>{list.stops.map((s,i)=><li key={s.id+i}><strong>{s.name}</strong><p>{s.address}</p>{s.note&&<p>{s.note}</p>}</li>)}</ol>
    {list.stops.length>0&&<a className="button primary" href={directions(list.stops)} target="_blank" rel="noreferrer">Open in Google Maps ↗</a>}
  </main>;
}
