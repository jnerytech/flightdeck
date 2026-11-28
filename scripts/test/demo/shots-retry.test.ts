import { describe, expect, test } from "bun:test";
import { isPlaywrightTimeout, type RetryDeps, retryTimedOut } from "../../lib/shots/retry.ts";

/** What Playwright throws when a wait runs out: its `name` is `TimeoutError`. */
function timeout(message = "click: Timeout 30000ms exceeded."): Error {
  return Object.assign(new Error(message), { name: "TimeoutError" });
}

/** The lists a print writes to, and the deps that checkpoint them like `takeShots` does. */
function lists(log: (line: string) => void = () => {}) {
  const problems: string[] = [];
  const gone: string[] = [];
  const deps = (name: string): RetryDeps => ({
    name,
    log,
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
