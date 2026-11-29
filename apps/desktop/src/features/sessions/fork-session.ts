import type { AppStore } from "../../lib/app-store.ts";

/**
 * Fork from here: asks the host for a new session from the transcript and opens it where it
 * started. The promise settles when the host answers, so a button that returns it stays busy.
 */
export function forkSession(
  store: Pick<AppStore, "hostCommand" | "router">,
  hostId: string,
  claudeId: string,
  cwd: string,
): Promise<void> {
  return store
    .hostCommand(hostId, "session.fork", { claudeSessionId: claudeId, cwd, open: "flightdeck" })
    .then((result) => {
      if (result?.sessionId) {
        store.router.push({ name: "session", host: hostId, id: result.sessionId });
      }
    });
}
