import { describe, expect, test } from "bun:test";
import { EventStore } from "../../src/store/event-store.ts";
import { type DecisionRow, Decisions } from "../../src/vault/decisions.ts";

const NOW = Date.UTC(2026, 10, 28, 12, 0, 0);
const HOUR = 3_600_000;

function row(id: string, over: Partial<DecisionRow> = {}): DecisionRow {
  return {
    id,
    atMs: NOW - HOUR,
    secretId: "db-pass",
    requester: "claude",
    purpose: "run_with_secret",
    action: null,
    host: "vps",
    project: null,
    session: null,
    ruleId: null,
    decision: "ask",
    outcome: "approved",
    approver: "app",
    window: null,
    reason: "asked",
    risk: null,
    ...over,
  };
}

/** The ids `list` returns for a filter, newest first. */
function idsFor(filter: Parameters<Decisions["list"]>[0], rows: DecisionRow[]): string[] {
  const decisions = new Decisions(new EventStore(":memory:").db);
  for (const one of rows) decisions.insert(one);
  return decisions.list(filter, NOW).map((found) => found.id);
}

const mixed = [
  row("a", { host: "vps", outcome: "approved", risk: "high", atMs: NOW - 1 * HOUR }),
  row("b", { host: "vps", outcome: "refused", risk: "low", atMs: NOW - 2 * HOUR }),
  row("c", { host: "laptop", outcome: "allowed", risk: "high", atMs: NOW - 3 * HOUR }),
  row("d", { host: "laptop", outcome: "refused", risk: null, atMs: NOW - 4 * HOUR }),
];

describe("vault.decisions narrows by host, outcome and risk in the store (#3497)", () => {
  test("without a filter every decision comes back, newest first", () => {
    expect(idsFor({}, mixed)).toEqual(["a", "b", "c", "d"]);
  });

  test("a host keeps only that host's decisions", () => {
    expect(idsFor({ host: "laptop" }, mixed)).toEqual(["c", "d"]);
  });

  test("an outcome keeps only the decisions that ended that way", () => {
    expect(idsFor({ outcome: "refused" }, mixed)).toEqual(["b", "d"]);
  });

  test("a risk keeps only the decisions judged that risky; an unjudged one never matches", () => {
    expect(idsFor({ risk: "high" }, mixed)).toEqual(["a", "c"]);
  });

  test("the filters combine with each other and with the secret, the days and the limit", () => {
    const other = [
      ...mixed,
      row("e", { secretId: "api-key", host: "vps", risk: "high", atMs: NOW - 5 * HOUR }),
    ];
    expect({
      all: idsFor({ host: "vps", risk: "high" }, other),
      secret: idsFor({ host: "vps", risk: "high", secretId: "db-pass" }, other),
      limited: idsFor({ risk: "high", limit: 1 }, other),
      none: idsFor({ host: "laptop", outcome: "approved" }, other),
    }).toEqual({ all: ["a", "e"], secret: ["a"], limited: ["a"], none: [] });
  });
});
