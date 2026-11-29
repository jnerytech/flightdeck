import { describe, expect, test } from "bun:test";
import type { ApprovalProof } from "@flightdeck/protocol";
import { type VaultRulesCore, VaultRulesSlice } from "../../src/features/vault/index.ts";
import type { SecretMeta } from "../../src/features/vault/vault.ts";

/**
 * Issue #3754: a host with a device enrolled takes a set of rules that loosens only with the device's signed
 * proof. The app asks for the signature once per host when the person saves (or when a refused save is put
 * back), asks for none when the rules only tighten, and shows every refusal: it never falls back silently to
 * the looser set and never asks again on its own.
 */
const ALLOW = [{ id: "r1", decision: "allow" }];
const ASK = [{ id: "r2", decision: "ask" }];
const DENY = [{ id: "r3", decision: "deny", outsideWindow: "deny" }];
const SECRET = { id: "s1", name: "deploy", tags: ["ci"], allowedHosts: ["a", "b"] } as SecretMeta;
const PROOF: ApprovalProof = { keyId: "k1", nonce: "n1", signature: "c2ln" };

type Proved = { kind: "none" } | { kind: "proof"; proof: ApprovalProof } | { kind: "declined" };

/**
 * A slice over stand-ins. `saved` is what the app keeps, `answers` what each host's device does when asked
 * to sign (a host with no entry has no device: nothing to prove), `refuse` the hosts that refuse the set.
 * `asked` lists the signatures asked for as `host rule ids`; `sent` every command as `host ids proof?`.
 */
function slice(
  over: {
    saved?: unknown[];
    answers?: Record<string, Proved>;
    refuse?: string[];
    /** Refuses one send, named as `sent` writes it without the proof mark: `host rule ids`. */
    refuseSend?: string[];
    /** The hosts whose device cannot sign at all (no key, a failed challenge): the signer throws. */
    signerThrows?: string[];
  } = {},
) {
  const saved: Record<string, unknown[]> = { s1: over.saved ?? ASK };
  const asked: string[] = [];
  const sent: string[] = [];
  const events: string[] = [];
  /** The marks the screens were told, each as the JSON of the whole map. */
  const shown: string[] = [];
  /** The secret's allowed hosts and the hosts that are offline: a test changes them after the slice is built. */
  const allowed = [...SECRET.allowedHosts];
  const offline = new Set<string>();
  const idsOf = (rules: unknown) => (rules as Array<{ id: string }>).map((r) => r.id).join(",");
  const core: VaultRulesCore = {
    rules: {
      get: (id) => saved[id] ?? [],
      set: (id, rules) => {
        saved[id] = rules;
      },
      all: () => saved,
    },
    secrets: () => [{ ...SECRET, allowedHosts: allowed }],
    hosts: () => [
      { id: "a", name: "host-a", status: offline.has("a") ? "offline" : "online" },
      { id: "b", name: "host-b", status: offline.has("b") ? "offline" : "online" },
    ],
    clients: () => [],
    projectKeysOf: () => [],
    secretsChanged: () => {},
    refusedChanged: (refused) => {
      shown.push(JSON.stringify(refused));
    },
    proveRules: async (hostId, payload) => {
      asked.push(`${hostId} ${idsOf(payload.rules)}`);
      if (over.signerThrows?.includes(hostId)) throw new Error(`${hostId} cannot sign`);
      return over.answers?.[hostId] ?? { kind: "none" };
    },
    request: (async (
      hostId: string,
      type: string,
      payload: { rules?: unknown[]; proof?: unknown },
    ) => {
      sent.push(`${hostId} ${idsOf(payload.rules)}${payload.proof ? " proof" : ""}`);
      const line = `${hostId} ${idsOf(payload.rules)}`;
      if (
        type === "vault.rules.set" &&
        (over.refuse?.includes(hostId) || over.refuseSend?.includes(line))
      ) {
        return { ok: false, code: "refused", message: `${hostId} says no` };
      }
      return { ok: true, data: { rules: [] } };
    }) as VaultRulesCore["request"],
    preview: async () => {
      throw new Error("not used");
    },
    fail: (error, text) => {
      events.push(`fail ${(error as Error).message} ${text ?? ""}`.trim());
    },
    success: () => {},
    t: () => ((key: string) => key) as never,
  };
  return { rules: new VaultRulesSlice(core), saved, asked, sent, events, shown, allowed, offline };
}

