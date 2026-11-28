import { describe, expect, test } from "bun:test";
import { isPlaywrightTimeout, retryTimedOut } from "../../lib/shots/retry.ts";

/** What Playwright throws when a wait runs out: its `name` is `TimeoutError`. */
function timeout(message = "click: Timeout 30000ms exceeded."): Error {
  return Object.assign(new Error(message), { name: "TimeoutError" });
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
      { name: "card", problems: [], log: (line) => log.push(line) },
    );
    expect({ result: await outcome(run), calls, log }).toEqual({
      result: "passed",
      calls: 2,
      log: ["card timed out, run again: screenshot: Timeout 30000ms exceeded."],
    });
  });

  test("two timeouts fail with the second one, so a print that is really stuck still fails", async () => {
    let calls = 0;
    const run = retryTimedOut(
      async () => {
        calls += 1;
        throw timeout(`click: Timeout 30000ms exceeded. (try ${calls})`);
      },
      { name: "times-adicionar", problems: [], log: () => {} },
    );
    expect({ result: await outcome(run), calls }).toEqual({
      result: "failed: click: Timeout 30000ms exceeded. (try 2)",
      calls: 2,
    });
  });

  test("any other error is not run again", async () => {
    let calls = 0;
    const run = retryTimedOut(
      async () => {
        calls += 1;
        throw new Error("the page threw");
      },
      { name: "card", problems: [], log: () => {} },
    );
    expect({ result: await outcome(run), calls }).toEqual({
      result: "failed: the page threw",
      calls: 1,
    });
  });

  test("what the failed attempt found is dropped, and what the first problems held stays", async () => {
    const problems = ["an earlier print: a finding"];
    let calls = 0;
    const result = await outcome(
      retryTimedOut(
        async () => {
          calls += 1;
          problems.push(`attempt ${calls}: a finding`);
          if (calls === 1) throw timeout();
        },
        { name: "card", problems, log: () => {} },
      ),
    );
    expect(result).toBe("passed");
    expect(problems).toEqual(["an earlier print: a finding", "attempt 2: a finding"]);
  });
});
