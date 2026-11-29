import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { hostlessState } from "../fake-host.ts";
import { uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render } = await import("@testing-library/react");
const { RulesEditor } = await import("../../src/features/vault/rules-editor.tsx");
const { MessagingRulesSection } = await import("../../src/features/messaging/rules-section.tsx");
const { ActionForm } = await import("../../src/features/actions/action-form.tsx");
const { ChangesPanel } = await import("../../src/features/review/changes-panel.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

import type { AppStore } from "../../src/lib/app-store.ts";

afterEach(cleanup);

const NO_SESSIONS = {
  hosts: [],
  hub: {},
  meta: {},
  externals: {},
  names: {},
  background: {},
  personas: {},
};
/** One object, as the store's state is: a slice read of a fresh one each time would never settle. */
const RULES_STATE = { clientList: [], vaultRulesRefused: {}, hosts: [] };
const REFUSED = { ok: false, code: "invalid_state", message: "sessão em uso" };
const TEXT = "Não dá para fazer isso agora.";

const press = async (view: ReturnType<typeof render>, name: string) => {
  const button = [...view.container.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === name,
  );
  expect(button).not.toBeUndefined();
  await act(async () => {
    fireEvent.click(button as HTMLElement);
  });
  await uiIdle();
};

describe("erros-com-solucao: refusals shown by forms", () => {
  test("the vault rules editor says what the code means, then the daemon's message", async () => {
    const store = {
      vaultRules: { get: () => [], set: async () => REFUSED },
      // The editor also reads which hosts did not take the saved rules (#4634): none here.
      subscribe: () => () => {},
      getState: () => RULES_STATE,
    } as unknown as AppStore;
    const secret = { id: "s1", name: "token", rules: [] } as never;
    const view = render(<RulesEditor store={store} secret={secret} onClose={() => {}} />);
    await press(view, "Salvar regras");
    expect(view.container.textContent).toContain(`${TEXT} sessão em uso`);
  });

  test("the messaging rules section says what the code means, then the daemon's message", async () => {
    const store = {
      hostRequest: async (_host: string, type: string) =>
        type === "messaging.rules.get"
          ? { ok: true, data: { policy: { exceptions: [], retentionDays: 30 }, paused: [] } }
          : REFUSED,
      i18n: { t: (key: string) => key },
      // The section reads the sessions' names from the store's state (#4085): none here.
      subscribe: () => () => {},
      getState: () => NO_SESSIONS,
    } as unknown as AppStore;
    const view = render(<MessagingRulesSection store={store} hostId="h" hostName="alfa" />);
    await uiIdle();
    // Saving the same 30 days is not offered (#3844): a new number is what reaches the host.
    const days = view.container.querySelector("input[type=number]") as HTMLInputElement | null;
    expect(days).not.toBeNull();
    await act(async () => {
      fireEvent.change(days as HTMLElement, { target: { value: "7" } });
    });
    await press(view, "Salvar retenção");
    expect(view.container.textContent).toContain(`${TEXT} sessão em uso`);
  });

  const GENERIC =
    "O host informou um erro que o app não conhece. Tente de novo; se repetir, confira o log do daemon.";
  for (const [code, shown] of [
    ["invalid_state", TEXT],
    ["quota_exceeded", GENERIC],
  ] as const) {
    test(`the action form shows ${code} as the dictionary text, then the daemon's message`, async () => {
      const store = {
        hostRequest: async () => ({ ok: false, code, message: "ação em uso" }),
        getState: () => ({ secrets: [] }),
        i18n: { t: translator("pt-BR") },
      } as unknown as AppStore;
      const view = render(
        <ActionForm
          store={store}
          hostId="h"
          projectId="p"
          initial={null}
          onClose={() => {}}
          onSaved={() => {}}
        />,
      );
      const submit = document.body.querySelector("button[type=submit]");
      expect(submit).not.toBeNull();
      await act(async () => {
        fireEvent.click(submit as HTMLElement);
      });
      await uiIdle();
      const alert = document.body.querySelector("[role=alert]")?.textContent ?? "";
      expect(alert).toBe(`${shown} ação em uso`);
      view.unmount();
    });

    test(`the changes panel shows ${code} as the dictionary text, then the daemon's message`, async () => {
      const store = {
        hostRequest: async () => ({ ok: false, code, message: "sem mudanças" }),
        hostCommand: async () => null,
        ...hostlessState,
        watchChanges: () => () => {},
        i18n: { t: translator("pt-BR") },
      } as unknown as AppStore;
      const view = render(
        <TContext.Provider value={translator("pt-BR")}>
          <ChangesPanel store={store} hostId="h" target="session:abc" />
        </TContext.Provider>,
      );
      await uiIdle();
      expect(view.container.textContent).toContain(`${shown} sem mudanças`);
    });
  }
});
