import { describe, expect, test } from "bun:test";
import { Command } from "../../src/index.ts";

const accepts = (payload: unknown) =>
  Command.safeParse({ id: "1", type: "vault.decisions", payload }).success;

describe("vault.decisions narrows the audit by host, outcome and risk (#3497)", () => {
  test("each filter is optional, and a word outside its list is refused", () => {
    expect({
      none: accepts({}),
      all: accepts({ host: "vps", outcome: "refused", risk: "high" }),
      badOutcome: accepts({ outcome: "maybe" }),
      badRisk: accepts({ risk: "extreme" }),
      emptyHost: accepts({ host: "" }),
    }).toEqual({ none: true, all: true, badOutcome: false, badRisk: false, emptyHost: false });
  });
});
