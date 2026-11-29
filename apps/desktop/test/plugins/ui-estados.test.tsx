import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settle, settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { PluginsPage } = await import("../../src/features/plugins/page.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

type Lang = "en" | "pt-BR";

const WORDS = {
  en: {
    noHost: "No online host keeps plugins. Bring a host that has them online to see them here.",
    failed: "Could not read this host's plugins.",
    retry: "Try again",
    pin: "Pin version deploy-tools",
    none: "No plugin installed.",
    available: "Available",
    install: "Install outro",
    previewFailed: "The content of outro could not be read from the host.",
    remove: "Remove deploy-tools",
    removePlugin: "Remove plugin",
    update: "Update deploy-tools",
    updateWhy: "This version is pinned: use Unpin version first to update it.",
    removeOutro: "Remove outro-tools",
    dropAcme: "Remove marketplace acme",
    dropBeta: "Remove marketplace beta",
    dropConfirm: "Remove",
    marketplaces: "Marketplaces",
    folder: "Folder of a local plugin",
    source: "Marketplace source",
    addMarketplace: "Add marketplace",
    addConfirm: "Add",
    offline:
      "The host is offline: check that the daemon runs there (flightdeckd start) and that the network reaches its address.",
  },
  "pt-BR": {
    noHost: "Nenhum host online guarda plugins. Ligue um host que os tenha para vê-los aqui.",
    failed: "Não foi possível ler os plugins deste host.",
    retry: "Tentar de novo",
    pin: "Fixar versão deploy-tools",
    none: "Nenhum plugin instalado.",
    available: "Disponíveis",
    install: "Instalar outro",
    previewFailed: "Não foi possível ler do host o conteúdo de outro.",
    remove: "Remover deploy-tools",
    removePlugin: "Remover plugin",
    update: "Atualizar deploy-tools",
    updateWhy: "Esta versão está fixada: use Soltar versão antes de atualizar.",
    removeOutro: "Remover outro-tools",
    dropAcme: "Remover marketplace acme",
    dropBeta: "Remover marketplace beta",
    dropConfirm: "Remover",
    marketplaces: "Marketplaces",
    folder: "Pasta de um plugin local",
    source: "Fonte do marketplace",
    addMarketplace: "Adicionar marketplace",
    addConfirm: "Adicionar",
    offline:
      "O host está offline: confira se o daemon roda lá (flightdeckd start) e se a rede alcança o endereço.",
  },
} as const;

const PLUGIN = {
  id: "deploy-tools@acme",
  name: "deploy-tools",
  marketplace: "acme",
  version: "1.2.0",
  scope: "user",
  enabled: true,
  path: "/p/deploy-tools",
  pinned: null,
  inventory: null,
  errors: [],
};
const LIST = { installed: [PLUGIN], available: [], marketplaces: [] };

/** What the host says when it refuses a pin. */
const REASON = "No installed plugin deploy-tools@acme.";

/** The command types asked, in order. */
type Asked = Array<{ type: string; options: unknown }>;

/**
 * The page on a store whose commands answer as `answer` says: a value, or `null` for a refusal.
 * `online`: whether the one host that keeps plugins is online.
 */
async function page(lang: Lang, online: boolean, answer: (type: string, nth: number) => unknown) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  seedHosts(store, [{ id: "h1", name: "pc", online, features: ["plugins"] }]);
  const asked: Asked = [];
  store.hostCommand = (async (
    _host: string,
    type: string,
    _payload: unknown,
    options?: unknown,
  ) => {
    asked.push({ type, options });
    return answer(type, asked.filter((a) => a.type === type).length);
  }) as never;
  // A command the page explains itself comes back as a result, with the host's reason on a refusal.
  store.hostRequest = (async (_host: string, type: string) => {
    asked.push({ type, options: undefined });
    const data = answer(type, asked.filter((a) => a.type === type).length);
    if (data !== null && typeof data === "object" && "refusedWith" in data)
      return { ok: false, code: data.refusedWith, message: REASON };
    return data === null ? { ok: false, code: "refused", message: REASON } : { ok: true, data };
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <PluginsPage store={store} />
    </TContext.Provider>,
  );
  await act(async () => {});
  return { asked, store };
}

describe.each(["en", "pt-BR"] as const)("the Plugins page states (%s)", (lang) => {
  const w = WORDS[lang];
  const click = (name: string) =>
    act(async () => {
      fireEvent.click(screen.queryByRole("button", { name }) as HTMLElement);
    });

  test("with no online host that keeps plugins, it says so instead of loading for ever", async () => {
    await page(lang, false, () => LIST);
    expect(screen.queryByText(w.noHost)).not.toBeNull();
  });

  test("a refused list is an error with Try again, not three empty lists", async () => {
    let refuse = true;
    await page(lang, true, () => (refuse ? null : LIST));
    expect(screen.queryByRole("alert")?.textContent?.includes(w.failed)).toBe(true);
    expect(screen.queryByText(w.none)).toBeNull();
    refuse = false;
    await click(w.retry);
    await settle(() => screen.queryByText("deploy-tools") !== null);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a refused refresh after an action keeps the list and offers Try again, which refreshes it", async () => {
    const { asked } = await page(lang, true, (type, nth) => {
      if (type === "plugins.list") return nth === 2 ? null : LIST;
      return {};
    });
    await settle(() => screen.queryByText("deploy-tools") !== null);
    await click(w.pin);
    await settle(() => screen.queryByRole("alert") !== null);
    expect(screen.queryByText("deploy-tools")).not.toBeNull();
    expect(screen.queryByText(w.none)).toBeNull();
    await click(w.retry);
    await settle(() => screen.queryByRole("alert") === null);
    expect(screen.queryByText("deploy-tools")).not.toBeNull();
    // The page has its own Try again, so no toast retry (it would drop the answer).
    const loads = asked.filter((a) => a.type === "plugins.list");
    expect(loads.every((a) => JSON.stringify(a.options) === '{"retry":false}')).toBe(true);
  });

  test("an install whose preview the host refuses says so, instead of loading for ever", async () => {
    const offered = {
      ...LIST,
      available: [{ id: "outro@acme", name: "outro", marketplace: "acme", version: "0.1.0" }],
    };
    const { asked } = await page(lang, true, (type) => (type === "plugins.list" ? offered : null));
    await settle(() => screen.queryByText("deploy-tools") !== null);
    await act(async () => {
      fireEvent.mouseDown(screen.queryByRole("tab", { name: w.available }) as HTMLElement, {
        button: 0,
      });
    });
    await click(w.install);
    const said = await settleMaybe(() =>
      screen.queryAllByRole("alert").some((node) => node.textContent?.includes(w.previewFailed)),
    );
    expect(said).toBe(true);
    expect(screen.queryByRole("status")).toBeNull();
    // The dialog has its own answer, so no toast retry that would drop it.
    const previews = asked.filter((a) => a.type === "plugins.preview");
    expect(previews.map((a) => JSON.stringify(a.options))).toEqual(['{"retry":false}']);
  });

  test("while a remove is running, Remove is off, so a second click cannot run it twice", async () => {
    const running = Promise.withResolvers<unknown>();
    const { asked } = await page(lang, true, (type) =>
      type === "plugins.uninstall" ? running.promise : LIST,
    );
    await settle(() => screen.queryByText("deploy-tools") !== null);
    await click(w.remove);
    await click(w.removePlugin);
    // Off but still focusable: a disabled button would drop the keyboard's place on the page.
    const button = () => screen.queryByRole("button", { name: w.remove }) as HTMLButtonElement;
    expect([button().getAttribute("aria-disabled"), button().disabled]).toEqual(["true", false]);
    // A click on the off button opens no second confirmation and sends nothing.
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.remove }) as HTMLElement);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(asked.filter((a) => a.type === "plugins.uninstall").length).toBe(1);
    running.resolve({ outcome: "ok", message: "" });
    await settle(() => button().getAttribute("aria-disabled") === null);
  });

  test("a confirmation open when the host goes offline closes with the page, so nothing is confirmed that cannot run (#4858)", async () => {
    const { asked, store } = await page(lang, true, () => LIST);
    await settle(() => screen.queryByText("deploy-tools") !== null);
    await click(w.remove);
    expect(screen.queryByRole("alertdialog") !== null).toBe(true);
    await act(async () => {
      const hosts = store.getState().hosts.map((h) => ({ ...h, status: "offline" }));
      (store as unknown as { update(p: object): void }).update({ hosts });
    });
    await settle(() => screen.queryByText(w.noHost) !== null);
    expect(screen.queryByRole("alertdialog") === null).toBe(true);
    expect(asked.filter((a) => a.type === "plugins.uninstall").length).toBe(0);
  });

  test("a refused pin says why, keeps the row as it was and leaves the focus on Pin", async () => {
    const { asked } = await page(lang, true, (type) => (type === "plugins.pin" ? null : LIST));
    await settle(() => screen.queryByText("deploy-tools") !== null);
    const pin = screen.queryByRole("button", { name: w.pin }) as HTMLElement;
    pin.focus();
    await click(w.pin);
    const said = await settleMaybe(() =>
      screen.queryAllByRole("alert").some((node) => node.textContent?.includes(REASON)),
    );
    expect(said).toBe(true);
    expect(asked.filter((a) => a.type === "plugins.pin").length).toBe(1);
    // Still unpinned (the same button, not "Unpin"), and the keyboard is where it was.
    const again = screen.queryByRole("button", { name: w.pin }) as HTMLElement;
    expect(again.getAttribute("aria-disabled")).toBeNull();
    expect(document.activeElement === again).toBe(true);
  });

  test("a pin the host cannot be reached for says so in the page's language, and a later pin clears it", async () => {
    let reached = false;
    await page(lang, true, (type) => {
      if (type !== "plugins.pin") return LIST;
      return reached ? PLUGIN : { refusedWith: "offline" };
    });
    await settle(() => screen.queryByText("deploy-tools") !== null);
    await click(w.pin);
    const said = await settleMaybe(() =>
      screen.queryAllByRole("alert").some((node) => node.textContent?.includes(w.offline)),
    );
    expect(said).toBe(true);
    reached = true;
    await settle(
      () => screen.queryByRole("button", { name: w.pin })?.getAttribute("aria-disabled") === null,
    );
    await click(w.pin);
    await settle(() => screen.queryByRole("alert") === null);
  });
});

