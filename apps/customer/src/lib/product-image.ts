export type ProductImageReference =
  | { kind: "url"; src: string }
  | { kind: "storage"; bucket: string; objectPath: string };

const STORAGE_BUCKET_PATTERN = /^[a-z0-9][a-z0-9_-]{0,62}$/i;

export function parseProductImageReference(value: string | null): ProductImageReference | null {
  const path = value?.trim();
  if (!path || /[\u0000-\u001f\u007f]/.test(path)) return null;

  if (path.startsWith("/")) {
    if (path.startsWith("//") || path.includes("\\")) return null;
    const segments = path.split("/").filter(Boolean);
    if (segments.some((segment) => segment === "." || segment === "..")) return null;
    return { kind: "url", src: path };
  }

  try {
    const parsed = new URL(path);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    if (/\/storage\/v1\/object\/(?:public|sign|authenticated)\/payment-qr\//i.test(parsed.pathname)) {
      return null;
    }
    return { kind: "url", src: parsed.href };
  } catch {
    // A non-URL value may be a Supabase Storage object path.
  }

  const separator = path.indexOf("/");
  if (separator <= 0 || separator === path.length - 1) return null;

  const bucket = path.slice(0, separator);
  const objectPath = path.slice(separator + 1);
  if (!STORAGE_BUCKET_PATTERN.test(bucket) || bucket.toLowerCase() === "payment-qr") return null;

  let normalizedObjectPath: string;
  try {
    const segments = objectPath.split("/").map((segment) => decodeURIComponent(segment));
    if (
      segments.some(
        (segment) =>
          !segment ||
          segment === "." ||
          segment === ".." ||
          segment.includes("/") ||
          segment.includes("\\") ||
          /%(?:2e|2f|5c)/i.test(segment) ||
          /[\u0000-\u001f\u007f]/.test(segment),
      )
    ) {
      return null;
    }
    normalizedObjectPath = segments.join("/");
  } catch {
    return null;
  }

  return { kind: "storage", bucket, objectPath: normalizedObjectPath };
}

export function isSupabaseStorageUrl(src: string, supabaseUrl: string | undefined): boolean {
  if (!supabaseUrl) return false;
  try {
    const image = new URL(src);
    const project = new URL(supabaseUrl);
    return (
      image.protocol === "https:" &&
      image.origin === project.origin &&
      image.pathname.startsWith("/storage/v1/object/")
    );
  } catch {
    return false;
  }
}

export function getPublicProductImageUrl(
  reference: Extract<ProductImageReference, { kind: "storage" }>,
  supabaseUrl: string | undefined,
): string | null {
  if (!supabaseUrl) return null;
  try {
    const project = new URL(supabaseUrl);
    if (project.protocol !== "https:") return null;
    const encodedPath = reference.objectPath
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    return new URL(
      `/storage/v1/object/public/${encodeURIComponent(reference.bucket)}/${encodedPath}`,
      project.origin,
    ).toString();
  } catch {
    return null;
  }
}
