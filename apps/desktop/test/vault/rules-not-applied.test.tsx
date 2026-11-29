import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settle } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { RulesEditor } = await import("../../src/features/vault/rules-editor.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

/**
 * Issue #4634: a host that refused the resend of the saved rules on connect does not apply them, and the editor
 * the person edits them in says so and offers to sign them again.
 */
const ALLOW = [{ id: "r1", decision: "allow" }];
const refusing = {
  request: async () => {
    throw new Error("approval_proof_required");
  },
};

async function open(language: "pt-BR" | "en") {
  const { store, hostId, calls, secretIds } = await fakeHostStore(
    { "vault.rules.set": () => ({ rules: 1 }), "vault.rules.get": () => ({ rules: [] }) },
    { features: ["actions"], secrets: ["chave"], language },
  );
  const id = secretIds[0] ?? "";
  await store.vaultRules.set(id, ALLOW);
  store.vaultRules.onConnect(hostId, refusing as never);
  // The resend runs on its own: let it reach the refusal.
  for (let i = 0; i < 5; i++) await act(async () => {});
  const t = translator(language);
  render(
    <TContext.Provider value={t}>
      <RulesEditor
        store={store}
        secret={store.getState().secrets.find((one) => one.id === id) as never}
        onClose={() => {}}
      />
    </TContext.Provider>,
  );
  return { t, calls };
}

describe.each(["pt-BR", "en"] as const)(
  "the rules editor and a host that did not take the rules (%s)",
  (language) => {
    test("says which host does not apply the saved rules, and offers to sign them again", async () => {
      const { t } = await open(language);
      expect({
        notice: screen.queryByText(t("vaultRulesUi.notApplied", { hosts: "alfa" })) !== null,
        button: screen.queryByRole("button", { name: t("vaultRulesUi.signAgain") }) !== null,
      }).toEqual({ notice: true, button: true });
    });

    test("pressing it sends the rules again, and the notice goes once the host takes them", async () => {
      const { t, calls } = await open(language);
      const before = calls.filter((c) => c.type === "vault.rules.set").length;
      const button = screen.queryByRole("button", { name: t("vaultRulesUi.signAgain") });
      expect(button).not.toBeNull();
      await act(async () => {
        fireEvent.click(button as HTMLElement);
      });
      await settle(
        () => screen.queryByText(t("vaultRulesUi.notApplied", { hosts: "alfa" })) === null,
      );
      expect({
        sentAgain: calls.filter((c) => c.type === "vault.rules.set").length - before,
        notice: screen.queryByText(t("vaultRulesUi.notApplied", { hosts: "alfa" })) !== null,
      }).toEqual({ sentAgain: 1, notice: false });
    });
  },
);
