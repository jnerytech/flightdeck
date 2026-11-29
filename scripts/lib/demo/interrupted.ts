/**
 * #4863: the sessions the demo leaves as a daemon restart would, so the Resume offer opens in a
 * browser. Started only on request (`DEMO_INTERRUPTED=1`): an offer that opens when the app
 * connects would sit over every journey and print.
 */
import type { EventStore } from "../../../apps/daemon/src/store/event-store.ts";

/** The sessions of the offer: the folder is under the host's projects folder, `null` is the first project. */
export interface DemoInterrupted {
  name: string;
  /** The project folder under the host's projects folder. */
  project: "flightdeck-web" | "notes";
  prompt: string;
}

export const DEMO_INTERRUPTED: DemoInterrupted[] = [];

/** What the seed needs of the daemon's store: the two writes a restart makes to a session it interrupts. */
export type InterruptStore = Pick<EventStore, "appendEvent" | "updateSession">;

/** Marks these sessions as a daemon restart leaves them: `error`, with the restart reason. */
export function markInterrupted(_store: InterruptStore, _sessionIds: string[]): void {}
