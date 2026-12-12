import "server-only";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "./server";
import { classifyOwnerProfile, ownerAccessRedirectPath, type OwnerAccess } from "./owner-access";
export type { OwnerAccess, StoreOwner } from "./owner-access";
export { ownerAccessRedirectPath } from "./owner-access";

/** Verify the session and database-backed owner role under RLS. */
export async function getStoreOwnerAccess(): Promise<OwnerAccess> {
  let supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return { status: "unavailable", reason: "configuration" };
  }

  let user: Awaited<ReturnType<typeof supabase.auth.getUser>>["data"]["user"];
  try {
    const result = await supabase.auth.getUser();
    if (result.error) return { status: "unavailable", reason: "auth_service" };
    user = result.data.user;
  } catch {
    return { status: "unavailable", reason: "auth_service" };
  }
  if (!user) return { status: "unauthenticated" };

  try {
    const { data: profile, error } = await supabase
      .from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (error) return { status: "unavailable", reason: "profile_lookup" };
    const profileAccess = classifyOwnerProfile(profile);
    if (profileAccess === "needs_setup") return { status: "needs_setup", reason: "missing_profile" };
    if (profileAccess === "forbidden") return { status: "forbidden" };
    return { status: "owner", owner: { id: user.id, email: user.email ?? null } };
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
