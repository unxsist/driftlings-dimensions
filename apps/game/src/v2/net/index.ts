/**
 * The community net client. Pages call `initNet()` once: it finishes a sign-in that came back
 * to the page (`#auth=…`) and sends any runs that waited offline.
 *
 *   import { initNet, serverStatus, listLevels } from "./net";
 */
import { handleAuthRedirect, type AccountNotice } from "./account";
import { watchQueue } from "./queue";

export * from "./client";
export * from "./health";
export * from "./account";
export * from "./queue";
export * from "./runs";
export * from "./levels";
export * from "./mod";
export * from "./standings";
export * from "./insights";
export * from "./telemetry";

let started: Promise<AccountNotice | null> | null = null;

/** Once per page: redeem `#auth=<code>` (if any) and flush the offline run queue. */
export function initNet(): Promise<AccountNotice | null> {
  started ??= handleAuthRedirect().then((notice) => {
    watchQueue();
    // A sign-in can also land on a page that's already open (same page, new hash).
    if (typeof window !== "undefined") window.addEventListener("hashchange", () => void handleAuthRedirect());
    return notice;
  });
  return started;
}
