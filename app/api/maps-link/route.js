import {createHmac} from "node:crypto";
import {database} from "../../../lib/database";
import {detailsFromMapsLink,parseMapsLink} from "../../../lib/maps-link.mjs";
import {lookupSpotDetails} from "../../../lib/spot-address.mjs";

const reply = (body,status=200) => Response.json(body,{status,headers:{"Cache-Control":"no-store"}});

export async function POST(request) {
  const origin=URL.parse(request.headers.get("origin")||"");
  if (!origin||origin.host!==request.headers.get("host")) return reply({error:"Invalid request origin."},403);
  if (Number(request.headers.get("content-length"))>4096) return reply({error:"Link is too long."},413);

  const db=await database();
  const {data:{user}}=await db.auth.getUser();
  if (!user) return reply({error:"Sign in to import a Google Maps link."},401);
  const body=await request.json().catch(()=>null);
  let link=parseMapsLink(body?.url);
  if (!link) return reply({error:"Paste a Google Maps place link or share link."},400);

  const secret=process.env.RATE_LIMIT_SECRET;
  if (!secret) return reply({error:"Link import is temporarily unavailable."},503);
  const identity=createHmac("sha256",secret).update("maps-link:"+user.id).digest("hex");
  const attempt=await db.rpc("makan_auth_rate",{secret,scope:"request_email",identity});
  if (attempt.error) return reply({error:"Link import is temporarily unavailable."},503);
  if (!attempt.data) return reply({error:"Too many link imports. Try again in a few minutes."},429);
  if (link.short) {
    const signal=AbortSignal.timeout(4500);
    try {
      for (let hop=0;link.short&&hop<3;hop++) {
        const response=await fetch(link.url,{redirect:"manual",cache:"no-store",signal});
        const target=response.headers.get("location");
        await response.body?.cancel();
        if (response.status<300||response.status>=400||!target) break;
        const redirect=URL.parse(target,link.url);
        link=redirect&&parseMapsLink(redirect.href);
        if (!link) break;
      }
    } catch {
      return reply({error:"Could not open the short link. Try copying the full URL from Google Maps."},422);
    }
    if (!link||link.short) return reply({error:"Could not open the short link. Try copying the full URL from Google Maps."},422);
  }

  const details=detailsFromMapsLink(link.url);
  if (!details.name) return reply({error:"This link does not include a place name. Open a specific food spot in Google Maps or enter its details below."},422);
  const match=await lookupSpotDetails(details);
  if (!details.address&&match.address) Object.assign(details,{address:match.address,addressSource:"openstreetmap"});
  if (match.openingHours) details.openingHours=match.openingHours;
  return reply(details);
}
