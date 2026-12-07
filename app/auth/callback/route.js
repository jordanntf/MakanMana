import {NextResponse} from "next/server";
import {database} from "../../../lib/database";

export async function GET(request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  if (!code) return NextResponse.redirect(new URL("/?auth=error",url));
  const db = await database();
  const result = await db.auth.exchangeCodeForSession(code);
  return NextResponse.redirect(new URL(result.error ? "/?auth=error" : "/?auth=complete",url));
}
