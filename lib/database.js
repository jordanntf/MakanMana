import {cookies} from "next/headers";
import {createServerClient} from "@supabase/ssr";

export async function database() {
  const cookieStore = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (items) => {
        for (const {name,value,options} of items) cookieStore.set(name,value,{...options,httpOnly:true});
      }
    }
  });
}
