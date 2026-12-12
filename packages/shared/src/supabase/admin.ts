import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "./env";

/** Create a privileged Supabase client for server-only handlers. Never call this from a Client Component. */
export function createSupabaseAdminClient(serviceRoleKey: string) {
  const { url } = getSupabaseConfig();
  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
