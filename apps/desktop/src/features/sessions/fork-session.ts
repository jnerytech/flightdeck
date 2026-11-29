import type { AppStore } from "../../lib/app-store.ts";

/** The forks the hosts have not answered yet, by host and transcript: a fork asked again joins the one in flight. */
const inFlight = new Map<string, Promise<void>>();

/**
 * Fork from here: asks the host for a new session from the transcript and opens it where it
 * started. The promise settles when the host answers, so a button that returns it stays busy; the
 * guard lives here because that button unmounts when a newer assistant message takes its place.
 */
export function forkSession(
  store: Pick<AppStore, "hostCommand" | "router">,
  hostId: string,
  claudeId: string,
  cwd: string,
): Promise<void> {
  const key = `${hostId}\0${claudeId}`;
  const running = inFlight.get(key);
  if (running) return running;
  const fork = store
    .hostCommand(hostId, "session.fork", { claudeSessionId: claudeId, cwd, open: "flightdeck" })
    .then((result) => {
      if (result?.sessionId) {
        store.router.push({ name: "session", host: hostId, id: result.sessionId });
      }
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, fork);
  return fork;
}
