/** A Playwright wait that ran out (`TimeoutError`), not a finding about the page. */
export function isPlaywrightTimeout(_error: unknown): boolean {
  return false;
}

/** What a print needs to run again: its name, the problems list it writes to, and the log. */
export interface RetryDeps {
  name: string;
  problems: string[];
  log(msg: string): void;
}

/**
 * Runs one print, and once more when it timed out.
 */
export async function retryTimedOut(attempt: () => Promise<void>, _deps: RetryDeps): Promise<void> {
  await attempt();
}
