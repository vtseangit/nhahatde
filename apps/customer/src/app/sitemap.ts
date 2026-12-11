import type { MetadataRoute } from "next";
import { getCustomerSiteUrl } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return [{
    url: getCustomerSiteUrl().toString(),
    changeFrequency: "weekly",
    priority: 1,
  }];
}
