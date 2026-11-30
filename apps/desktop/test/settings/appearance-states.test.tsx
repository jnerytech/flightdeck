import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { AppearanceSection } = await import("../../src/features/settings/appearance-section.tsx");
const { SettingsView } = await import("../../src/features/home/settings-view.tsx");
const { translator } = await import("../../src/i18n/index.ts");

afterEach(cleanup);

type Lang = "en" | "pt-BR";

/** Settings, Appearance and Language: the language names, a choice that cannot be kept, and the cache lifetime's reason (#4578, #4579, #4580). */
const WORDS = {
  en: {
    timer: "Prompt cache timer",
    lifetime: "Cache lifetime",
    why: "Turn on the prompt cache timer to choose its lifetime.",
  },
  "pt-BR": {
    timer: "Contador do cache do prompt",
    lifetime: "Duração do cache",
    why: "Ligue o contador do cache do prompt para escolher a duração.",
  },
} as const;

function section(lang: Lang) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  render(
    <AppearanceSection
      store={store}
      t={store.i18n.t}
      theme="system"
      onTheme={() => {}}
      density="compact"
      onDensity={() => {}}
      lang={lang}
      onLang={() => {}}
    />,
  );
  return store;
}

describe.each(["en", "pt-BR"] as const)("Settings, Appearance (%s)", (lang) => {
  const w = WORDS[lang];
  const langOf = (name: string) => screen.queryByRole("option", { name })?.getAttribute("lang");

  test("each language option carries its own language, so a screen reader uses the right voice (#4578)", () => {
    section(lang);
    expect({ pt: langOf("Português (Brasil)"), en: langOf("English") }).toEqual({
      pt: "pt-BR",
      en: "en",
    });
  });

  test("the simple Settings view marks its language options the same way (#4578)", () => {
    render(
      <SettingsView
        t={translator(lang, "simple")}
        lang={lang}
        onLang={() => {}}
        theme="system"
        onTheme={() => {}}
        folders={[]}
        onAddFolder={async () => true}
        canPickFolder={false}
        onPickFolder={async () => null}
        notifications={true}
        onNotifications={() => {}}
        canSwitch={true}
        onShowEverything={() => {}}
      />,
    );
    expect({ pt: langOf("Português (Brasil)"), en: langOf("English") }).toEqual({
      pt: "pt-BR",
      en: "en",
    });
  });

  test("with the timer off the lifetime select names the reason; turning it on takes both away (#4580)", async () => {
    section(lang);
    const select = () => screen.queryByLabelText(w.lifetime) as HTMLSelectElement | null;
    const describedBy = () => select()?.getAttribute("aria-describedby") ?? null;
    const reason = () => screen.queryByText(w.why);
    const off = { said: reason() !== null, named: describedBy() === reason()?.id };
    await act(async () => {
      fireEvent.click(screen.queryByLabelText(w.timer) as HTMLElement);
    });
    expect({ off, on: { said: reason() !== null, named: describedBy() !== null } }).toEqual({
      off: { said: true, named: true },
      on: { said: false, named: false },
    });
  });
});

