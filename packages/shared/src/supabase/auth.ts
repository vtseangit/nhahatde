import "server-only";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "./server";
import { classifyOwnerProfile, ownerAccessRedirectPath, type OwnerAccess } from "./owner-access";
export type { OwnerAccess, StoreOwner } from "./owner-access";
export { ownerAccessRedirectPath } from "./owner-access";

/** Verify the JWT locally and the database-backed owner role under RLS. */
export async function getStoreOwnerAccess(): Promise<OwnerAccess> {
  let supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return { status: "unavailable", reason: "configuration" };
  }

  let userId: string | null = null;
  let email: string | null = null;
  try {
    // getUser() always makes a request to the Auth service. getClaims() verifies
    // the signed JWT locally (using the cached signing key), then the profile
    // lookup below still checks the role against Postgres RLS. This removes an
    // avoidable network round trip from every Admin page and Server Action.
    const result = await supabase.auth.getClaims();
    if (result.error) return { status: "unavailable", reason: "auth_service" };
    const claims = result.data?.claims;
    userId = typeof claims?.sub === "string" ? claims.sub : null;
    email = typeof claims?.email === "string" ? claims.email : null;
  } catch {
    return { status: "unavailable", reason: "auth_service" };
  }
  if (!userId) return { status: "unauthenticated" };

  try {
    const { data: profile, error } = await supabase
      .from("profiles").select("role").eq("id", userId).maybeSingle();
    if (error) return { status: "unavailable", reason: "profile_lookup" };
    const profileAccess = classifyOwnerProfile(profile);
    if (profileAccess === "needs_setup") return { status: "needs_setup", reason: "missing_profile" };
    if (profileAccess === "forbidden") return { status: "forbidden" };
    return { status: "owner", owner: { id: userId, email } };
  } catch {
    return { status: "unavailable", reason: "profile_lookup" };
  }
}

export async function getStoreOwner() {
  const access = await getStoreOwnerAccess();
  return access.status === "owner" ? access.owner : null;
}

/** Use at each server data-access boundary, in addition to RLS and route guards. */
export async function getStoreOwnerClient() {
  const access = await getStoreOwnerAccess();
  if (access.status !== "owner") redirect(ownerAccessRedirectPath(access));
  return createSupabaseServerClient();
}