describe.each(["en", "pt-BR"] as const)("the Plugins page after a removal (%s, #4844)", (lang) => {
  const w = WORDS[lang];
  const OTHER = { ...PLUGIN, id: "outro-tools@acme", name: "outro-tools" };
  const click = (name: string) =>
    act(async () => {
      fireEvent.click(screen.queryByRole("button", { name }) as HTMLElement);
    });
  /** What has the focus, as text: a failed check never prints a DOM node. */
  const where = () =>
    `${document.activeElement?.tagName} ${document.activeElement?.getAttribute("aria-label") ?? ""}`;
  const onButton = (name: string) => {
    const button = screen.queryByRole("button", { name });
    return button !== null && document.activeElement === button;
  };

  test("a removed plugin's row takes the focus with it: it goes to the next row's Remove", async () => {
    let gone = false;
    await page(lang, true, (type) => {
      if (type === "plugins.uninstall") {
        gone = true;
        return { outcome: "ok", message: "" };
      }
      return { ...LIST, installed: gone ? [OTHER] : [PLUGIN, OTHER] };
    });
    await settle(() => screen.queryByText("deploy-tools") !== null);
    (screen.queryByRole("button", { name: w.remove }) as HTMLElement).focus();
    await click(w.remove);
    await click(w.removePlugin);
    await settleMaybe(() => screen.queryByText("deploy-tools") === null && onButton(w.removeOutro));
    expect(
      screen.queryByText("deploy-tools") === null && onButton(w.removeOutro),
      `the focus is on ${where()}`,
    ).toBe(true);
  });

  test("a removal the host refuses keeps the row and the focus on its Remove", async () => {
    await page(lang, true, (type) => (type === "plugins.uninstall" ? null : LIST));
    await settle(() => screen.queryByText("deploy-tools") !== null);
    (screen.queryByRole("button", { name: w.remove }) as HTMLElement).focus();
    await click(w.remove);
    await click(w.removePlugin);
    await settle(() => screen.queryByRole("dialog") === null);
    expect(onButton(w.remove), `the focus is on ${where()}`).toBe(true);
  });

  test("the only plugin removed leaves the focus on the folder field", async () => {
    let gone = false;
    await page(lang, true, (type) => {
      if (type === "plugins.uninstall") {
        gone = true;
        return { outcome: "ok", message: "" };
      }
      return { ...LIST, installed: gone ? [] : [PLUGIN] };
    });
    await settle(() => screen.queryByText("deploy-tools") !== null);
    (screen.queryByRole("button", { name: w.remove }) as HTMLElement).focus();
    await click(w.remove);
    await click(w.removePlugin);
    const field = () => screen.queryByLabelText(w.folder);
    await settleMaybe(
      () => screen.queryByText(w.none) !== null && document.activeElement === field(),
    );
    expect(
      screen.queryByText(w.none) !== null && document.activeElement === field(),
      `the focus is on ${where()}`,
    ).toBe(true);
  });

  test("a dropped marketplace's row takes the focus with it: it goes to the next row's Remove", async () => {
    let gone = false;
    const acme = { name: "acme", source: "directory", origin: null };
    const beta = { name: "beta", source: "directory", origin: null };
    await page(lang, true, (type) => {
      if (type === "plugins.marketplaceRemove") {
        gone = true;
        return { outcome: "ok", message: "" };
      }
      return { ...LIST, marketplaces: gone ? [beta] : [acme, beta] };
    });
    await settle(() => screen.queryByText("deploy-tools") !== null);
    await act(async () => {
      fireEvent.mouseDown(screen.queryByRole("tab", { name: w.marketplaces }) as HTMLElement, {
        button: 0,
      });
    });
    await settle(() => screen.queryByRole("button", { name: w.dropAcme }) !== null);
    (screen.queryByRole("button", { name: w.dropAcme }) as HTMLElement).focus();
    await click(w.dropAcme);
    await click(w.dropConfirm);
    await settleMaybe(
      () => screen.queryByRole("button", { name: w.dropAcme }) === null && onButton(w.dropBeta),
    );
    expect(
      screen.queryByRole("button", { name: w.dropAcme }) === null && onButton(w.dropBeta),
      `the focus is on ${where()}`,
    ).toBe(true);
  });
});