describe("vault rules proof: saving rules that loosen asks the device to sign them (#3754)", () => {
  test("rules with an allow are signed per host and each host gets its own proof", async () => {
    const s = slice({
      answers: { a: { kind: "proof", proof: PROOF }, b: { kind: "proof", proof: PROOF } },
    });
    expect(await s.rules.set("s1", ALLOW)).toEqual({ ok: true });
    expect({ asked: s.asked, sent: s.sent }).toEqual({
      asked: ["a r1", "b r1"],
      sent: ["a r1 proof", "b r1 proof"],
    });
  });

  test("a device that cannot sign on a later host is a refusal: the host that took the set goes back and nothing is saved", async () => {
    const s = slice({
      answers: { a: { kind: "proof", proof: PROOF } },
      signerThrows: ["b"],
    });
    const result = await s.rules.set("s1", ALLOW);
    expect({
      refused: result.ok === false && result.message.includes("b cannot sign"),
      sent: s.sent,
      saved: s.saved.s1,
    }).toEqual({ refused: true, sent: ["a r1 proof", "a r2"], saved: ASK });
  });

  test("an outsideWindow of allow is signed too", async () => {
    const rules = [{ id: "r4", decision: "ask", outsideWindow: "allow" }];
    const s = slice({ answers: { a: { kind: "proof", proof: PROOF } } });
    await s.rules.set("s1", rules);
    expect(s.asked).toEqual(["a r4", "b r4"]);
  });

  test("rules that only ask or deny ask for no signature and carry no proof", async () => {
    const s = slice({ answers: { a: { kind: "proof", proof: PROOF } } });
    expect(await s.rules.set("s1", [...ASK, ...DENY])).toEqual({ ok: true });
    expect({ asked: s.asked, sent: s.sent }).toEqual({
      asked: [],
      sent: ["a r2,r3", "b r2,r3"],
    });
  });

  test("an empty set asks for no signature: clearing the rules is never held up", async () => {
    const s = slice();
    expect(await s.rules.set("s1", [])).toEqual({ ok: true });
    expect(s.asked).toEqual([]);
  });

  test("a host with no device (nothing to prove) gets the rules as they are", async () => {
    const s = slice();
    expect(await s.rules.set("s1", ALLOW)).toEqual({ ok: true });
    expect(s.sent).toEqual(["a r1", "b r1"]);
  });

  test("a person who declines the signature saves nothing and is told the host needs it", async () => {
    const s = slice({ answers: { a: { kind: "declined" } } });
    const result = await s.rules.set("s1", ALLOW);
    expect(result).toMatchObject({ ok: false, code: "approval_proof_required" });
    expect({ sent: s.sent, saved: s.rules.get("s1") }).toEqual({ sent: [], saved: ASK });
  });

  test("a decline on the second host puts the first back to the saved rules and keeps what is saved", async () => {
    const s = slice({
      answers: { a: { kind: "proof", proof: PROOF }, b: { kind: "declined" } },
    });
    const result = await s.rules.set("s1", ALLOW);
    expect(result).toMatchObject({ ok: false, code: "approval_proof_required" });
    expect({ sent: s.sent, saved: s.rules.get("s1") }).toEqual({
      sent: ["a r1 proof", "a r2"],
      saved: ASK,
    });
  });
});

