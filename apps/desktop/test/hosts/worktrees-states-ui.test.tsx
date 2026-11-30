import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { WorktreeItem, WorktreesResult } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { HostWorktrees } = await import("../../src/features/hosts/host-worktrees.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

type Lang = "en" | "pt-BR";
const WORDS = {
  en: {
    protectedFilter: "Protected",
    none: "No worktree matches this filter.",
    needs: "Tick the worktrees to remove.",
    removeOne: "Remove 1 worktree",
    confirm: "Remove worktrees",
    refused: "The host refused the removal.",
    noAnswer: "The host did not answer",
    offline: "This host is offline, so its worktrees are not known yet.",
  },
  "pt-BR": {
    protectedFilter: "Protegidas",
    none: "Nenhuma worktree corresponde a este filtro.",
    needs: "Marque as worktrees a remover.",
    removeOne: "Remover 1 worktree",
    confirm: "Remover worktrees",
    refused: "O host recusou a remoção.",
    noAnswer: "O host não respondeu",
    offline: "Este host está offline, então suas worktrees ainda não são conhecidas.",
  },
} as const;

const item = (name: string, over: Partial<WorktreeItem> = {}): WorktreeItem => ({
  projectId: "p1",
  projectName: "api",
  path: `/work/api/.flightdeck/worktrees/${name}`,
  branch: `fd/${name}`,
  cardId: null,
  cardTitle: null,
  column: null,
  prState: null,
  dirty: false,
  unpushed: 0,
  sizeBytes: 100 * 1024 * 1024,
  lastActivity: "2026-10-01T00:00:00.000Z",
  idleDays: 30,
  blockers: [],
  suggested: true,
  ...over,
});

const host = {
  id: "h1",
  name: "pc",
  status: "online",
  hostInfo: { daemonVersion: "x", features: ["worktrees"] },
  sessions: [],
};

/** The panel over a host whose `worktree.list` answers `list`. */
function opened(lang: Lang, list: WorktreesResult, removal?: unknown, hostOver: object = {}) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  store.hostCommand = (async (_host: string, type: string) =>
    type === "worktree.list" ? list : null) as never;
  // A removal answers through `hostRequest`: the panel explains a refusal itself, with no banner.
  store.hostRequest = (async () => removal) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <HostWorktrees store={store} host={{ ...host, ...hostOver } as never} />
    </TContext.Provider>,
  );
  return { store };
}

const rows = () => [...document.querySelectorAll("[data-slot='worktree-row']")] as HTMLElement[];
const region = () => screen.queryByRole("region", { name: "Worktrees" })?.textContent ?? "";
const click = (el: Element) =>
  act(async () => {
    fireEvent.click(el);
  });

describe("a filter that hides every worktree says so (#4668)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the empty list is replaced by a line that says the filter hides every worktree`, async () => {
      const words = WORDS[lang];
      opened(lang, { worktrees: [item("merged")], disks: [] });
      expect(await settleMaybe(() => rows().length === 1)).toBe(true);
      await click(screen.getByRole("button", { name: words.protectedFilter }));
      expect({
        said: await settleMaybe(() => region().includes(words.none)),
        rows: rows().length,
        // A Remove button over nothing to tick is as dangling as the select buttons.
        removeHint: region().includes(words.needs),
      }).toEqual({ said: true, rows: 0, removeHint: false });
    });
  }
});

describe("a row's cut name carries its full text (#4669)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the branch, or the folder when there is no branch, is the title of the name`, async () => {
      const branch = "fd/card-4521-a-branch-name-long-enough-to-be-cut-at-360-px";
      const bare = item("bare", {
        branch: null,
        path: "/work/api/.flightdeck/worktrees/no-branch-here",
      });
      opened(lang, { worktrees: [item("long", { branch }), bare], disks: [] });
      expect(await settleMaybe(() => rows().length === 2)).toBe(true);
      expect({
        branch: screen.queryByTitle(branch) !== null,
        folder: screen.queryByTitle(bare.path) !== null,
      }).toEqual({ branch: true, folder: true });
    });
  }
});

