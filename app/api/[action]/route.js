import {createHmac} from "node:crypto";
import {NextResponse} from "next/server";
import {database} from "../../../lib/database";
import {emailCodePattern} from "../../../lib/catalog.mjs";

const writeActions = new Set(["profile","place","queue","closure","send","list","delete_list"]);
const emailCode = new RegExp("^"+emailCodePattern+"$");
const reply = (body,status=200,headers={}) => NextResponse.json(body,{status,headers:{"Cache-Control":"no-store",...headers}});

export async function GET(_request,{params}) {
  const {action} = await params;
  if (action !== "view") return reply({error:"Unknown action"},404);
  const db = await database();
  const {data:{user}} = await db.auth.getUser();
  const [places,reports,profile,inbox,lists] = await Promise.all([
    db.from("makan_places").select("id,name,address,lat,lng,venue,tags,peak").order("name").limit(500),
    db.from("makan_reports").select("place_id,kind,detail,expires_at").order("created_at",{ascending:false}).limit(1000),
    user && db.from("makan_profiles").select("handle").eq("uid",user.id).maybeSingle(),
    user && db.rpc("makan_inbox"),
    user && db.from("makan_lists").select("slug,title,stops,is_public").eq("owner",user.id).order("created_at",{ascending:false}).limit(100)
  ]);
  if ([places,reports,profile,inbox,lists].some(result=>result?.error)) return reply({error:"Unable to load MakanMana right now."},503);
  return reply({places:places.data,reports:reports.data,user:!!user,handle:profile?.data?.handle,inbox:inbox?.data,lists:lists?.data});
}

export async function POST(request,{params}) {
  const {action} = await params;
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || URL.parse(origin)?.host !== host) return reply({error:"Invalid request origin."},403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return reply({error:"Expected JSON."},415);
  const raw = await request.text();
  if (raw.length > 4096) return reply({error:"Request too large."},413);
  let data;
  try { data = JSON.parse(raw); } catch { return reply({error:"Invalid request."},400); }
  if (!data || typeof data !== "object" || Array.isArray(data)) return reply({error:"Invalid request."},400);

  const db = await database();
  if (action === "request" || action === "verify") {
    const email = String(data.email ?? "").trim().toLowerCase();
    if (email.length > 254 || !/^\S+@\S+\.\S+$/.test(email)) return reply({error:"Enter a valid email address."},400);
    const otp = String(data.code ?? "");
    if (action === "verify" && !emailCode.test(otp)) return reply({error:"Enter the 6- or 8-digit code from your email."},400);
    const secret = process.env.RATE_LIMIT_SECRET;
    if (!secret) return reply({error:"Sign-in is temporarily unavailable."},503);
    const ip = request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() || "local";
    for (const [type,value] of [["ip",ip],["email",email]]) {
      const identity = createHmac("sha256",secret).update(value).digest("hex");
      const attempt = await db.rpc("makan_auth_rate",{secret,scope:action+"_"+type,identity});
      if (attempt.error) return reply({error:"Sign-in is temporarily unavailable."},503);
      if (!attempt.data) {
        const retry = 900-Math.floor(Date.now()/1000)%900;
        return reply({error:"Too many attempts. Try again in "+Math.ceil(retry/60)+" minutes."},429,{"Retry-After":String(retry)});
      }
    }
    const result = action === "request"
      ? await db.auth.signInWithOtp({email,options:{emailRedirectTo:origin+"/auth/callback"}})
      : await db.auth.verifyOtp({email,token:otp,type:"email"});
    if (result.error) {
      if (result.error.status === 429) return reply({error:"Too many attempts. Please wait a minute and try again."},429,{"Retry-After":"60"});
      return reply({error:action==="request"?"Unable to send sign-in email. Contact MakanMana if this persists.":"This code is invalid or has expired."},400);
    }
    return reply({ok:true});
  }
  if (action === "logout") {
    await db.auth.signOut();
    return reply({ok:true});
  }
  if (!writeActions.has(action)) return reply({error:"Unknown action."},404);
  const {data:{user}} = await db.auth.getUser();
  if (!user) return reply({error:"Sign in first."},401);
  const result = await db.rpc("makan_write",{action,data});
  if (!result.error) return reply(result.data);
  if (result.error.code === "PT429") {
    const retry = 3600-Math.floor(Date.now()/1000)%3600;
    return reply({error:"Hourly limit reached. Try again in "+Math.ceil(retry/60)+" minutes."},429,{"Retry-After":String(retry)});
  }
  if (result.error.code === "23505") return reply({error:"That handle is already taken."},409);
  return reply({error:result.error.code==="P0001" ? result.error.message : "Check the details and try again."},400);
}