describe("vault rules proof: putting a refused save back never goes quiet (#3754)", () => {
  test("the saved rules that allow are put back with a signature, asked once for the host", async () => {
    const s = slice({
      saved: ALLOW,
      answers: { a: { kind: "proof", proof: PROOF } },
      refuse: ["b"],
    });
    const result = await s.rules.set("s1", ASK);
    expect(result).toEqual({ ok: false, code: "refused", message: "b says no" });
    expect({ asked: s.asked, sent: s.sent, events: s.events }).toEqual({
      asked: ["a r1"],
      sent: ["a r2", "b r2", "a r1 proof"],
      events: [],
    });
  });

  test("a put back that is not signed is shown, the host keeps the tighter set, and nothing asks again", async () => {
    const s = slice({ saved: ALLOW, answers: { a: { kind: "declined" } }, refuse: ["b"] });
    const result = await s.rules.set("s1", ASK);
    expect(result).toEqual({ ok: false, code: "refused", message: "b says no" });
    expect({ asked: s.asked, sent: s.sent, events: s.events }).toEqual({
      asked: ["a r1"],
      sent: ["a r2", "b r2"],
      events: ["fail approval_proof_required vaultRulesUi.notPutBack"],
    });
  });

  test("a put back the host refuses is shown too, not dropped", async () => {
    const s = slice({
      saved: ALLOW,
      answers: { a: { kind: "proof", proof: PROOF } },
      refuse: ["b"],
      refuseSend: ["a r1"],
    });
    const result = await s.rules.set("s1", ASK);
    expect(result).toEqual({ ok: false, code: "refused", message: "b says no" });
    expect(s.events).toEqual(["fail refused vaultRulesUi.notPutBack"]);
  });
});

describe("vault rules proof: the resync on connect asks for no signature and shows a refusal (#3754)", () => {
  test("a host that refuses the rules that allow is told to the person, and no signature is asked", async () => {
    const s = slice({ saved: ALLOW, answers: { a: { kind: "proof", proof: PROOF } } });
    const conn = {
      request: async () => {
        throw new Error("approval_proof_required");
      },
    };
    s.rules.onConnect("a", conn as never);
    await flush();
    expect({ asked: s.asked, events: s.events }).toEqual({
      asked: [],
      events: ["fail approval_proof_required vaultRulesUi.notResent"],
    });
  });
});

/** What the resend on connect meets: a host that refuses (the request rejects) or one that takes the rules. */
const REFUSING = {
  request: async () => {
    throw new Error("approval_proof_required");
  },
};
const TAKING = { request: async () => ({ rules: [] }) };

