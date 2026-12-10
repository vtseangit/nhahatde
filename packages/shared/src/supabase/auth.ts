import "server-only";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "./server";

export type StoreOwner = { id: string; email: string | null };
export type OwnerAccess =
  | { status: "owner"; owner: StoreOwner }
  | { status: "unauthenticated" }
  | { status: "forbidden" }
  | { status: "unavailable" };

/** Verify the session and database-backed owner role under RLS. */
export async function getStoreOwnerAccess(): Promise<OwnerAccess> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError) return { status: "unavailable" };
    if (!user) return { status: "unauthenticated" };
    const { data: profile, error } = await supabase
      .from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (error) return { status: "unavailable" };
    if (profile?.role !== "owner") return { status: "forbidden" };
    return { status: "owner", owner: { id: user.id, email: user.email ?? null } };
  } catch {
    return { status: "unavailable" };
  }
}

export async function getStoreOwner() {
  const access = await getStoreOwnerAccess();
  return access.status === "owner" ? access.owner : null;
}

/** Use at each server data-access boundary, in addition to RLS and route guards. */
export async function getStoreOwnerClient() {
  const access = await getStoreOwnerAccess();
  if (access.status === "unauthenticated") redirect("/login");
  if (access.status === "forbidden") redirect("/unauthorized");
  if (access.status === "unavailable") redirect("/setup-required");
  return createSupabaseServerClient();
}
