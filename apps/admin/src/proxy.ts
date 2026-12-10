import { NextResponse, type NextRequest } from "next/server";
import { refreshSupabaseSession } from "@nha-hat-de/shared/supabase/proxy";

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  try {
    response = await refreshSupabaseSession(request);
  } catch {
    // Protected routes show a safe setup message if public Supabase config is missing.
  }
  return response;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"] };
