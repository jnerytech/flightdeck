import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { RulesEditor } = await import("../../src/features/vault/rules-editor.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

/**
 * #5019: at 360 px the rule's move and remove buttons are three long labels in a row that never wraps, and the
 * secret's name in the title has no break class. happy-dom has no layout, so the test reads the classes and the rule.
 */
const LONG = `rules-${"x".repeat(80)}`;

async function open(language: "pt-BR" | "en") {
  const { store, secretIds } = await fakeHostStore(
    { "vault.rules.get": () => ({ rules: [] }) },
    { features: ["actions"], secrets: [LONG], language },
  );
  const id = secretIds[0] ?? "";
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
  fireEvent.click(screen.getByRole("button", { name: t("vaultRulesUi.add") }));
  return t;
}

const stylesheet = () => {
  try {
    return readFileSync(join(import.meta.dir, "../../src/styles/vault.css"), "utf8");
  } catch {
    return "";
  }
};

describe.each(["pt-BR", "en"] as const)("the rules editor at 360 px (%s)", (language) => {
  test("the rule's buttons sit in a row that wraps", async () => {
    const t = await open(language);
    const row = screen.queryByRole("button", {
      name: t("vaultRulesUi.up", { n: 1 }),
    })?.parentElement;
    expect(/\brule-actions\b/.test(row?.className ?? "")).toBe(true);
    expect(
      /\.rule-actions[^}]*flex-wrap:\s*wrap/s.test(stylesheet().replace(/@utility /g, ".")),
    ).toBe(true);
  });

  test("the footer's Add, Save and Cancel sit in a row that wraps", async () => {
    const t = await open(language);
    const row = screen.queryByRole("button", { name: t("vaultRulesUi.save") })?.parentElement;
    expect(/\brule-actions\b/.test(row?.className ?? "")).toBe(true);
  });

  test("the secret's name in the title breaks inside the panel", async () => {
    const t = await open(language);
    const title = screen.queryByRole("heading", { name: t("vaultRulesUi.title", { name: LONG }) });
    expect(title).not.toBeNull();
    // overflow-wrap is inherited: a class on the editor covers the title, the scope note and the hosts line.
    const editor = title?.parentElement;
    expect(/\bwrap-anywhere\b/.test(editor?.className ?? "")).toBe(true);
  });
});
