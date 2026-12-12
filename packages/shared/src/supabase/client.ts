import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseConfig } from "./env";

export function createSupabaseBrowserClient(options: {
  flowType?: "pkce" | "implicit";
  isSingleton?: boolean;
} = {}) {
  const { url, publishableKey } = getSupabaseConfig();
  return createBrowserClient(url, publishableKey, {
    isSingleton: options.isSingleton ?? true,
    auth: { flowType: options.flowType ?? "pkce" },
  });
}
