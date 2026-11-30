import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { fakeGoogle } from "../fake-google.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { BackupAllPanel } = await import("../../src/features/backup/backup-all-panel.tsx");
const { BackupSchedulePanel } = await import("../../src/features/backup/backup-schedule-panel.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

// #5163: Choose folder, Sign in with Google and Look in Google Drive turn themselves off while their
// work goes on, and a browser takes the focus from a button that turns off. When the work ends the
// button holds the focus again, unless the person moved it. happy-dom keeps the focus on a disabled
// button, so the test drops it to the body the way Chrome does.

const WORDS = {
  en: { folder: "Choose folder", signIn: "Sign in with Google", look: "Look in Google Drive" },
  "pt-BR": {
    folder: "Escolher pasta",
    signIn: "Entrar com o Google",
    look: "Procurar no Google Drive",
  },
} as const;

/** A piece of work that the test ends by hand. */
function gate() {
  let end: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    end = resolve;
  });
  return { promise, end: () => act(async () => end()) };
}

async function mount(language: "en" | "pt-BR", panel: "schedule" | "all") {
  const { platform } = memoryPlatform(false, language);
  const google = fakeGoogle();
  const keyring = new Map<string, string>();
  platform.vault.get = async (id: string) => keyring.get(id) ?? null;
  platform.vault.set = async (id: string, value: string) => {
    keyring.set(id, value);
  };
  platform.vault.delete = async (id: string) => {
    keyring.delete(id);
  };
  platform.vault.canPick = true;
  platform.openExternal = async () => {};
  platform.oauthLoopback = {
    listen: async (state: string) => ({
      port: 4567,
      wait: async () => ({ code: "the-code", state }),
      cancel: () => {},
    }),
  };
  platform.backupFolder = {
    pick: async () => "/backups",
    current: async () => "/backups",
    write: async () => {},
    list: async () => [],
    remove: async () => {},
  };
  const store = new AppStore(platform, {
    baseDelayMs: 600_000,
    vaultWorkFactor: 4,
    google: { config: { clientId: "client-1" }, fetch: google.fetch },
  });
  store.i18n.start();
  if (panel === "all") await store.backupScheduler.signInDrive();
  render(
    <TContext.Provider value={store.i18n.t}>
      {panel === "all" ? <BackupAllPanel store={store} /> : <BackupSchedulePanel store={store} />}
    </TContext.Provider>,
  );
  return { store, platform };
}

const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
/** Whether the keyboard focus is on `element`: a boolean, so a DOM node never reaches a diff. */
const focusOn = (element: HTMLElement | null) =>
  element !== null && document.activeElement === element;
/** Presses the button with the focus on it, then takes the focus away as Chrome does for a button that turned off. */
async function pressAndDrop(name: string) {
  const target = button(name);
  expect(target).not.toBeNull();
  target?.focus();
  await act(async () => void fireEvent.click(target as HTMLElement));
  // Chrome takes the focus from the button it just disabled; happy-dom does not, and a blur of the
  // disabled button does nothing there, so the focus goes to another control and off it.
  const away = screen.getAllByRole("radio")[0] as HTMLElement;
  away.focus();
  away.blur();
  expect(document.activeElement === document.body).toBe(true);
}

describe.each(["en", "pt-BR"] as const)(
  "backup buttons that start slow work give the focus back (%s)",
  (language) => {
    const words = WORDS[language];

    test("Choose folder", async () => {
      const dialog = gate();
      const { platform } = await mount(language, "schedule");
      platform.backupFolder.pick = async () => {
        await dialog.promise;
        return "/backups";
      };
      await pressAndDrop(words.folder);
      expect(button(words.folder)?.disabled).toBe(true);
      await dialog.end();
      const back = await settleMaybe(() => focusOn(button(words.folder)), 1000);
      expect(back).toBe(true);
    });

    test("Sign in with Google", async () => {
      const window = gate();
      const { store } = await mount(language, "schedule");
      store.backupScheduler.signInDrive = async () => {
        await window.promise;
        return "refused";
      };
      await act(async () =>
        fireEvent.click(screen.getByRole("radio", { name: "Google Drive" }) as HTMLElement),
      );
      await pressAndDrop(words.signIn);
      expect(button(words.signIn)?.disabled).toBe(true);
      await window.end();
      const back = await settleMaybe(() => focusOn(button(words.signIn)), 1000);
      expect(back).toBe(true);
    });

    test("Look in Google Drive", async () => {
      const lookup = gate();
      const { store } = await mount(language, "all");
      store.backup.driveList = async () => {
        await lookup.promise;
        return { ok: true, names: [] };
      };
      await act(async () =>
        fireEvent.click(screen.getByRole("radio", { name: "Google Drive" }) as HTMLElement),
      );
      await pressAndDrop(words.look);
      expect(button(words.look)?.disabled).toBe(true);
      await lookup.end();
      const back = await settleMaybe(() => focusOn(button(words.look)), 1000);
      expect(back).toBe(true);
    });

    test("a focus the person moved meanwhile stays where it is", async () => {
      const dialog = gate();
      const { platform } = await mount(language, "schedule");
      platform.backupFolder.pick = async () => {
        await dialog.promise;
        return "/backups";
      };
      await pressAndDrop(words.folder);
      const other = screen.getAllByRole("radio")[0] as HTMLElement;
      other.focus();
      await dialog.end();
      const pulled = await settleMaybe(() => focusOn(button(words.folder)), 300);
      expect([pulled, focusOn(other)]).toEqual([false, true]);
    });
  },
);