/** Lets the resend that `onConnect` starts and forgets run to its end. */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe("vault rules proof: rules a host did not take are shown as not applied there (#4634)", () => {
  test("a host that refuses the resend is marked for the secret, and the screens are told", async () => {
    const s = slice({ saved: ALLOW });
    s.rules.onConnect("a", REFUSING as never);
    await flush();
    expect({ marked: s.rules.refusedHosts("s1"), shown: s.shown }).toEqual({
      marked: ["a"],
      shown: ['{"s1":["a"]}'],
    });
  });

  test("a host that takes the resend is not marked, and the screens are told nothing", async () => {
    const s = slice({ saved: ALLOW });
    s.rules.onConnect("a", TAKING as never);
    await flush();
    expect({ marked: s.rules.refusedHosts("s1"), shown: s.shown }).toEqual({
      marked: [],
      shown: [],
    });
  });

  test("a later connect that is taken takes the mark away", async () => {
    const s = slice({ saved: ALLOW });
    s.rules.onConnect("a", REFUSING as never);
    await flush();
    s.rules.onConnect("a", TAKING as never);
    await flush();
    expect({ marked: s.rules.refusedHosts("s1"), shown: s.shown }).toEqual({
      marked: [],
      shown: ['{"s1":["a"]}', "{}"],
    });
  });

  test("signing again sends the saved rules with the proof to the marked host only, and the mark goes", async () => {
    const s = slice({ saved: ALLOW, answers: { a: { kind: "proof", proof: PROOF } } });
    s.rules.onConnect("a", REFUSING as never);
    await flush();
    const result = await s.rules.resend("s1");
    expect({
      result,
      asked: s.asked,
      sent: s.sent,
      marked: s.rules.refusedHosts("s1"),
      shown: s.shown,
    }).toEqual({
      result: { ok: true },
      asked: ["a r1"],
      sent: ["a r1 proof"],
      marked: [],
      shown: ['{"s1":["a"]}', "{}"],
    });
  });

  test("a signature that is declined keeps the mark and says why", async () => {
    const s = slice({ saved: ALLOW, answers: { a: { kind: "declined" } } });
    s.rules.onConnect("a", REFUSING as never);
    await flush();
    const result = await s.rules.resend("s1");
    expect({ result, sent: s.sent, marked: s.rules.refusedHosts("s1") }).toEqual({
      result: {
        ok: false,
        code: "approval_proof_required",
        message: "the device's signature was declined",
      },
      sent: [],
      marked: ["a"],
    });
  });

  test("a host that still refuses the signed rules keeps the mark and gives its reason", async () => {
    const s = slice({
      saved: ALLOW,
      answers: { a: { kind: "proof", proof: PROOF } },
      refuseSend: ["a r1"],
    });
    s.rules.onConnect("a", REFUSING as never);
    await flush();
    const result = await s.rules.resend("s1");
    expect({ result, marked: s.rules.refusedHosts("s1") }).toEqual({
      result: { ok: false, code: "refused", message: "a says no" },
      marked: ["a"],
    });
  });

  test("a host that refused but already holds the saved rules is not marked, and no failure is shown", async () => {
    const s = slice({ saved: ALLOW });
    const holding = {
      request: async (type: string) => {
        if (type === "vault.rules.get") return { rules: ALLOW };
        throw new Error("approval_proof_required");
      },
    };
    s.rules.onConnect("a", holding as never);
    await flush();
    expect({ marked: s.rules.refusedHosts("s1"), shown: s.shown, events: s.events }).toEqual({
      marked: [],
      shown: [],
      events: [],
    });
  });

  test("a marked host that is no longer allowed the secret is not sent the rules again", async () => {
    const s = slice({ saved: ALLOW, answers: { b: { kind: "proof", proof: PROOF } } });
    s.rules.onConnect("b", REFUSING as never);
    await flush();
    s.allowed.splice(0, s.allowed.length, "a");
    const result = await s.rules.resend("s1");
    expect({ result, sent: s.sent, asked: s.asked, marked: s.rules.refusedHosts("s1") }).toEqual({
      result: { ok: true },
      sent: [],
      asked: [],
      marked: [],
    });
  });

  test("signing again when every marked host is offline says so instead of doing nothing", async () => {
    const s = slice({ saved: ALLOW });
    s.rules.onConnect("a", REFUSING as never);
    await flush();
    s.offline.add("a");
    const result = await s.rules.resend("s1");
    expect({ result, asked: s.asked, marked: s.rules.refusedHosts("s1") }).toEqual({
      result: { ok: false, code: "offline", message: "host-a" },
      asked: [],
      marked: ["a"],
    });
  });

  test("signing again with one marked host offline sends to the other and names the one it skipped", async () => {
    const s = slice({ saved: ALLOW, answers: { a: { kind: "proof", proof: PROOF } } });
    s.rules.onConnect("a", REFUSING as never);
    s.rules.onConnect("b", REFUSING as never);
    await flush();
    s.offline.add("b");
    const result = await s.rules.resend("s1");
    expect({ result, sent: s.sent, marked: s.rules.refusedHosts("s1") }).toEqual({
      result: { ok: false, code: "offline", message: "host-b" },
      sent: ["a r1 proof"],
      marked: ["b"],
    });
  });

  test("a host that holds the rules with its keys in another order is not marked", async () => {
    const s = slice({ saved: ALLOW });
    const holding = {
      request: async (type: string) => {
        if (type === "vault.rules.get") return { rules: [{ decision: "allow", id: "r1" }] };
        throw new Error("approval_proof_required");
      },
    };
    s.rules.onConnect("a", holding as never);
    await flush();
    expect({ marked: s.rules.refusedHosts("s1"), events: s.events }).toEqual({
      marked: [],
      events: [],
    });
  });
});
