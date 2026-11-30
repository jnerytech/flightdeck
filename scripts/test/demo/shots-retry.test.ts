import { describe, expect, test } from "bun:test";
import {
  checkpointOf,
  isPlaywrightTimeout,
  MAX_RETRIED_PRINTS,
  type RetryDeps,
  retryTimedOut,
  tooManyRetried,
} from "../../lib/shots/retry.ts";
import type { Ratchet } from "../../lib/styles/layout-ratchet.ts";

/** What Playwright throws when a wait runs out: its `name` is `TimeoutError`. */
function timeout(message = "click: Timeout 30000ms exceeded."): Error {
  return Object.assign(new Error(message), { name: "TimeoutError" });
}

/** The lists a print writes to, and the deps that checkpoint them like `takeShots` does. */
function lists(log: (line: string) => void = () => {}, retried: string[] = []) {
  const problems: string[] = [];
  const gone: string[] = [];
  const deps = (name: string, retryPassed: () => void = () => {}): RetryDeps => ({
    name,
    log,
    retried,
    retryPassed,
    checkpoint() {
      const kept = [problems.length, gone.length] as const;
      return () => {
        problems.length = kept[0];
        gone.length = kept[1];
      };
    },
  });
  return { problems, gone, deps };
}

/** The outcome of a run, as text: `retryTimedOut` rejects with the last error. */
async function outcome(run: Promise<void>): Promise<string> {
  return run.then(
    () => "passed",
    (error: Error) => `failed: ${error.message}`,
  );
}

describe("a print that timed out runs once more on a fresh page (#4607)", () => {
  test("only a Playwright timeout is told apart from a real failure", () => {
    expect({
      timeout: isPlaywrightTimeout(timeout()),
      plain: isPlaywrightTimeout(new Error("Timeout of the test")),
      other: isPlaywrightTimeout("TimeoutError"),
    }).toEqual({ timeout: true, plain: false, other: false });
  });

  test("a timeout followed by a pass passes, and the log names the print and the cause", async () => {
    const log: string[] = [];
    let calls = 0;
    const run = retryTimedOut(
      async () => {
        calls += 1;
        if (calls === 1) throw timeout("screenshot: Timeout 30000ms exceeded.");
      },
      lists((line) => log.push(line)).deps("card"),
    );
    expect({ result: await outcome(run), calls, log }).toEqual({
      result: "passed",
      calls: 2,
      log: ["card timed out, run again: screenshot: Timeout 30000ms exceeded."],
    });
  });

  test("two timeouts fail with the second one, so a print that is really stuck still fails", async () => {
    let calls = 0;
    const run = retryTimedOut(async () => {
      calls += 1;
      throw timeout(`click: Timeout 30000ms exceeded. (try ${calls})`);
    }, lists().deps("times-adicionar"));
    expect({ result: await outcome(run), calls }).toEqual({
      result: "failed: click: Timeout 30000ms exceeded. (try 2)",
      calls: 2,
    });
  });

  test("any other error is not run again", async () => {
    let calls = 0;
    const run = retryTimedOut(async () => {
      calls += 1;
      throw new Error("the page threw");
    }, lists().deps("card"));
    expect({ result: await outcome(run), calls }).toEqual({
      result: "failed: the page threw",
      calls: 1,
    });
  });

  test("what the failed attempt added to any list is dropped, and what was there before stays", async () => {
    const { problems, gone, deps } = lists();
    problems.push("an earlier print: a finding");
    gone.push("an earlier print: a baseline entry to lower");
    let calls = 0;
    const result = await outcome(
      retryTimedOut(async () => {
        calls += 1;
        problems.push(`attempt ${calls}: a finding`);
        gone.push(`attempt ${calls}: a baseline entry to lower`);
        if (calls === 1) throw timeout();
      }, deps("card")),
    );
    expect({ result, problems, gone }).toEqual({
      result: "passed",
      problems: ["an earlier print: a finding", "attempt 2: a finding"],
      gone: ["an earlier print: a baseline entry to lower", "attempt 2: a baseline entry to lower"],
    });
  });
});

