import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { BackupPanel } = await import("../../src/features/vault/backup-panel.tsx");
const { translator } = await import("../../src/i18n/index.ts");

setDefaultTimeout(20_000);
afterEach(cleanup);

/** Not a secret: a placeholder long enough for the form. */
const PASS = "placeholder phrase 123";

/**
 * #5416: a refused passphrase was said in a box under the form, but the field that was wrong was not
 * marked invalid and carried no description, so a screen reader on it heard nothing.
 *
 * The Backup tab over a store whose answers are the refusals the test names.
 */
function mount(language: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  store.secrets.previewImport = (async () => ({ ok: false, code: "unreadable" })) as never;
  store.secrets.exportFile = (async () => ({ ok: false, code: "mismatch" })) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <BackupPanel store={store} />
    </TContext.Provider>,
  );
}

const field = (label: string) => screen.queryByLabelText(label) as HTMLInputElement | null;
const fill = async (label: string, value: string) => {
  const target = field(label);
  expect(target).not.toBeNull();
  await act(async () => {
    fireEvent.change(target as HTMLElement, { target: { value } });
  });
};
const press = async (name: string) => {
  const target = screen.queryByRole("button", { name });
  expect(target).not.toBeNull();
  await act(async () => {
    fireEvent.click(target as HTMLElement);
  });
};
/** What a screen reader reads as the field's description: the text of the elements it points at. */
const described = (target: HTMLElement | null) =>
  (target?.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");

describe.each(["en", "pt-BR"] as const)(
  "vault Backup tab: a refusal belongs to its field (%s)",
  (language) => {
    const t = translator(language);

    test("a wrong file passphrase marks the field invalid and described by the error", async () => {
      mount(language);
      const label = t("vault.backup.filePassphrase");
      await fill(label, PASS);
      await press(t("vault.backup.import"));
      const marked = await settleMaybe(
        () => field(label)?.getAttribute("aria-invalid") === "true",
        1000,
      );
      expect(marked).toBe(true);
      expect(described(field(label))).toContain(t("vault.backup.error.unreadable"));
    });

    test("editing the file passphrase clears the mark", async () => {
      mount(language);
      const label = t("vault.backup.filePassphrase");
      await fill(label, PASS);
      await press(t("vault.backup.import"));
      const marked = await settleMaybe(
        () => field(label)?.getAttribute("aria-invalid") === "true",
        1000,
      );
      expect(marked).toBe(true);
      await fill(label, `${PASS}!`);
      expect(field(label)?.getAttribute("aria-invalid")).toBeNull();
    });

    test("passphrases that do not match mark the confirmation field", async () => {
      mount(language);
      const confirm = t("vault.backup.confirm");
      await fill(t("vault.backup.passphrase"), PASS);
      await fill(confirm, `${PASS}x`);
      await press(t("vault.backup.export"));
      const marked = await settleMaybe(
        () => field(confirm)?.getAttribute("aria-invalid") === "true",
        1000,
      );
      expect(marked).toBe(true);
      expect(described(field(confirm))).toContain(t("vault.backup.error.mismatch"));
      expect(field(t("vault.backup.passphrase"))?.getAttribute("aria-invalid")).toBeNull();
    });
  },
);
