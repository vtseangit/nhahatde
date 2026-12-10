import { CatalogLoadError, loadPublicCatalog, type PublicCatalog } from "./catalog";

type CatalogState =
  | { status: "idle" | "loading" }
  | { status: "ready"; data: PublicCatalog }
  | { status: "error"; message: string };

const serverSnapshot: CatalogState = { status: "idle" };
let snapshot: CatalogState = serverSnapshot;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function startLoad() {
  snapshot = { status: "loading" };
  void loadPublicCatalog()
    .then((data) => {
      snapshot = { status: "ready", data };
      notify();
    })
    .catch((error: unknown) => {
      snapshot = {
        status: "error",
        message:
          error instanceof CatalogLoadError
            ? error.message
            : "Menu đang tạm thời không khả dụng. Vui lòng thử tải lại sau.",
      };
      notify();
    });
}

export function subscribeCatalog(listener: () => void) {
  listeners.add(listener);
  if (snapshot.status === "idle") startLoad();
  return () => listeners.delete(listener);
}

export function getCatalogSnapshot(): CatalogState {
  return snapshot;
}

export function getServerCatalogSnapshot(): CatalogState {
  return serverSnapshot;
}

export function retryCatalog() {
  if (snapshot.status === "loading") return;
  startLoad();
  notify();
}