/** One long word no break rule can split: a name, a source or an error a person did not choose. */
const LONG = "a-plugin-whose-name-has-no-space-and-would-not-fit-a-narrow-window-at-all-".repeat(2);

/** happy-dom has no layout: the break rules are read from the class names (#4680). */
const breaks = (element: Element | null) =>
  (element?.className ?? "").split(" ").includes("wrap-anywhere");

describe.each(["en", "pt-BR"] as const)("the Plugins page with long texts (%s, #4846)", (lang) => {
  const w = WORDS[lang];
  const openTab = async (name: string) => {
    await act(async () => {
      fireEvent.mouseDown(screen.queryByRole("tab", { name }) as HTMLElement, { button: 0 });
    });
  };
  const LISTED = {
    installed: [{ ...PLUGIN, name: LONG, errors: [LONG] }],
    available: [
      {
        id: "x@acme",
        name: LONG,
        marketplace: LONG,
        version: null,
        description: LONG,
        source: "./x",
      },
    ],
    marketplaces: [{ name: LONG, source: LONG, origin: null }],
  };

  test("an installed plugin's name and error break inside the row", async () => {
    await page(lang, true, () => LISTED);
    await settle(() => screen.queryAllByText(LONG).length > 0);
    expect(screen.queryAllByText(LONG).map(breaks)).toEqual([true, true]);
  });

  test("an available plugin's name, marketplace and description break inside the row", async () => {
    await page(lang, true, () => LISTED);
    await settle(() => screen.queryByRole("tab", { name: w.available }) !== null);
    await openTab(w.available);
    await settle(() => screen.queryAllByText(LONG).length > 0);
    expect(screen.queryAllByText(LONG).map(breaks)).toEqual([true, true, true]);
  });

  test("a marketplace's name and source break inside the row", async () => {
    await page(lang, true, () => LISTED);
    await settle(() => screen.queryByRole("tab", { name: w.marketplaces }) !== null);
    await openTab(w.marketplaces);
    await settle(() => screen.queryAllByText(LONG).length > 0);
    expect(screen.queryAllByText(LONG).map(breaks)).toEqual([true, true]);
  });
});

