import "server-only";
import { createSupabaseServerClient } from "./server";

/** Verify the Supabase session and database-backed owner role for a server operation. */
export async function getStoreOwner() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) return null;

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || profile?.role !== "owner") return null;

  return { id: user.id, email: user.email ?? null };
}
