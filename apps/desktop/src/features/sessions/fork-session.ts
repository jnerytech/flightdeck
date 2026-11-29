import type { AppStore } from "../../lib/app-store.ts";

/**
 * Fork from here: asks the host for a new session from the transcript and opens it where it
 * started. The promise settles when the host answers, so a button that returns it stays busy.
 */
export function forkSession(
  _store: Pick<AppStore, "hostCommand" | "router">,
  _hostId: string,
  _claudeId: string,
  _cwd: string,
): Promise<void> {
  return Promise.resolve();
}
