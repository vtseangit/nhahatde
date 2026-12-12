import { cache } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@nha-hat-de/shared/supabase/server";
import {
  getStoreOwnerAccess,
  ownerAccessRedirectPath,
} from "@nha-hat-de/shared/supabase/auth";

// React cache is scoped to one server render. The layout and its page can share
// the same owner check without weakening the page's own access boundary.
export const getCachedStoreOwnerAccess = cache(getStoreOwnerAccess);

export async function getStoreOwnerPageClient() {
  const access = await getCachedStoreOwnerAccess();
  if (access.status !== "owner") redirect(ownerAccessRedirectPath(access));
  return createSupabaseServerClient();
}
