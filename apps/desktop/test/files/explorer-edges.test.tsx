import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { FileListing, SessionFile } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { settleMaybe, uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { FileExplorer } = await import("../../src/features/files/file-explorer.tsx");
const { SessionFiles } = await import("../../src/features/files/session-files.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

import type { AppStore } from "../../src/lib/app-store.ts";

afterEach(cleanup);

type Lang = "en" | "pt-BR";

const WORDS = {
  en: { empty: "This folder is empty.", emptyNamed: "Folder empty is empty.", retry: "Try again" },
  "pt-BR": {
    empty: "Esta pasta está vazia.",
    emptyNamed: "A pasta empty está vazia.",
    retry: "Tentar de novo",
  },
} as const;

/** A name or path with no space in it runs past a 360 px panel. happy-dom has no layout, so the tests read the classes that let it break. */
const BREAKS = /\b(?:break-words|wrap-anywhere|break-all)\b|overflow-wrap:anywhere/;
const LONG_FILE = `${"configuration-for-the-deployment-".repeat(4)}final.json`;
const LONG_DIR = "a-folder-whose-name-has-no-space-and-keeps-going-for-a-long-while-after-that";

const TREE: Record<string, FileListing> = {
  "": {
    dir: "",
    entries: [
      { name: "empty", kind: "dir" },
      { name: "stuck", kind: "dir" },
      { name: LONG_DIR, kind: "dir" },
      { name: LONG_FILE, kind: "file" },
    ],
    truncated: false,
  },
  empty: { dir: "empty", entries: [], truncated: false },
};

/** A host with the tree above that refuses `stuck` for good, and records each folder it is asked for. */
function host(tree: Record<string, FileListing> = TREE) {
  const asked: string[] = [];
  const store = {
    hostRequest: async (_host: string, type: string, payload: { dir?: string }) => {
      if (type === "file.list") {
        const dir = payload.dir ?? "";
        asked.push(dir);
        if (dir === "stuck") return { ok: false, code: "unavailable", message: "host is busy" };
        return { ok: true, data: tree[dir] };
      }
      return { ok: true, data: { target: "session:abc", root: "/r", base: null, files: [] } };
    },
    system: { canOpenPaths: () => false },
    watchChanges: () => () => {},
  } as unknown as AppStore;
  return { store, asked };
}

const show = async (store: AppStore, lang: Lang) => {
  render(
    <TContext.Provider value={translator(lang)}>
      <FileExplorer store={store} hostId="h" target="session:abc" />
    </TContext.Provider>,
  );
  await uiIdle();
};

const press = async (name: string) => {
  const button = screen.queryByRole("button", { name });
  expect(button).not.toBeNull();
  await act(async () => {
    if (button) fireEvent.click(button);
  });
  await uiIdle();
};

test("the name button the tree uses wraps and grows taller in the stylesheet", () => {
  const css = readFileSync(resolve(import.meta.dir, "../../src/styles/primitives.css"), "utf8");
  const rule = /\[data-name-button\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect({
    wraps: /white-space:\s*normal/.test(rule),
    taller: /height:\s*auto/.test(rule),
    shrinks: /min-width:\s*0/.test(rule),
  }).toEqual({ wraps: true, taller: true, shrinks: true });
});

describe.each(["en", "pt-BR"] as const)("the Files explorer edges (%s)", (lang) => {
  const w = WORDS[lang];

  test("an empty folder says it is empty", async () => {
    const { store } = host();
    await show(store, lang);
    await press("empty");
    expect(screen.queryByText(w.empty)).not.toBeNull();
  });

  test("opening an empty folder is said in a line that was already in the page, and the next folder clears it (#5351)", async () => {
    const { store } = host({
      "": {
        dir: "",
        entries: [
          { name: "empty", kind: "dir" },
          { name: "full", kind: "dir" },
        ],
        truncated: false,
      },
      empty: { dir: "empty", entries: [], truncated: false },
      full: { dir: "full", entries: [{ name: "a.txt", kind: "file" }], truncated: false },
    });
    await show(store, lang);
    const line = () => document.querySelector<HTMLElement>('output[data-slot="files-status"]');
    const before = line();
    const emptyBefore = before !== null && before.textContent === "";
    const unseen = before?.classList.contains("sr-only") ?? false;
    await press("empty");
    const said = line()?.textContent;
    const same = line() === before;
    await press("full");
    expect({ emptyBefore, unseen, same, said, after: line()?.textContent }).toEqual({
      emptyBefore: true,
      unseen: true,
      same: true,
      said: w.emptyNamed,
      after: "",
    });
  });

  test("a late answer of an empty folder does not say it is empty once another folder was opened (#5351)", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { store } = host({
      "": {
        dir: "",
        entries: [
          { name: "empty", kind: "dir" },
          { name: "full", kind: "dir" },
        ],
        truncated: false,
      },
      empty: { dir: "empty", entries: [], truncated: false },
      full: { dir: "full", entries: [{ name: "a.txt", kind: "file" }], truncated: false },
    });
    const inner = store.hostRequest.bind(store);
    store.hostRequest = (async (hostId: string, type: string, payload: { dir?: string }) => {
      if (type === "file.list" && payload.dir === "empty") await gate;
      return inner(hostId, type as never, payload as never);
    }) as typeof store.hostRequest;
    await show(store, lang);
    await press("empty");
    await press("full");
    await act(async () => release());
    await uiIdle();
    const line = document.querySelector<HTMLElement>('output[data-slot="files-status"]');
    expect(line?.textContent).toBe("");
  });

  test("an empty root says so too", async () => {
    const { store } = host({ "": { dir: "", entries: [], truncated: false } });
    await show(store, lang);
    expect(screen.queryByText(w.empty)).not.toBeNull();
  });

  test("Try again keeps the keyboard where it was while the host is asked again", async () => {
    const { store, asked } = host();
    await show(store, lang);
    await press("stuck");
    (screen.queryByRole("button", { name: w.retry }) as HTMLElement).focus();
    await press(w.retry);
    expect(asked.filter((dir) => dir === "stuck")).toHaveLength(2);
    const retry = screen.queryByRole("button", { name: w.retry });
    expect(retry !== null && document.activeElement === retry).toBe(true);
  });

  test("closing and opening a folder while Try again waits does not ask the host a third time", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { store, asked } = host();
    const inner = store.hostRequest.bind(store);
    let stuckAsks = 0;
    store.hostRequest = (async (hostId: string, type: string, payload: { dir?: string }) => {
      if (type === "file.list" && payload.dir === "stuck" && ++stuckAsks === 2) await gate;
      return inner(hostId, type as never, payload as never);
    }) as typeof store.hostRequest;
    await show(store, lang);
    await press("stuck");
    await press(w.retry);
    await press("stuck");
    await press("stuck");
    release();
    await uiIdle();
    expect(asked.filter((dir) => dir === "stuck")).toHaveLength(2);
  });

  test("a long file or folder name breaks inside its row", async () => {
    const { store } = host();
    await show(store, lang);
    const button = (name: string) => screen.queryByRole("button", { name });
    const file = button(LONG_FILE);
    const folder = button(LONG_DIR);
    expect({
      fileName: BREAKS.test(file?.querySelector("[data-name]")?.getAttribute("class") ?? ""),
      fileButton: file?.hasAttribute("data-name-button") === true,
      folderName: BREAKS.test(folder?.querySelector("[data-name]")?.getAttribute("class") ?? ""),
      folderButton: folder?.hasAttribute("data-name-button") === true,
    }).toEqual({ fileName: true, fileButton: true, folderName: true, folderButton: true });
  });

  test("a long path of a file the session wrote breaks inside the list", async () => {
    const path = `src/${"deeply-nested-generated-directory-".repeat(4)}output.ts`;
    const files: SessionFile[] = [
      { path, edits: 2, firstAt: "2026-11-28T09:00:00Z", lastAt: "2026-11-28T10:00:00Z" },
    ];
    const store = {
      hostRequest: async () => ({ ok: true, data: { files } }),
      formatDateTime: () => "today",
    } as unknown as AppStore;
    render(
      <TContext.Provider value={translator(lang)}>
        <SessionFiles store={store} hostId="h" claudeSessionId="s" />
      </TContext.Provider>,
    );
    const listed = await settleMaybe(() => screen.queryByText(path) !== null);
    expect(listed).toBe(true);
    expect(BREAKS.test(screen.queryByText(path)?.getAttribute("class") ?? "")).toBe(true);
  });
});
