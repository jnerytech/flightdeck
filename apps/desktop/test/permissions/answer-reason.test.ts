import { describe, expect, test } from "bun:test";
import { RequestError } from "../../src/features/hosts/host-connection.ts";
import { PermissionsSlice } from "../../src/features/permissions/index.ts";
import { type Lang, translator } from "../../src/i18n/index.ts";

// Issue #4886: the reason an answer was not sent is shown on the row of the person who pressed Approve,
// so a refusal the app raised itself (a host that is offline) is worded in the app's language.
const WORDS = {
  en: "The host is offline: check that the daemon runs there (flightdeckd start) and that the network reaches its address.",
  "pt-BR":
    "O host está offline: confira se o daemon roda lá (flightdeckd start) e se a rede alcança o endereço.",
} as const;

/** A slice whose send fails with `error`; what the banner was told goes to `told`. */
function failing(lang: Lang, error: unknown) {
  const told: unknown[] = [];
  const slice = new PermissionsSlice({
    needsYou: () => [],
    sessions: () => ({}),
    selectedHostId: () => undefined,
    settleVault: () => false,
    sendOn: () => Promise.reject(error),
    sendSelected: async () => {},
    fail: (e) => void told.push(e),
    t: () => translator(lang),
    showWindow: () => {},
    act: () => {},
  });
  return { slice, told };
}

describe("the reason of an answer that was not sent (#4886)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: a host that is offline is worded in the app's language`, async () => {
      const { slice } = failing(lang, new RequestError("offline", "host offline"));
      const result = await slice.respondTo("h1", "r1", "allow", { held: false });
      expect(result.ok).toBe(false);
      expect(result.ok === false && result.reason === WORDS[lang]).toBe(true);
    });
  }

  test("a connection lost while the answer was on its way reads the same way", async () => {
    const { slice } = failing("pt-BR", new RequestError("offline", "connection lost"));
    const result = await slice.respondTo("h1", "r1", "deny");
    expect(result.ok === false && result.reason === WORDS["pt-BR"]).toBe(true);
  });

  test("an error with no code keeps its own text", async () => {
    const { slice } = failing("pt-BR", new Error("disk full"));
    expect(await slice.respondTo("h1", "r1", "deny")).toEqual({ ok: false, reason: "disk full" });
  });

  test("the banner is still told the error itself", async () => {
    const error = new RequestError("offline", "host offline");
    const { slice, told } = failing("en", error);
    await slice.respondTo("h1", "r1", "deny");
    expect(told).toEqual([error]);
  });
});
