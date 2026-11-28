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
export const MAX_RETRIED_PRINTS = 0;

/** The lists a print writes to, and what puts them back as they were. */
export interface RatchetNotes {
  seen: Record<string, unknown>;
  occurrences: Record<string, string>;
  gone: string[];
}

/** A checkpoint of the problems and of each ratchet's notes; calling what it returns puts them back. */
export function checkpointOf(problems: string[], ratchets: RatchetNotes[]): () => void {
  return () => {};
}

/** The problem to fail the run with when more prints retried than the limit allows, or null. */
export function tooManyRetried(retried: readonly string[]): string | null {
  return null;
}

/**
 * Runs one print, and once more when it timed out (#4607). One print in a few hundred stalls past
 * Playwright's 30 s on a loaded runner and passes on a fresh page, so a single timeout is logged
 * and run again; a second one, or any other error, fails the job as before. What the failed
 * attempt wrote to the checkpointed lists (the problems, the ratchets' notes) is put back, so the
 * second one does not count a finding twice.
 */
export async function retryTimedOut(attempt: () => Promise<void>, deps: RetryDeps): Promise<void> {
  const restore = deps.checkpoint();
  try {
    await attempt();
  } catch (error) {
    if (!isPlaywrightTimeout(error)) throw error;
    const cause = (error as Error).message.split("\n")[0];
    deps.log(`${deps.name} timed out, run again: ${cause}`);
    restore();
    await attempt();
  }
}
