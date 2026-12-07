import {ImageResponse} from "next/og";
import {createClient} from "@supabase/supabase-js";
export const size = {width:1200,height:630};
export const contentType = "image/png";
export default async function Image({params}) {
  const {slug} = await params;
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  const {data} = await db.from("makan_lists").select("title").eq("slug",slug).maybeSingle();
  return new ImageResponse(<div style={{width:"100%",height:"100%",background:"#fce8d7",color:"#234635",padding:82,display:"flex",flexDirection:"column",justifyContent:"center",gap:36}}>
    <span style={{fontSize:38}}>MakanMana</span><span style={{fontSize:78,fontWeight:700}}>{data?.title||"Makan trails"}</span>
  </div>,size);
}
