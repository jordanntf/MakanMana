import {createHmac} from "node:crypto";
import {database} from "../../../lib/database";
import {findGooglePhoto} from "../../../lib/google-spot-photo.mjs";

const reply=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});

export async function POST(request) {
  const origin=URL.parse(request.headers.get("origin")||"");
  if (!origin||origin.host!==request.headers.get("host")) return reply({error:"Invalid request origin."},403);
  const key=process.env.GOOGLE_PLACES_API_KEY;
  const secret=process.env.RATE_LIMIT_SECRET;
  if (!key||!secret) return reply({error:"Google Maps photos are unavailable."},503);
  if (Number(request.headers.get("content-length"))>1024) return reply({error:"Invalid food spot."},400);
  const {id}=await request.json().catch(()=>null)??{};
  if (typeof id!=="string"||!(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i).test(id)) return reply({error:"Invalid food spot."},400);

  const db=await database();
  const ip=request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim()||"local";
  for (const [scope,bucket] of [["request_email","spot-photos:"+ip],["request_ip","spot-photos:project"]]) {
    const identity=createHmac("sha256",secret).update(bucket).digest("hex");
    const result=await db.rpc("makan_auth_rate",{secret,scope,identity});
    if (result.error) return reply({error:"Google Maps photos are temporarily unavailable."},503);
    if (!result.data) return reply({error:"Photo lookup limit reached. Try again in a few minutes."},429);
  }
  const {data:spot,error}=await db.from("makan_places").select("name,address,lat,lng").eq("id",id).maybeSingle();
  if (error) return reply({error:"Could not load this food spot."},503);
  if (!spot) return reply({error:"Food spot not found."},404);
  try {
    return reply({photo:await findGooglePhoto(spot,key)});
  } catch {
    return reply({error:"Google Maps photos are temporarily unavailable."},503);
  }
}
