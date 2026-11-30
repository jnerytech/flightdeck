import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { SshImportEntry } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, TOKEN } from "../fixtures.ts";
import { settleMaybe, uiIdle, waiter } from "../wait.ts";
import { sshDaemon, sshTarget } from "./daemon.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

setDefaultTimeout(20_000);

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const settle = waiter(4000);

// Issue #5226: Import answers a press at once and ignores a second one while the host reads its config.
// Issue #5227: Apply, Cancel and Close close the preview, and the focus goes back to Import.
const WORDS = {
  en: {
    nav: "SSH",
    import: "Import from SSH config",
    apply: "Import selected",
    cancel: "Cancel",
    close: "Close",
  },
  "pt-BR": {
    nav: "SSH",
    import: "Importar do SSH config",
    apply: "Importar selecionados",
    cancel: "Cancelar",
    close: "Fechar",
  },
} as const;

const entry = (alias: string, exists = false): SshImportEntry => ({
  alias,
  host: `${alias}.example.com`,
  port: 22,
  user: "me",
  identityFile: null,
  proxyJump: null,
  exists,
});

async function open(
  lang: "en" | "pt-BR",
  importEntries: SshImportEntry[],
  hold: string[] = [],
  refuse: string[] = [],
) {
  const d = sshDaemon(cleanups, {
    targets: [sshTarget({ id: "t1", name: "vps" })],
    importEntries,
    hold,
    refuse,
  });
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 60_000 });
  cleanups.push(() => store.dispose());
  await store.roster.add({ name: "pc", url: d.url, token: TOKEN });
  render(<App store={store} />);
  const words = WORDS[lang];
  await settle(() => screen.queryByRole("button", { name: words.nav }) !== null);
  await act(async () => {
    fireEvent.click(screen.queryByRole("button", { name: words.nav }) as HTMLElement);
  });
  await settle(() => screen.queryByRole("button", { name: words.import }) !== null);
  await uiIdle();
  return { d, words };
}

/** Focuses a button, as the keyboard does, and presses it. */
async function press(name: string) {
  const button = screen.queryByRole("button", { name }) as HTMLElement;
  button.focus();
  await act(async () => {
    fireEvent.click(button);
  });
}

const onImport = (name: string) =>
  document.activeElement instanceof HTMLButtonElement &&
  document.activeElement.textContent === name;