describe("a removal the host refused is a refusal, not silence (#4670)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    for (const [what, removal, said, notSaid, ticked] of [
      [
        "a refusal says so, with the host's reason",
        { ok: false, code: "unavailable", message: "git is busy" },
        [WORDS[lang].refused, "git is busy"],
        WORDS[lang].noAnswer,
        true,
      ],
      [
        "a connection lost mid-removal keeps the line about no answer",
        { ok: false, code: "offline", message: "connection lost" },
        [WORDS[lang].noAnswer],
        WORDS[lang].refused,
        false,
      ],
    ] as const) {
      test(`${lang}: ${what}`, async () => {
        const words = WORDS[lang];
        opened(lang, { worktrees: [item("merged")], disks: [] }, removal);
        expect(await settleMaybe(() => rows().length === 1)).toBe(true);
        await click(screen.getByRole("checkbox"));
        await click(screen.getByRole("button", { name: words.removeOne }));
        await click(
          within(screen.getByRole("alertdialog")).getByRole("button", { name: words.confirm }),
        );
        expect(await settleMaybe(() => said.every((line) => region().includes(line)))).toBe(true);
        expect(region().includes(notSaid)).toBe(false);
        // A refusal changed nothing: the ticks stay, so the same removal can be tried again.
        const box = screen.queryByRole("checkbox") as HTMLInputElement | null;
        expect(box?.checked).toBe(ticked);
      });
    }
  }
});

describe("after Try again reads the worktrees, the focus stays in the panel (#4774)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the focus is on the panel's first button, not the body`, async () => {
      const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
      store.i18n.start();
      let reads = 0;
      store.hostCommand = (async (_host: string, type: string) =>
        type === "worktree.list" && reads++ > 0
          ? { worktrees: [item("merged")], disks: [] }
          : null) as never;
      render(
        <TContext.Provider value={store.i18n.t}>
          <HostWorktrees store={store} host={host as never} />
        </TContext.Provider>,
      );
      const retry = store.i18n.t("worktrees.retry");
      expect(await settleMaybe(() => screen.queryByRole("button", { name: retry }) !== null)).toBe(
        true,
      );
      await act(async () => {
        (screen.getByRole("button", { name: retry }) as HTMLElement).focus();
        fireEvent.click(screen.getByRole("button", { name: retry }));
      });
      expect(await settleMaybe(() => rows().length === 1)).toBe(true);
      const first = screen
        .queryByRole("region", { name: store.i18n.t("worktrees.title") })
        ?.querySelector("button");
      expect(first).not.toBeNull();
      expect(document.activeElement === first).toBe(true);
    });
  }
});

describe("an offline host whose worktrees were never read says so (#4684)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the body names the offline host instead of staying empty`, async () => {
      const words = WORDS[lang];
      opened(lang, { worktrees: [item("merged")], disks: [] }, undefined, { status: "offline" });
      expect({
        said: await settleMaybe(() => region().includes(words.offline)),
        rows: rows().length,
      }).toEqual({ said: true, rows: 0 });
    });
  }

  test("an online host does not say it is offline while its worktrees are read", async () => {
    opened("en", { worktrees: [item("merged")], disks: [] });
    expect(await settleMaybe(() => rows().length === 1)).toBe(true);
    expect(region().includes(WORDS.en.offline)).toBe(false);
  });
});

describe("a card title with no break point stays inside its row (#4685)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the title may shrink and breaks inside its words`, async () => {
      const title = "Fix-the-very-long-unbroken-title-of-this-card-so-it-never-widens-the-row-4685";
      opened(lang, { worktrees: [item("titled", { cardTitle: title })], disks: [] });
      expect(await settleMaybe(() => rows().length === 1)).toBe(true);
      const classes = screen.queryByText(title)?.classList;
      expect({
        shrinks: classes?.contains("min-w-0") ?? false,
        breaks: classes?.contains("break-words") ?? false,
      }).toEqual({ shrinks: true, breaks: true });
    });
  }
});

/** The panel's Remove button for one ticked worktree, confirmed in the dialog. */
async function removeTicked(lang: Lang) {
  const words = WORDS[lang];
  await click(screen.getByRole("button", { name: words.removeOne }));
  await click(within(screen.getByRole("alertdialog")).getByRole("button", { name: words.confirm }));
}

