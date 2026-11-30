import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe, waiter } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { BackupPanel } = await import("../../src/features/vault/backup-panel.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);
const settle = waiter(1500);

const WORDS = {
  en: {
    passphrase: "Passphrase",
    confirm: "Confirm passphrase",
    export: "Export vault",
  },
  "pt-BR": {
    passphrase: "Frase-senha",
    confirm: "Confirmar frase-senha",
    export: "Exportar cofre",
  },
} as const;

/** Not a secret: a placeholder long enough for the form. */
const PASS = "placeholder phrase 123";

/**
 * #5188: a saved backup clears both passphrases, which turns Export off with the focus on it, so the
 * focus fell to the page body.
 *
 * The Backup tab with an export the vault has not answered yet. `finish` ends it with the outcome
 * the test names.
 */
function mount(language: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  let finish: (outcome: { ok: true } | { ok: false; code: string }) => void = () => {};
  store.secrets.exportFile = (() =>
    new Promise((resolve) => {
      finish = resolve;
    })) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <BackupPanel store={store} />
    </TContext.Provider>,
  );
  return { finish: (outcome: { ok: true } | { ok: false; code: string }) => finish(outcome) };
}

const field = (label: string) => screen.queryByLabelText(label) as HTMLInputElement | null;
const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const fill = async (label: string, value: string) => {
  const target = field(label);
  expect(target).not.toBeNull();
  await act(async () => {
    fireEvent.change(target as HTMLElement, { target: { value } });
  });
};

/**
 * Presses Export with the focus on it, then lets the browser drop that focus the way Chrome does when
 * the button it holds turns off (happy-dom leaves it): the focus goes to the page body.
 */
async function pressAndDrop(language: "en" | "pt-BR") {
  const words = WORDS[language];
  await fill(words.passphrase, PASS);
  await fill(words.confirm, PASS);
  const exportButton = button(words.export);
  expect(exportButton).not.toBeNull();
  exportButton?.focus();
  await act(async () => {
    fireEvent.click(exportButton as HTMLElement);
  });
  const other = field(words.passphrase);
  other?.focus();
  other?.blur();
  expect(document.activeElement === document.body).toBe(true);
}

describe.each(["en", "pt-BR"] as const)(
  "vault Backup tab: focus after Export vault (%s)",
  (language) => {
    const words = WORDS[language];

    test("a saved backup clears the passphrases, and the focus goes to the first one", async () => {
      const { finish } = mount(language);
      await pressAndDrop(language);
      await act(async () => finish({ ok: true }));
      const landed = await settleMaybe(
        () => document.activeElement === field(words.passphrase),
        1000,
      );
      expect(landed).toBe(true);
    });

    test("a refused backup keeps the passphrases, and the focus goes back to Export", async () => {
      const { finish } = mount(language);
      await pressAndDrop(language);
      await act(async () => finish({ ok: false, code: "mismatch" }));
      await settle(() => button(words.export)?.disabled === false);
      const landed = await settleMaybe(() => document.activeElement === button(words.export), 1000);
      expect(landed).toBe(true);
    });
  },
);