for (const lang of ["en", "pt-BR"] as const) {
  describe(`Settings > SSH destinations: Import (${lang})`, () => {
    test("a second press while the host reads the config sends nothing more (#5226)", async () => {
      const { d, words } = await open(lang, [entry("web")], ["ssh.import.preview"]);
      await press(words.import);
      await settleMaybe(() => d.sent("ssh.import.preview").length > 0, 3000);
      const button = screen.queryByRole("button", { name: words.import }) as HTMLElement;
      const busy = button.getAttribute("aria-busy") === "true";
      await act(async () => {
        fireEvent.click(button);
      });
      d.release("ssh.import.preview");
      await settleMaybe(() => screen.queryByRole("button", { name: words.apply }) !== null, 3000);
      expect({ busy, sent: d.sent("ssh.import.preview").length }).toEqual({ busy: true, sent: 1 });
    });

    test("Apply closes the preview and the focus goes back to Import (#5227)", async () => {
      const { words } = await open(lang, [entry("web")]);
      await press(words.import);
      await settleMaybe(() => screen.queryByRole("button", { name: words.apply }) !== null, 3000);
      await press(words.apply);
      await settleMaybe(() => screen.queryByRole("button", { name: words.apply }) === null, 3000);
      await uiIdle();
      expect(onImport(words.import)).toBe(true);
    });

    test("Cancel closes the preview and the focus goes back to Import (#5227)", async () => {
      const { words } = await open(lang, [entry("web")]);
      await press(words.import);
      await settleMaybe(() => screen.queryByRole("button", { name: words.cancel }) !== null, 3000);
      await press(words.cancel);
      await uiIdle();
      expect(onImport(words.import)).toBe(true);
    });

    test("Close, with nothing to import, hands the focus back to Import (#5227)", async () => {
      const { words } = await open(lang, []);
      await press(words.import);
      await settleMaybe(() => screen.queryByRole("button", { name: words.close }) !== null, 3000);
      await press(words.close);
      await uiIdle();
      expect(onImport(words.import)).toBe(true);
    });

    test("a focus the person moved elsewhere meanwhile stays there (#5227)", async () => {
      const { words } = await open(lang, [entry("web")]);
      await press(words.import);
      await settleMaybe(() => screen.queryByRole("button", { name: words.cancel }) !== null, 3000);
      const cancel = screen.queryByRole("button", { name: words.cancel }) as HTMLElement;
      const other = document.querySelector<HTMLElement>("[data-new-target]");
      // The person is on New destination by the time the preview is gone: one step, so the effects see it.
      await act(async () => {
        fireEvent.click(cancel);
        other?.focus();
      });
      await uiIdle();
      expect({ import: onImport(words.import), other: document.activeElement === other }).toEqual({
        import: false,
        other: true,
      });
    });

    test("a refused read leaves Import ready and holding the focus (#5226)", async () => {
      const { words } = await open(lang, [entry("web")], [], ["ssh.import.preview"]);
      await press(words.import);
      await settleMaybe(
        () =>
          screen.queryByRole("button", { name: words.import })?.getAttribute("aria-busy") !==
          "true",
        3000,
      );
      await uiIdle();
      const button = screen.queryByRole("button", {
        name: words.import,
      }) as HTMLButtonElement | null;
      expect({
        ready: button !== null && !button.disabled,
        focused: onImport(words.import),
        preview: screen.queryByRole("button", { name: words.apply }) !== null,
      }).toEqual({ ready: true, focused: true, preview: false });
    });

    test("Apply is busy in place until the host answers, then the preview closes on Import (#5239)", async () => {
      const { d, words } = await open(lang, [entry("web")], ["ssh.import.apply"]);
      await press(words.import);
      await settleMaybe(() => screen.queryByRole("button", { name: words.apply }) !== null, 3000);
      await press(words.apply);
      await settleMaybe(() => d.sent("ssh.import.apply").length > 0, 3000);
      await uiIdle();
      const apply = screen.queryByRole("button", { name: words.apply });
      const importButton = screen.queryByRole("button", { name: words.import });
      const whileHeld = {
        previewOpen: apply !== null,
        applyBusy: apply?.getAttribute("aria-busy") === "true",
        importBusy: importButton?.getAttribute("aria-busy") === "true",
        focusOnImport: onImport(words.import),
      };
      d.release("ssh.import.apply");
      await settleMaybe(() => screen.queryByRole("button", { name: words.apply }) === null, 3000);
      await uiIdle();
      expect({
        whileHeld,
        closed: screen.queryByRole("button", { name: words.apply }) === null,
        focusOnImport: onImport(words.import),
      }).toEqual({
        whileHeld: { previewOpen: true, applyBusy: true, importBusy: true, focusOnImport: false },
        closed: true,
        focusOnImport: true,
      });
    });

    test("while the host imports, Cancel and the ticks wait, so the preview cannot close under the request (#5239)", async () => {
      const { d, words } = await open(lang, [entry("web")], ["ssh.import.apply"]);
      await press(words.import);
      await settleMaybe(() => screen.queryByRole("button", { name: words.apply }) !== null, 3000);
      await press(words.apply);
      await settleMaybe(() => d.sent("ssh.import.apply").length > 0, 3000);
      await uiIdle();
      const cancel = screen.queryByRole("button", { name: words.cancel }) as HTMLButtonElement;
      const tick = document.querySelector<HTMLInputElement>('input[type="checkbox"]');
      const whileHeld = { cancelDisabled: cancel.disabled, tickDisabled: tick?.disabled === true };
      d.release("ssh.import.apply");
      await settleMaybe(() => screen.queryByRole("button", { name: words.apply }) === null, 3000);
      expect(whileHeld).toEqual({ cancelDisabled: true, tickDisabled: true });
    });

    test("a refused import keeps the preview open with Apply ready again (#5239)", async () => {
      const { words } = await open(lang, [entry("web")], [], ["ssh.import.apply"]);
      await press(words.import);
      await settleMaybe(() => screen.queryByRole("button", { name: words.apply }) !== null, 3000);
      await press(words.apply);
      await uiIdle();
      const apply = screen.queryByRole("button", { name: words.apply }) as HTMLButtonElement | null;
      expect({
        previewOpen: apply !== null,
        applyReady: apply !== null && !apply.disabled && apply.getAttribute("aria-busy") !== "true",
        focusOnImport: onImport(words.import),
      }).toEqual({ previewOpen: true, applyReady: true, focusOnImport: false });
    });

    test("closing the preview under an open form puts the focus in the form (#5240)", async () => {
      const { words } = await open(lang, [entry("web")]);
      await press(words.import);
      await settleMaybe(() => screen.queryByRole("button", { name: words.cancel }) !== null, 3000);
      const edit = document.querySelector<HTMLElement>('[data-edit-target="t1"]');
      await act(async () => {
        fireEvent.click(edit as HTMLElement);
      });
      await settleMaybe(() => document.querySelector("form input") !== null, 3000);
      // The preview comes first in the page: its Cancel is the first one.
      const cancel = Array.from(document.querySelectorAll("button")).find(
        (button) => button.textContent === words.cancel,
      ) as HTMLElement;
      cancel.focus();
      await act(async () => {
        fireEvent.click(cancel);
      });
      await uiIdle();
      const active = document.activeElement;
      expect({
        previewGone: screen.queryByRole("button", { name: words.apply }) === null,
        inForm: active instanceof HTMLInputElement && active.closest("form") !== null,
      }).toEqual({ previewGone: true, inForm: true });
    });
  });
}