describe("a long project name stays inside its row (#4877)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the project name may shrink and breaks inside its words`, async () => {
      const name =
        "a-very-long-unbroken-project-name-with-no-break-point-so-it-widens-the-row-4877";
      opened(lang, { worktrees: [item("merged", { projectName: name })], disks: [] });
      expect(await settleMaybe(() => rows().length === 1)).toBe(true);
      const classes = screen.queryByText(name)?.classList;
      expect({
        shrinks: classes?.contains("min-w-0") ?? false,
        breaks: classes?.contains("break-words") ?? false,
      }).toEqual({ shrinks: true, breaks: true });
    });
  }
});

describe("a long line about the last removal stays inside the panel (#4876)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: a refusal that names a long path breaks inside its words`, async () => {
      const path =
        "/home/user/very/long/path/that/never/breaks/anywhere/at/all/in/the/message/text";
      opened(
        lang,
        { worktrees: [item("merged")], disks: [] },
        { ok: false, code: "unavailable", message: `fatal: ${path} is dirty` },
      );
      expect(await settleMaybe(() => rows().length === 1)).toBe(true);
      await click(screen.getByRole("checkbox"));
      await removeTicked(lang);
      expect(await settleMaybe(() => region().includes(path))).toBe(true);
      const line = document.querySelector("output span");
      expect(line?.classList.contains("break-words") ?? false).toBe(true);
    });

    test(`${lang}: a kept worktree whose git detail names a long path breaks inside its words`, async () => {
      const path =
        "/home/user/very/long/path/that/never/breaks/anywhere/at/all/in/the/message/text";
      const removal = {
        ok: true,
        data: {
          removed: [],
          kept: [{ path: item("merged").path, reason: "failed", detail: `cannot lock ${path}` }],
        },
      };
      opened(lang, { worktrees: [item("merged")], disks: [] }, removal);
      expect(await settleMaybe(() => rows().length === 1)).toBe(true);
      await click(screen.getByRole("checkbox"));
      await removeTicked(lang);
      expect(await settleMaybe(() => region().includes(path))).toBe(true);
      const lines = [...document.querySelectorAll("output span")];
      expect(lines.every((line) => line.classList.contains("break-words"))).toBe(true);
    });
  }
});

describe("a removal with no measurable size counts its worktrees in the singular too (#4878)", () => {
  const SAID = {
    en: { one: "Removed 1 worktree", many: "Removed 2 worktrees" },
    "pt-BR": { one: "Removeu 1 worktree", many: "Removeu 2 worktrees" },
  } as const;
  for (const lang of ["en", "pt-BR"] as const) {
    for (const [count, expected, notExpected] of [
      [1, SAID[lang].one, `${SAID[lang].one}s`],
      [2, SAID[lang].many, ""],
    ] as const) {
      test(`${lang}: ${count} removed with no size`, async () => {
        const names = ["merged", "stale"].slice(0, count);
        const removal = {
          ok: true,
          data: { removed: names.map((n) => ({ path: item(n).path, freedBytes: null })), kept: [] },
        };
        opened(lang, { worktrees: names.map((n) => item(n)), disks: [] }, removal);
        expect(await settleMaybe(() => rows().length === count)).toBe(true);
        await click(
          screen.getByRole("button", {
            name: lang === "en" ? "Select all that can go" : "Selecionar todas que podem sair",
          }),
        );
        await click(
          screen.getByRole("button", {
            name:
              count === 1
                ? WORDS[lang].removeOne
                : lang === "en"
                  ? "Remove 2 worktrees"
                  : "Remover 2 worktrees",
          }),
        );
        await click(
          within(screen.getByRole("alertdialog")).getByRole("button", {
            name: WORDS[lang].confirm,
          }),
        );
        expect(await settleMaybe(() => region().includes(expected))).toBe(true);
        expect(notExpected === "" || !region().includes(notExpected)).toBe(true);
      });
    }
  }
});