describe("a retry leaves nothing of the failed attempt behind (#4619)", () => {
  /** A ratchet's notes, as `ratchet()` in demo-shots builds them. */
  const notes = () => ({
    seen: {} as Ratchet["seen"],
    occurrences: {} as Record<string, string>,
    gone: [] as string[],
  });

  test("the ratchets' seen and occurrences go back to what they were, key by key", async () => {
    const problems: string[] = [];
    const spacing = notes();
    spacing.seen["earlier screen"] = { count: 1 };
    spacing.occurrences["earlier screen > a"] = "an earlier finding";
    const deps = lists().deps("card");
    let calls = 0;
    const run = retryTimedOut(
      async () => {
        calls += 1;
        // The failed attempt saw a finding the second one does not; only the failed one rewrites the earlier key.
        spacing.seen[calls === 1 ? "card only on the first try" : "card"] = { count: calls };
        spacing.occurrences[`card > try ${calls}`] = `finding ${calls}`;
        if (calls === 1) spacing.seen["earlier screen"] = { count: 11 };
        if (calls === 1) throw timeout();
      },
      { ...deps, checkpoint: () => checkpointOf(problems, [spacing]) },
    );
    await run;
    expect({ seen: spacing.seen, occurrences: spacing.occurrences }).toEqual({
      seen: { "earlier screen": { count: 1 }, card: { count: 2 } },
      occurrences: { "earlier screen > a": "an earlier finding", "card > try 2": "finding 2" },
    });
  });

  test("the problems and the baseline entries to lower go back too", async () => {
    const problems = ["an earlier print: a finding"];
    const narrow = notes();
    narrow.gone.push("an earlier key");
    let calls = 0;
    const deps = { ...lists().deps("card"), checkpoint: () => checkpointOf(problems, [narrow]) };
    await retryTimedOut(async () => {
      calls += 1;
      problems.push(`try ${calls}`);
      narrow.gone.push(`gone ${calls}`);
      if (calls === 1) throw timeout();
    }, deps);
    expect({ problems, gone: narrow.gone }).toEqual({
      problems: ["an earlier print: a finding", "try 2"],
      gone: ["an earlier key", "gone 2"],
    });
  });

  test("retryPassed runs only when the retry passes: not on a first pass, not after a second timeout", async () => {
    const passed: string[] = [];
    const run = async (name: string, outcomes: Array<"pass" | "timeout" | "error">) => {
      let calls = 0;
      await retryTimedOut(
        async () => {
          const outcome = outcomes[calls++];
          if (outcome === "timeout") throw timeout();
          if (outcome === "error") throw new Error("the page threw");
        },
        lists().deps(name, () => passed.push(name)),
      ).catch(() => undefined);
    };
    await run("first pass", ["pass"]);
    await run("retry passes", ["timeout", "pass"]);
    await run("retry times out", ["timeout", "timeout"]);
    await run("not a timeout", ["error"]);
    expect(passed).toEqual(["retry passes"]);
  });

  test("a failure picture that cannot be deleted does not turn a passed print into a crash", async () => {
    let calls = 0;
    const deps = lists().deps("card", () => {
      throw new Error("EBUSY: resource busy or locked");
    });
    const result = await outcome(
      retryTimedOut(async () => {
        if (calls++ === 0) throw timeout();
      }, deps),
    );
    expect(result).toBe("passed");
  });

  test("each retried print is named in the run's list, once", async () => {
    const retried: string[] = [];
    const deps = lists(() => {}, retried);
    let calls = 0;
    await retryTimedOut(async () => {
      if (calls++ === 0) throw timeout();
    }, deps.deps("dark en card"));
    await retryTimedOut(async () => {}, deps.deps("dark en board"));
    expect(retried).toEqual(["dark en card"]);
  });
});

describe("a run that retries more than a few prints fails (#4619)", () => {
  const names = (count: number) => Array.from({ length: count }, (_, i) => `print ${i + 1}`);

  test("the limit is 3: three retried prints pass, a fourth fails the run", () => {
    expect({
      limit: MAX_RETRIED_PRINTS,
      none: tooManyRetried([]),
      atLimit: tooManyRetried(names(3)),
      overLimit: tooManyRetried(names(4)),
    }).toEqual({
      limit: 3,
      none: null,
      atLimit: null,
      overLimit:
        "4 prints timed out and ran again, more than 3: a slow runner, not a flake (print 1, print 2, print 3, print 4)",
    });
  });
});