describe.each(["en", "pt-BR"] as const)(
  "the Plugins page, Update of a pinned plugin (%s, #4850)",
  (lang) => {
    const w = WORDS[lang];
    const PINNED = { ...PLUGIN, pinned: { version: "1.2.0" } };
    const click = (button: HTMLElement) =>
      act(async () => {
        fireEvent.click(button);
      });

    test("Update stays focusable, does nothing and says why", async () => {
      const { asked } = await page(lang, true, () => ({ ...LIST, installed: [PINNED] }));
      await settle(() => screen.queryByText("deploy-tools") !== null);
      const button = screen.queryByRole("button", { name: w.update }) as HTMLButtonElement;
      expect([button.getAttribute("aria-disabled"), button.disabled]).toEqual(["true", false]);
      const why = button.getAttribute("aria-describedby");
      expect(document.getElementById(why ?? "")?.textContent).toBe(w.updateWhy);
      // The keyboard reaches it, and the mouse reads the reason on hover.
      button.focus();
      expect(document.activeElement === button).toBe(true);
      expect(button.title).toBe(w.updateWhy);
      await click(button);
      expect(screen.queryByRole("dialog") === null).toBe(true);
      expect(asked.filter((a) => a.type === "plugins.preview").length).toBe(0);
    });

    test("an unpinned plugin's Update is on and carries no reason", async () => {
      await page(lang, true, () => LIST);
      await settle(() => screen.queryByText("deploy-tools") !== null);
      const button = screen.queryByRole("button", { name: w.update }) as HTMLButtonElement;
      expect([
        button.getAttribute("aria-disabled"),
        button.getAttribute("aria-describedby"),
      ]).toEqual([null, null]);
    });
  },
);