describe("after the removal's dialog closes, the focus stays in the panel (#4879)", () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => {
    for (const undo of cleanups.splice(0)) undo();
  });
  const SCAN = { en: "Scan again", "pt-BR": "Verificar de novo" } as const;
  const focused = () => {
    const el = document.activeElement;
    return el?.tagName === "BUTTON" ? (el.textContent ?? "").trim() : (el?.tagName ?? "none");
  };
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: a confirmed removal leaves the focus on Scan again, not the page`, async () => {
      const words = WORDS[lang];
      // The shell's content region, where the shared dialog would send a focus that has nowhere to go.
      const region = document.createElement("main");
      region.id = "app-content";
      region.tabIndex = -1;
      document.body.append(region);
      cleanups.push(() => region.remove());
      const removal = {
        ok: true,
        data: { removed: [{ path: item("merged").path, freedBytes: 5 }], kept: [] },
      };
      opened(lang, { worktrees: [item("merged")], disks: [] }, removal);
      expect(await settleMaybe(() => rows().length === 1)).toBe(true);
      await click(screen.getByRole("checkbox"));
      (screen.getByRole("button", { name: words.removeOne }) as HTMLElement).focus();
      await click(screen.getByRole("button", { name: words.removeOne }));
      await click(
        within(screen.getByRole("alertdialog")).getByRole("button", { name: words.confirm }),
      );
      const landed = await settleMaybe(() => focused() === SCAN[lang]);
      expect({ landed, on: focused() }).toEqual({ landed: true, on: SCAN[lang] });
    });

    test(`${lang}: Cancel gives the focus back to Remove`, async () => {
      const words = WORDS[lang];
      opened(lang, { worktrees: [item("merged")], disks: [] });
      expect(await settleMaybe(() => rows().length === 1)).toBe(true);
      await click(screen.getByRole("checkbox"));
      (screen.getByRole("button", { name: words.removeOne }) as HTMLElement).focus();
      await click(screen.getByRole("button", { name: words.removeOne }));
      await click(
        within(screen.getByRole("alertdialog")).getByRole("button", {
          name: lang === "en" ? "Cancel" : "Cancelar",
        }),
      );
      await settleMaybe(() => focused() === words.removeOne);
      expect(focused()).toBe(words.removeOne);
    });
  }
});

describe("an empty list and a filter with no match are announced (#5380)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: a status region that was already in the page says the no-match line, then empties`, async () => {
      const words = WORDS[lang];
      const { store } = opened(lang, { worktrees: [item("merged")], disks: [] });
      expect(await settleMaybe(() => rows().length === 1)).toBe(true);
      const status = document.querySelector("output");
      await click(screen.getByRole("button", { name: words.protectedFilter }));
      const filled = status?.textContent;
      await click(screen.getByRole("button", { name: store.i18n.t("worktrees.all") }));
      expect({
        mounted: status?.isConnected ?? false,
        filled,
        emptied: status?.textContent,
      }).toEqual({ mounted: true, filled: words.none, emptied: "" });
    });

    test(`${lang}: a scan that finds no worktree says so in the same region`, async () => {
      const { store } = opened(lang, { worktrees: [item("merged")], disks: [] });
      expect(await settleMaybe(() => rows().length === 1)).toBe(true);
      const status = document.querySelector("output");
      store.hostCommand = (async () => ({ worktrees: [], disks: [] })) as never;
      await click(screen.getByRole("button", { name: store.i18n.t("worktrees.scan") }));
      const empty = store.i18n.t("worktrees.empty");
      expect(await settleMaybe(() => status?.textContent === empty)).toBe(true);
      expect(status?.isConnected ?? false).toBe(true);
    });
  }
});

describe("the lines about a removal are written into a region that was already in the page (#5381)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: a refused removal fills the same output the panel showed empty`, async () => {
      opened(
        lang,
        { worktrees: [item("merged")], disks: [] },
        { ok: false, code: "unavailable", message: "fatal: the folder is busy" },
      );
      expect(await settleMaybe(() => rows().length === 1)).toBe(true);
      const last = () => [...document.querySelectorAll("output")].at(-1);
      const before = last();
      const emptyBefore = before?.textContent === "";
      await click(screen.getByRole("checkbox"));
      await removeTicked(lang);
      expect(await settleMaybe(() => region().includes("fatal: the folder is busy"))).toBe(true);
      expect({
        sameRegion: before !== undefined && last() === before,
        said: last()?.textContent?.includes("fatal: the folder is busy") ?? false,
        emptyBefore,
      }).toEqual({ sameRegion: true, said: true, emptyBefore: true });
    });
  }
});
