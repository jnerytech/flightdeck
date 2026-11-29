/**
 * #4863: the sessions the demo leaves as a daemon restart would, so the Resume offer opens in a
 * browser. Started only on request (`DEMO_INTERRUPTED=1`): an offer that opens when the app
 * connects would sit over every journey and print.
 */
import { RESTART_REASON } from "../../../apps/daemon/src/sessions/domain/interrupted.ts";
import type { EventStore } from "../../../apps/daemon/src/store/event-store.ts";

/** One session of the offer: where it ran and what it was asked. */
export interface DemoInterrupted {
  name: string;
  /** The project folder under the host's projects folder. */
  project: "flightdeck-web" | "notes";
  prompt: string;
}

/**
 * Three sessions: a plain one, one whose name and last request are as long as the offer's limits,
 * and one in another project folder (the offer groups by folder).
 */
export const DEMO_INTERRUPTED: DemoInterrupted[] = [
  {
    name: "Checkout gateway migration",
    project: "flightdeck-web",
    prompt: "Move the checkout to the new payment gateway.",
  },
  {
    name: "Rework the billing export so every customer invoice lists its taxes, discounts and the exact payment gateway reference on one page",
    project: "flightdeck-web",
    prompt:
      "Rework the billing export so every customer invoice lists its taxes, discounts and the exact payment gateway reference on one page, keep the totals unchanged, add a test for a refunded invoice and for an invoice paid in two currencies, and update the guide that explains the export to the support team.",
  },
  {
    name: "Tidy the meeting notes",
    project: "notes",
    prompt: "Fix the headings in the meeting notes.",
  },
];

/** What the seed needs of the daemon's store: the two writes a restart makes to a session it interrupts. */
export type InterruptStore = Pick<EventStore, "appendEvent" | "updateSession">;

/** Marks these sessions as a daemon restart leaves them: `error`, with the restart reason. */
export function markInterrupted(store: InterruptStore, sessionIds: string[]): void {
  for (const id of sessionIds) {
    store.updateSession(id, { status: "error" });
    store.appendEvent(id, { type: "session.status", status: "error", reason: RESTART_REASON });
  }
}