describe.each(["en", "pt-BR"] as const)("the Plugins page, Add marketplace (%s, #4862)", (lang) => {
  const w = WORDS[lang];
  const click = (name: string) =>
    act(async () => {
      fireEvent.click(screen.queryByRole("button", { name }) as HTMLElement);
    });
  const openMarketplaces = async () => {
    await settle(() => screen.queryByText("deploy-tools") !== null);
    await act(async () => {
      fireEvent.mouseDown(screen.queryByRole("tab", { name: w.marketplaces }) as HTMLElement, {
        button: 0,
      });
    });
    await settle(() => screen.queryByLabelText(w.source) !== null);
    return screen.queryByLabelText(w.source) as HTMLInputElement;
  };
  const type = (field: HTMLInputElement, value: string) =>
    act(async () => {
      fireEvent.change(field, { target: { value } });
    });
  const where = () => {
    const on = document.activeElement;
    return `${on?.tagName} ${on?.getAttribute("aria-label") ?? ""}`;
  };

  test("an added marketplace clears the field and leaves the focus on it, ready for the next source", async () => {
    let added = false;
    const { asked } = await page(lang, true, (type) => {
      if (type === "plugins.marketplaceAdd") {
        added = true;
        // The dialog gave the focus back to the Add button, which the cleared field turns off.
        screen.queryByRole("button", { name: w.addMarketplace })?.focus();
        return { outcome: "ok", message: "" };
      }
      return {
        ...LIST,
        marketplaces: added ? [{ name: "acme", source: "github", origin: null }] : [],
      };
    });
    const field = await openMarketplaces();
    await type(field, "acme/tools");
    await click(w.addMarketplace);
    await click(w.addConfirm);
    await settle(() => screen.queryByRole("button", { name: w.dropAcme }) !== null);
    expect(asked.some((a) => a.type === "plugins.marketplaceAdd")).toBe(true);
    expect(document.activeElement === field, `the focus is on ${where()}`).toBe(true);
  });
});
