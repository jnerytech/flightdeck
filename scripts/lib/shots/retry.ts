/** A Playwright wait that ran out (`TimeoutError`), not a finding about the page. */
export function isPlaywrightTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === "TimeoutError";
}

/** What a print needs to run again: its name, the problems list it writes to, and the log. */
export interface RetryDeps {
  name: string;
  problems: string[];
  log(msg: string): void;
}

/**
 * Runs one print, and once more when it timed out (#4607). One print in a few hundred stalls past
 * Playwright's 30 s on a loaded runner and passes on a fresh page, so a single timeout is logged
 * and run again; a second one, or any other error, fails the job as before. What the failed
 * attempt added to `problems` is dropped, so the second one does not count a finding twice.
 */
export async function retryTimedOut(attempt: () => Promise<void>, deps: RetryDeps): Promise<void> {
  const kept = deps.problems.length;
  try {
    await attempt();
  } catch (error) {
    if (!isPlaywrightTimeout(error)) throw error;
    const cause = (error as Error).message.split("\n")[0];
    deps.log(`${deps.name} timed out, run again: ${cause}`);
    deps.problems.length = kept;
    await attempt();
  }
}
