export type StoreOwner = { id: string; email: string | null };

export type OwnerAccess =
  | { status: "owner"; owner: StoreOwner }
  | { status: "unauthenticated" }
  | { status: "forbidden" }
  | { status: "needs_setup"; reason: "missing_profile" }
  | { status: "unavailable"; reason: "configuration" | "auth_service" | "profile_lookup" };

export function classifyOwnerProfile(profile: { role: string } | null): "owner" | "forbidden" | "needs_setup" {
  if (!profile) return "needs_setup";
  return profile.role === "owner" ? "owner" : "forbidden";
}

export function ownerAccessRedirectPath(access: Exclude<OwnerAccess, { status: "owner" }>): string {
  if (access.status === "unauthenticated") return "/login";
  if (access.status === "forbidden") return "/unauthorized";
  return `/setup-required?reason=${encodeURIComponent(access.reason)}`;
}
