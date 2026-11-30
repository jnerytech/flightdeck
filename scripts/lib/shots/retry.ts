import type { Ratchet } from "../styles/layout-ratchet.ts";

/** A Playwright wait that ran out (`TimeoutError`), not a finding about the page. */
export function isPlaywrightTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === "TimeoutError";
}

/**
 * What a print needs to run again: its name, the log, and a checkpoint of the lists that fail the
 * job; calling what it returns puts those back as they were. The ratchets' `seen` maps are keyed
 * by screen, so the second attempt overwrites them.
 */
export interface RetryDeps {
  name: string;
  log(msg: string): void;
  checkpoint(): () => void;
  /** The prints of this run that timed out and ran again, in order; `retryTimedOut` adds its own. */
  retried: string[];
  /** Called once a retry has passed: the failed attempt's leftovers (its failure picture) go. */
  retryPassed(): void;
}

/** How many prints one run may retry before it is a slow CI, not a flake (#4619). */
export const MAX_RETRIED_PRINTS = 3;

/** The lists a print writes to, and what puts them back as they were. */
export type RatchetNotes = Pick<Ratchet, "seen" | "occurrences" | "gone">;

/** A checkpoint of the problems and of each ratchet's notes; calling what it returns puts them back. */
export function checkpointOf(problems: string[], ratchets: RatchetNotes[]): () => void {
  const kept = problems.length;
  const restores = ratchets.map((notes) => {
    const gone = notes.gone.length;
    const seen = { ...notes.seen };
    const occurrences = { ...notes.occurrences };
    return () => {
      notes.gone.length = gone;
      // In place: the print holds these very objects.
      for (const key of Object.keys(notes.seen)) delete notes.seen[key];
      for (const key of Object.keys(notes.occurrences)) delete notes.occurrences[key];
      Object.assign(notes.seen, seen);
      Object.assign(notes.occurrences, occurrences);
    };
  });
  return () => {
    problems.length = kept;
    for (const restore of restores) restore();
  };
}

/** The problem to fail the run with when more prints retried than the limit allows, or null. */
export function tooManyRetried(retried: readonly string[]): string | null {
  if (retried.length <= MAX_RETRIED_PRINTS) return null;
  return `${retried.length} prints timed out and ran again, more than ${MAX_RETRIED_PRINTS}: a slow runner, not a flake (${retried.join(", ")})`;
}

/**
 * Runs one print, and once more when it timed out (#4607). One print in a few hundred stalls past
 * Playwright's 30 s on a loaded runner and passes on a fresh page, so a single timeout is logged
 * and run again; a second one, or any other error, fails the job as before. What the failed
 * attempt wrote to the checkpointed lists (the problems, the ratchets' notes) is put back, so the
 * second one does not count a finding twice. When the retry passes, `retryPassed` clears what the
 * failed one left on disk; when it fails too, that stays for a person to read.
 */
export async function retryTimedOut(attempt: () => Promise<void>, deps: RetryDeps): Promise<void> {
  const restore = deps.checkpoint();
  try {
    await attempt();
  } catch (error) {
    if (!isPlaywrightTimeout(error)) throw error;
    const cause = (error as Error).message.split("\n")[0];
    deps.log(`${deps.name} timed out, run again: ${cause}`);
    deps.retried.push(deps.name);
    restore();
    await attempt();
    try {
      deps.retryPassed();
    } catch {
      // A picture that stays is untidy; it must not fail a print that passed.
    }
  }
}