describe.each(["en", "pt-BR"] as const)("a choice the browser will not keep (%s)", (lang) => {
  /** A store whose storage refuses every write, as a full or blocked `localStorage` does. */
  function refusing() {
    const mem = memoryPlatform(false, lang);
    mem.platform.storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    const store = new AppStore(mem.platform, { baseDelayMs: 600_000 });
    store.i18n.start();
    return store;
  }
  const attempt = (change: () => void) => {
    try {
      change();
      return "done";
    } catch {
      return "threw";
    }
  };
  const other = lang === "en" ? "pt-BR" : "en";

  test("the language still switches for this session (#4579)", () => {
    const store = refusing();
    const result = attempt(() => store.i18n.setLang(other));
    expect({ result, lang: store.i18n.lang }).toEqual({ result: "done", lang: other });
  });

  test("the theme still changes for this session (#4579)", () => {
    const store = refusing();
    const result = attempt(() => store.theme.setMode("dark"));
    expect({ result, mode: store.theme.mode }).toEqual({ result: "done", mode: "dark" });
  });

  test("the density still changes for this session (#4579)", () => {
    const store = refusing();
    const result = attempt(() => store.density.set("comfortable"));
    expect({ result, density: store.density.value }).toEqual({
      result: "done",
      density: "comfortable",
    });
  });

  test("the tab order still changes for this session (#4579)", () => {
    const store = refusing();
    const result = attempt(() => store.tabOrder.set("sequential"));
    expect({ result, order: store.tabOrder.value }).toEqual({
      result: "done",
      order: "sequential",
    });
  });

  test("the cache timer and its lifetime still change for this session (#4579)", () => {
    const store = refusing();
    const result = attempt(() => {
      store.cacheTimer.setEnabled(true);
      store.cacheTimer.setTtl(3_600_000);
    });
    expect({ result, on: store.cacheTimer.enabled, ttl: store.cacheTimer.ttl }).toEqual({
      result: "done",
      on: true,
      ttl: 3_600_000,
    });
  });

  test("the terminal font and the screen reader switch still change for this session (#4579)", () => {
    const store = refusing();
    const result = attempt(() => {
      store.terminalFont.set(16);
      store.terminalReader.set(true);
    });
    expect({
      result,
      font: store.terminalFont.value,
      reader: store.terminalReader.value,
    }).toEqual({ result: "done", font: 16, reader: true });
  });
});

describe.each(["en", "pt-BR"] as const)(
  "a choice the browser will not keep, said in place (%s)",
  (lang) => {
    const said =
      lang === "en"
        ? "The browser would not save your choices, so they last until the app closes."
        : "O navegador não quis guardar suas escolhas; elas valem até fechar o app.";
    const language = lang === "en" ? "Language" : "Idioma";

    /** A store whose storage refuses every write (`refuse`) or keeps them, drawn as the Appearance block with live choices. */
    function live(refuse: boolean) {
      const mem = memoryPlatform(false, lang);
      const store = new AppStore(mem.platform, { baseDelayMs: 600_000 });
      store.i18n.start();
      if (refuse) {
        // The storage turns full after the start, so the first refusal is the person's own choice.
        mem.platform.storage.setItem = () => {
          throw new Error("QuotaExceededError");
        };
      }
      const view = () => (
        <AppearanceSection
          store={store}
          t={store.i18n.t}
          theme="system"
          onTheme={(mode) => store.theme.setMode(mode)}
          density="compact"
          onDensity={(density) => store.density.set(density)}
          lang={store.i18n.lang}
          onLang={(next) => store.i18n.setLang(next)}
        />
      );
      render(view());
      return { store, view, mem };
    }
    const line = () => screen.queryByText(said);

    test("a refused write says, once and in place, that the choices last until the app closes", async () => {
      const { store } = live(true);
      const before = line() !== null;
      await act(async () => {
        store.theme.setMode("dark");
        store.density.set("comfortable");
      });
      expect({ before, after: line() !== null, status: line()?.tagName }).toEqual({
        before: false,
        after: true,
        status: "OUTPUT",
      });
    });

    test("a storage that keeps the choices says nothing", async () => {
      const { store } = live(false);
      await act(async () => {
        store.theme.setMode("dark");
      });
      expect(line()).toBeNull();
    });

    test("the line goes when the choice is kept again", async () => {
      const { store, mem } = live(true);
      await act(async () => {
        store.theme.setMode("dark");
      });
      const showing = line() !== null;
      mem.platform.storage.setItem = () => {};
      await act(async () => {
        store.theme.setMode("light");
      });
      expect({ showing, after: line() !== null }).toEqual({ showing: true, after: false });
    });

    test("the line stays in the page, empty, so a screen reader hears it when it comes", () => {
      live(false);
      const empty = document.querySelector("output.setting-note");
      expect({
        there: empty !== null,
        text: empty?.textContent,
        hidden: empty?.className.includes("empty:hidden"),
      }).toEqual({
        there: true,
        text: "",
        hidden: false,
      });
    });

    test("the focus stays on the select that changed while the line comes up", async () => {
      const { store } = live(true);
      const select = screen.queryByLabelText(language) as HTMLSelectElement;
      select.focus();
      await act(async () => {
        store.theme.setMode("dark");
      });
      expect({ said: line() !== null, kept: document.activeElement === select }).toEqual({
        said: true,
        kept: true,
      });
    });
  },
);
