const DEFAULT_CUSTOMER_SITE_URL = "https://nhahatde.vercel.app";

export function getCustomerSiteUrl(): URL {
  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (configuredUrl) {
    try {
      const parsed = new URL(configuredUrl);
      if (parsed.protocol === "https:") return new URL(parsed.origin);
    } catch {
      // Use the verified Customer Vercel domain when an invalid URL is configured.
    }
  }
  return new URL(DEFAULT_CUSTOMER_SITE_URL);
}
