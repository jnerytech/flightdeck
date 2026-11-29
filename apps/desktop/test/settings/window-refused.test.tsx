import { afterEach, describe, expect, test } from "bun:test";
import { chooseFromAccountMenu } from "../account/menu.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, settleMaybe } from "../wait.ts";

registerDom();
const { cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

afterEach(() => cleanup());

const WORDS = {
  en: {
    menu: "Settings",
    theme: "Theme",
    autostart: "Start with Windows",
    tray: "Closing the window sends it to the tray",
    said: "The system refused the change: ",
  },
  "pt-BR": {
    menu: "Configurações",
    theme: "Tema",
    autostart: "Iniciar com o Windows",
    tray: "Fechar a janela manda para a bandeja",
    said: "O sistema recusou a mudança: ",
  },
} as const;

/** The app on the Settings page, with an OS whose autostart and tray calls refuse while `refuse.on` is set. */
async function opened(lang: "en" | "pt-BR") {
  const mem = memoryPlatform(false, lang);
  const refuse = { on: false };
  let enabled = false;
  mem.platform.autostart = {
    supported: true,
    isEnabled: async () => enabled,
    setEnabled: async (value) => {
      if (refuse.on) throw new Error("registry denied");
      enabled = value;
    },
  };
  mem.platform.setCloseToTray = async () => {
    if (refuse.on) throw new Error("tray denied");
  };
  const store = new AppStore(mem.platform);
  render(<App store={store} />);
  await chooseFromAccountMenu(WORDS[lang].menu);
  await settle(() => screen.queryByLabelText(WORDS[lang].theme) !== null);
  refuse.on = true;
  return { refuse, store };
}

const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const alerts = () =>
  screen
    .queryAllByRole("alert")
    .map((a) => a.textContent ?? "")
    .join(" | ");

describe("a Window change the OS refuses keeps the setting and says so (#4895)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const words = WORDS[lang];

    test(`${lang}: a refused Start with Windows stays off and names the refusal`, async () => {
      await opened(lang);
      fireEvent.click(box(words.autostart));
      const told = await settleMaybe(() => alerts().includes(`${words.said}registry denied`));
      expect({ told, on: box(words.autostart).checked }).toEqual({ told: true, on: false });
    });

    test(`${lang}: a refused tray change stays on and names the refusal`, async () => {
      await opened(lang);
      fireEvent.click(box(words.tray));
      const told = await settleMaybe(() => alerts().includes(`${words.said}tray denied`));
      expect({ told, on: box(words.tray).checked }).toEqual({ told: true, on: true });
    });

    test(`${lang}: the next change that works takes the notice away`, async () => {
      const { refuse } = await opened(lang);
      fireEvent.click(box(words.autostart));
      expect(await settleMaybe(() => alerts().includes("registry denied"))).toBe(true);
      refuse.on = false;
      fireEvent.click(box(words.autostart));
      const gone = await settleMaybe(() => !alerts().includes("registry denied"));
      expect({ gone, on: box(words.autostart).checked }).toEqual({ gone: true, on: true });
    });
  }
});
