const RETRY_STORAGE_KEY = "nha-hat-de-order-retry-v1";
const TOKEN_PATTERN = /^[a-f0-9]{64}$/i;

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

type StoredRetryKey = {
  signatureHash: string;
  key: string;
};

function sessionStorageOrNull(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function isValidOrderLookupInput(orderNumber: string, trackingToken: string): boolean {
  return /^\d{1,19}$/.test(orderNumber) && /[1-9]/.test(orderNumber) && TOKEN_PATTERN.test(trackingToken);
}

export function createOrderIdempotencyToken(cryptoSource: Crypto = globalThis.crypto): string {
  const bytes = cryptoSource.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function fingerprint(value: string, cryptoSource: Crypto): Promise<string> {
  const digest = await cryptoSource.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function getOrCreateOrderIdempotencyKey(
  requestSignature: string,
  storage: StorageLike | null = sessionStorageOrNull(),
  cryptoSource: Crypto = globalThis.crypto,
): Promise<string> {
  let signatureHash: string;
  try {
    signatureHash = await fingerprint(requestSignature, cryptoSource);
  } catch {
    return createOrderIdempotencyToken(cryptoSource);
  }

  if (storage) {
    try {
      const stored = JSON.parse(storage.getItem(RETRY_STORAGE_KEY) ?? "null") as StoredRetryKey | null;
      if (
        stored?.signatureHash === signatureHash &&
        typeof stored.key === "string" &&
        TOKEN_PATTERN.test(stored.key)
      ) {
        return stored.key;
      }
    } catch {
      // Replace malformed or inaccessible session data with a new retry key.
    }
  }

  const key = createOrderIdempotencyToken(cryptoSource);
  try {
    storage?.setItem(RETRY_STORAGE_KEY, JSON.stringify({ signatureHash, key }));
  } catch {
    // Checkout remains protected for in-page retries when session storage is unavailable.
  }
  return key;
}

export function clearOrderIdempotencyKey(storage: StorageLike | null = sessionStorageOrNull()): void {
  try {
    storage?.removeItem(RETRY_STORAGE_KEY);
  } catch {
    // Nothing else is required when session storage is blocked.
  }
}
