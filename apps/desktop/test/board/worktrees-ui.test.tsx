import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { WorktreeItem, WorktreesResult } from "@flightdeck/protocol";
import { formatBytes } from "../../src/i18n/format.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { HostWorktrees } = await import("../../src/features/hosts/host-worktrees.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const MB = 1024 * 1024;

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
  sizeBytes: 100 * MB,
  lastActivity: "2026-10-01T00:00:00.000Z",
  idleDays: 30,
  blockers: [],
  suggested: true,
  ...over,
});

const LIST: WorktreesResult = {
  worktrees: [
    item("merged", { cardId: "c1", cardTitle: "Fix login", column: "done", sizeBytes: 250 * MB }),
    item("dirty", { dirty: true, blockers: ["dirty"], suggested: false, sizeBytes: null }),
    item("ahead", { unpushed: 2, blockers: ["unpushed"], suggested: false }),
    item("live", { blockers: ["live_session"], suggested: false, cardId: "c2", cardTitle: "Docs" }),
    item("fresh", { idleDays: 1, suggested: false, sizeBytes: 10 * MB }),
  ],
  disks: [{ projectId: "p1", totalBytes: 1000 * MB, freeBytes: 400 * MB }],
};

const host = {
  id: "h1",
  name: "pc",
  status: "online",
  hostInfo: { daemonVersion: "x", features: ["worktrees"] },
  sessions: [],
} as never;

function setup(options: { list?: WorktreesResult; language?: "en" | "pt-BR" } = {}) {
  const store = new AppStore(memoryPlatform(false, options.language ?? "en").platform, {
    baseDelayMs: 600_000,
  });
  store.i18n.start();
  const asked: Array<[string, unknown]> = [];
  store.hostCommand = (async (_host: string, type: string, payload: unknown) => {
    asked.push([type, payload]);
    if (type === "worktree.list") return options.list ?? LIST;
    if (type === "worktree.remove") {
      const items = (payload as { items: Array<{ path: string }> }).items;
      return {
        removed: items.map((i) => ({ path: i.path, freedBytes: 250 * MB })),
        kept: [],
      };
    }
    return {};
  }) as never;
  // The removal asks through `hostRequest` (#4670): it answers what the stubbed command answers, read
  // when it is called, so a test that swaps `hostCommand` later still drives it; no answer is a lost connection.
  store.hostRequest = (async (host: string, type: string, payload: unknown) => {
    const data = await (store.hostCommand as (...args: unknown[]) => Promise<unknown>)(
      host,
      type,
      payload,
    );
    return data === null
      ? { ok: false, code: "offline", message: "no answer" }
      : { ok: true, data };
  }) as never;
  const view = () => (
    <TContext.Provider value={store.i18n.t}>
      <HostWorktrees store={store} host={host} />
    </TContext.Provider>
  );
  return { store, asked, view };
}

const rows = () => [...document.querySelectorAll("[data-slot='worktree-row']")] as HTMLElement[];
const row = (name: string) => rows().find((r) => r.getAttribute("data-branch") === `fd/${name}`);
const box = (name: string) =>
  within(row(name) as HTMLElement).getByRole("checkbox") as HTMLInputElement;
const ready = () => settle(() => rows().length > 0);
const click = (el: Element) =>
  act(async () => {
    fireEvent.click(el);
  });

describe("worktrees-ui: sizes", () => {
  test("KB, MB and GB with the language's separators", () => {
    expect(formatBytes(512, "en")).toBe("512 B");
    expect(formatBytes(300 * MB, "en")).toBe("300 MB");
    expect(formatBytes(1.5 * 1024 * MB, "pt-BR")).toBe("1,5 GB");
  });
});

describe("worktrees-ui: the Worktrees panel (issue #152)", () => {
  test("every worktree is a row with its size ('unknown' when it could not be told), idle time and card", async () => {
    const w = setup();
    render(w.view());
    await ready();
    expect(rows()).toHaveLength(5);
    expect((row("merged") as HTMLElement).textContent).toContain("250 MB");
    expect((row("merged") as HTMLElement).textContent).toContain("Fix login");
    expect((row("merged") as HTMLElement).textContent).toContain("30 days idle");
    expect((row("dirty") as HTMLElement).textContent).toContain("unknown");
    expect(screen.getByRole("region", { name: "Worktrees" }).textContent).toContain("5 worktrees");
  });

  test("a protected one says why it is kept and cannot be ticked", async () => {
    const w = setup();
    render(w.view());
    await ready();
    expect((row("dirty") as HTMLElement).textContent).toContain(
      "Kept, because it has uncommitted changes",
    );
    expect((row("ahead") as HTMLElement).textContent).toContain(
      "Kept, because it has 2 commits that exist nowhere else",
    );
    expect((row("live") as HTMLElement).textContent).toContain(
      "Kept, because a session is running in it",
    );
    for (const name of ["dirty", "ahead", "live"]) expect(box(name).disabled).toBe(true);
    expect(box("merged").disabled).toBe(false);
    expect((row("merged") as HTMLElement).textContent).toContain("Suggested");
  });

  test("Select suggested ticks only the suggested ones, and Select all never reaches a protected row", async () => {
    const w = setup();
    render(w.view());
    await ready();
    await click(screen.getByRole("button", { name: "Select suggested" }));
    expect(["merged", "dirty", "ahead", "live", "fresh"].map((n) => box(n).checked)).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
    await click(screen.getByRole("button", { name: "Select all that can go" }));
    expect(["merged", "dirty", "ahead", "live", "fresh"].map((n) => box(n).checked)).toEqual([
      true,
      false,
      false,
      false,
      true,
    ]);
  });

  test("the filters narrow the rows: Suggested, Protected and No card", async () => {
    const w = setup();
    render(w.view());
    await ready();
    const filter = async (name: string) => {
      await click(screen.getByRole("button", { name }));
      return rows().map((r) => r.getAttribute("data-branch"));
    };
    expect(await filter("Suggested")).toEqual(["fd/merged"]);
    expect(await filter("Protected")).toEqual(["fd/dirty", "fd/ahead", "fd/live"]);
    expect(await filter("No card")).toEqual(["fd/dirty", "fd/ahead", "fd/fresh"]);
    expect(await filter("All")).toHaveLength(5);
  });

  test("sorted by size, the biggest first, or by age", async () => {
    const w = setup();
    render(w.view());
    await ready();
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "size" } });
    expect(rows()[0]?.getAttribute("data-branch")).toBe("fd/merged");
    expect(rows().at(-1)?.getAttribute("data-branch")).toBe("fd/dirty");
  });

  test("removing asks first, naming each branch, and then sends exactly the ticked ones and says what was freed", async () => {
    const w = setup();
    render(w.view());
    await ready();
    expect(screen.getByRole("button", { name: /^Remove/ }).hasAttribute("disabled")).toBe(true);
    await click(box("merged"));
    await click(box("fresh"));
    await click(screen.getByRole("button", { name: "Remove 2 worktrees" }));
    expect(w.asked.some(([t]) => t === "worktree.remove")).toBe(false);
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("fd/merged");
    expect(dialog.textContent).toContain("fd/fresh");
    expect(dialog.textContent).toContain("260 MB");
    await click(within(dialog).getByRole("button", { name: "Remove worktrees" }));
    await settle(() => w.asked.some(([t]) => t === "worktree.remove"));
    expect(w.asked.find(([t]) => t === "worktree.remove")?.[1]).toEqual({
      items: [
        { projectId: "p1", path: "/work/api/.flightdeck/worktrees/merged" },
        { projectId: "p1", path: "/work/api/.flightdeck/worktrees/fresh" },
      ],
      confirm: true,
    });
    await settle(() =>
      (screen.getByRole("region", { name: "Worktrees" }).textContent ?? "").includes(
        "Freed 500 MB",
      ),
    );
    // The list is read again after a removal.
    expect(w.asked.filter(([t]) => t === "worktree.list").length).toBeGreaterThanOrEqual(2);
  });

  // #3999: at 390 px the reason hung from the Remove button, out of the flow, and covered the next
  // group. It is a line of the panel now, tied to the button for a screen reader.
  test.each([
    ["en", "Tick the worktrees to remove."],
    ["pt-BR", "Marque as worktrees a remover."],
  ] as const)(
    "the reason Remove is off is a line of the panel, tied to the button (%s)",
    async (language, reason) => {
      const w = setup({ language });
      render(w.view());
      await ready();
      const remove = () => document.querySelector("button.self-start") as HTMLButtonElement;
      const line = screen.queryByText(reason);
      const tied = line !== null && remove().getAttribute("aria-describedby") === line.id;
      const hung = line?.closest(".action-reason") !== null;
      await click(box("merged"));
      expect([tied, hung, screen.queryByText(reason) === null]).toEqual([true, false, true]);
    },
  );

  test("a ticked row can be unticked, and Scan again reads the list once more", async () => {
    const w = setup();
    render(w.view());
    await ready();
    await click(box("merged"));
    expect(box("merged").checked).toBe(true);
    await click(box("merged"));
    expect(box("merged").checked).toBe(false);
    const before = w.asked.filter(([t]) => t === "worktree.list").length;
    await click(screen.getByRole("button", { name: "Scan again" }));
    await settle(() => w.asked.filter(([t]) => t === "worktree.list").length === before + 1);
  });

  test("cancelling the confirmation removes nothing", async () => {
    const w = setup();
    render(w.view());
    await ready();
    await click(box("merged"));
    await click(screen.getByRole("button", { name: "Remove 1 worktree" }));
    await click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
    expect(w.asked.some(([t]) => t === "worktree.remove")).toBe(false);
  });

  test("what the host kept is listed with its reason", async () => {
    const w = setup();
    w.store.hostCommand = (async (_h: string, type: string) => {
      if (type === "worktree.list") return LIST;
      return {
        removed: [],
        kept: [{ path: "/work/api/.flightdeck/worktrees/merged", reason: "dirty" }],
      };
    }) as never;
    render(w.view());
    await ready();
    await click(box("merged"));
    await click(screen.getByRole("button", { name: "Remove 1 worktree" }));
    await click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove worktrees" }),
    );
    await settle(() =>
      (screen.getByRole("region", { name: "Worktrees" }).textContent ?? "").includes(
        "Kept: fd/merged",
      ),
    );
    expect(screen.getByRole("region", { name: "Worktrees" }).textContent).toContain(
      "it has uncommitted changes",
    );
  });

  test("a disk under 10% free is warned about in words", async () => {
    const w = setup({
      list: { ...LIST, disks: [{ projectId: "p1", totalBytes: 1000 * MB, freeBytes: 50 * MB }] },
    });
    render(w.view());
    await ready();
    expect(screen.getByRole("region", { name: "Worktrees" }).textContent).toContain(
      "Free disk space is under 10%",
    );
  });

  test("a host without the feature shows nothing and an offline one is not asked", async () => {
    const w = setup();
    const none = { ...(host as object), hostInfo: { daemonVersion: "x", features: [] } } as never;
    const { container } = render(
      <TContext.Provider value={w.store.i18n.t}>
        <HostWorktrees store={w.store} host={none} />
      </TContext.Provider>,
    );
    expect(container.textContent).toBe("");
    cleanup();
    const off = { ...(host as object), status: "offline" } as never;
    render(
      <TContext.Provider value={w.store.i18n.t}>
        <HostWorktrees store={w.store} host={off} />
      </TContext.Provider>,
    );
    await act(async () => {
      // timing: the expected outcome is that nothing is asked, so there is no condition to wait on
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(w.asked).toEqual([]);
  });

  test("it reads in Portuguese", async () => {
    const w = setup({ language: "pt-BR" });
    render(w.view());
    await settle(() => rows().length > 0);
    expect(screen.getByRole("region", { name: "Worktrees" })).toBeTruthy();
    expect((row("dirty") as HTMLElement).textContent).toContain(
      "Mantida porque tem alterações não commitadas",
    );
    expect((row("merged") as HTMLElement).textContent).toContain("30 dias parada");
  });
});

describe("worktrees-seguranca-ui: what is removed is what is on the screen (F7)", () => {
  test("Select all under a filter ticks only the rows shown, and only they are sent", async () => {
    const w = setup();
    render(w.view());
    await ready();
    await click(screen.getByRole("button", { name: "Suggested" }));
    await click(screen.getByRole("button", { name: "Select all that can go" }));
    await click(screen.getByRole("button", { name: "All" }));
    expect(box("merged").checked).toBe(true);
    expect(box("fresh").checked).toBe(false);
    await click(screen.getByRole("button", { name: "Remove 1 worktree" }));
    expect(screen.getByRole("alertdialog").textContent).not.toContain("fd/fresh");
    await click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove worktrees" }),
    );
    await settle(() => w.asked.some(([t]) => t === "worktree.remove"));
    const sent = w.asked.find(([t]) => t === "worktree.remove")?.[1] as
      | { items: unknown[] }
      | undefined;
    expect(sent?.items).toEqual([
      { projectId: "p1", path: "/work/api/.flightdeck/worktrees/merged" },
    ]);
  });

  test("a row ticked and then hidden by a filter is not removed", async () => {
    const w = setup();
    render(w.view());
    await ready();
    await click(box("fresh"));
    await click(screen.getByRole("button", { name: "Suggested" }));
    expect(
      (screen.getByRole("button", { name: /^Remove/ }) as HTMLButtonElement).hasAttribute(
        "disabled",
      ) || screen.getByRole("button", { name: /^Remove/ }).getAttribute("aria-disabled") === "true",
    ).toBe(true);
  });

  test("the confirmation names the branch, the card and its column", async () => {
    const w = setup();
    render(w.view());
    await ready();
    await click(box("merged"));
    await click(screen.getByRole("button", { name: "Remove 1 worktree" }));
    const text = screen.getByRole("alertdialog").textContent ?? "";
    expect(text).toContain("fd/merged");
    expect(text).toContain("Fix login");
    expect(text).toContain("Done");
  });

  test("a second click while the removal runs sends nothing more", async () => {
    const w = setup();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const inner = w.store.hostCommand;
    w.store.hostCommand = (async (h: string, type: string, payload: unknown) => {
      if (type === "worktree.remove") await gate;
      return (inner as (...a: unknown[]) => unknown)(h, type, payload);
    }) as never;
    render(w.view());
    await ready();
    await click(box("merged"));
    await click(screen.getByRole("button", { name: "Remove 1 worktree" }));
    await click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove worktrees" }),
    );
    const button = screen.getByRole("button", { name: /^Remove/ });
    expect(button.hasAttribute("disabled") || button.getAttribute("aria-disabled") === "true").toBe(
      true,
    );
    await act(async () => release());
    await settle(() => w.asked.filter(([t]) => t === "worktree.remove").length === 1);
  });

  test("a branch that was kept and a host that did not answer are both said", async () => {
    const w = setup();
    w.store.hostCommand = (async (_h: string, type: string) => {
      if (type === "worktree.list") return LIST;
      return {
        removed: [
          {
            path: "/work/api/.flightdeck/worktrees/merged",
            freedBytes: 250 * MB,
            branchKept: true,
          },
        ],
        kept: [],
      };
    }) as never;
    render(w.view());
    await ready();
    await click(box("merged"));
    await click(screen.getByRole("button", { name: "Remove 1 worktree" }));
    await click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove worktrees" }),
    );
    const region = () => screen.getByRole("region", { name: "Worktrees" }).textContent ?? "";
    await settle(() => region().includes("branch kept"));
    expect(region()).toContain("fd/merged");
    w.store.hostCommand = (async (_h: string, type: string) =>
      type === "worktree.list" ? LIST : null) as never;
    await click(box("fresh"));
    await click(screen.getByRole("button", { name: "Remove 1 worktree" }));
    await click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove worktrees" }),
    );
    await settle(() => region().includes("did not answer"));
  });

  test("the new reasons are said in words, in both languages", async () => {
    const list: WorktreesResult = {
      worktrees: [
        item("odd", { blockers: ["unknown_state"], suggested: false }),
        item("feat", { branch: "feature/x", blockers: ["other_branch"], suggested: false }),
        item("notes", { blockers: ["ignored_files"], suggested: false }),
        item("hid", { blockers: ["hidden_changes"], suggested: false }),
      ],
      disks: [],
    };
    for (const [language, words] of [
      [
        "en",
        [
          "git could not tell its state",
          "Flightdeck's branches",
          "ignored files",
          "assume-unchanged",
        ],
      ],
      [
        "pt-BR",
        [
          "o git não soube dizer o estado",
          "não é um branch do Flightdeck",
          "arquivos ignorados",
          "assume-unchanged",
        ],
      ],
    ] as const) {
      const w = setup({ list, language });
      const { unmount } = render(w.view());
      await ready();
      const text = rows()
        .map((r) => r.textContent)
        .join(" ");
      for (const word of words) expect(text).toContain(word);
      unmount();
    }
  });

  test("a host with no worktrees says so", async () => {
    const w = setup({ list: { worktrees: [], disks: [] } });
    render(w.view());
    await settle(() => (document.body.textContent ?? "").includes("No worktrees under"));
    expect(rows()).toEqual([]);
  });

  test("a removal that frees no measurable size still says how many went, and a failure says why", async () => {
    const w = setup();
    const merged = "/work/api/.flightdeck/worktrees/merged";
    w.store.hostCommand = (async (_h: string, type: string) => {
      if (type === "worktree.list") return LIST;
      return {
        removed: [{ path: merged, freedBytes: null }],
        kept: [
          {
            path: "/work/api/.flightdeck/worktrees/fresh",
            reason: "failed",
            detail: "git said no",
          },
        ],
      };
    }) as never;
    render(w.view());
    await ready();
    await click(box("merged"));
    await click(screen.getByRole("button", { name: "Remove 1 worktree" }));
    await click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove worktrees" }),
    );
    const region = () => screen.getByRole("region", { name: "Worktrees" }).textContent ?? "";
    await settle(
      () => region().includes("Removed 1 worktree") && !region().includes("Removed 1 worktrees"),
    );
    expect(region()).toContain("git said no");
  });
});

// #4455: the removal's confirmation lists each worktree on its own line, as the Trust dialog lists commands.
describe("worktrees-ui: the removal's confirmation is a list (#4455)", () => {
  const LINES = {
    en: {
      remove: "Remove 3 worktrees",
      lines: ['fd/a (card "Fix; retry", Done)', "fd/b", 'fd/c (card "Docs", Done)'],
    },
    "pt-BR": {
      remove: "Remover 3 worktrees",
      lines: ['fd/a (cartão "Fix; retry", Concluído)', "fd/b", 'fd/c (cartão "Docs", Concluído)'],
    },
  } as const;
  const SEVERAL: WorktreesResult = {
    worktrees: [
      item("a", { cardId: "c1", cardTitle: "Fix; retry", column: "done" }),
      item("b"),
      item("c", { cardId: "c2", cardTitle: "Docs", column: "done" }),
    ],
    disks: [],
  };

  for (const language of ["en", "pt-BR"] as const) {
    test(`${language}: one line per worktree, in order, a title with a semicolon on one line, and the sentence names none`, async () => {
      const w = setup({ list: SEVERAL, language });
      render(w.view());
      await ready();
      for (const name of ["a", "b", "c"]) await click(box(name));
      await click(screen.queryByRole("button", { name: LINES[language].remove }) as HTMLElement);
      const dialog = screen.queryByRole("alertdialog");
      expect(dialog).not.toBeNull();
      const list = within(dialog as HTMLElement).queryByRole("list");
      expect(list).not.toBeNull();
      expect([...(list?.querySelectorAll("li") ?? [])].map((li) => li.textContent)).toEqual([
        ...LINES[language].lines,
      ]);
      const sentence = (dialog as HTMLElement).querySelector("[id*=description]")?.textContent;
      expect((sentence ?? "").includes("fd/a")).toBe(false);
      expect((sentence ?? "").includes("fd/b")).toBe(false);
    });
  }

  test("a long list scrolls inside the dialog and takes the focus, so the keys can scroll it", async () => {
    const many: WorktreesResult = {
      worktrees: Array.from({ length: 30 }, (_, n) => item(`w${n}`)),
      disks: [],
    };
    const w = setup({ list: many });
    render(w.view());
    await ready();
    await click(screen.queryByRole("button", { name: "Select all that can go" }) as HTMLElement);
    await click(screen.queryByRole("button", { name: "Remove 30 worktrees" }) as HTMLElement);
    const dialog = screen.queryByRole("alertdialog") as HTMLElement;
    const list = within(dialog).queryByRole("list");
    expect(list).not.toBeNull();
    expect(list?.className.includes("worktree-confirm-list")).toBe(true);
    // The class caps the height and scrolls (the stylesheet is where that is decided).
    const css = readFileSync(join(import.meta.dir, "../../src/styles/hosts.css"), "utf8");
    const rule = /@utility worktree-confirm-list \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect(/max-height:\s*\S+/.test(rule) && /overflow-y:\s*auto/.test(rule)).toBe(true);
    expect(list?.getAttribute("tabindex")).toBe("0");
    // The buttons stay in the dialog, below the list.
    expect(within(dialog).queryByRole("button", { name: "Remove worktrees" })).not.toBeNull();
  });
});

// #4454: the panel said nothing while it read, after a refused read, or while a scan ran.
describe("worktrees-ui: the panel says what its read is doing (#4454)", () => {
  type Answer = WorktreesResult | null;
  /** Answers worktree.list from `answers` in turn: a promise stays open until the test settles it. */
  function answering(w: ReturnType<typeof setup>, answers: Array<Answer | Promise<Answer>>) {
    let reads = 0;
    const real = w.store.hostCommand;
    w.store.hostCommand = (async (hostId: string, type: string, payload: unknown) => {
      if (type !== "worktree.list")
        return (real as (...args: unknown[]) => unknown)(hostId, type, payload);
      w.asked.push([type, payload]);
      const answer = answers[Math.min(reads, answers.length - 1)];
      reads += 1;
      return answer;
    }) as never;
  }
  const open = () => {
    let settleRead: (value: Answer) => void = () => {};
    const pending = new Promise<Answer>((resolve) => {
      settleRead = resolve;
    });
    return { pending, settleRead };
  };
  const reads = (w: ReturnType<typeof setup>) => w.asked.filter(([t]) => t === "worktree.list");

  test("before the first answer the panel says it is reading", async () => {
    const w = setup();
    const first = open();
    answering(w, [first.pending]);
    render(w.view());
    expect(screen.queryByRole("status", { name: "Reading the worktrees…" })).not.toBeNull();
    await act(async () => first.settleRead(LIST));
    expect(await settleMaybe(() => rows().length > 0, 1500)).toBe(true);
    expect(screen.queryByRole("status", { name: "Reading the worktrees…" })).toBeNull();
  });

  test("a refused first read is an error with Try again, and Try again reads again", async () => {
    const w = setup();
    answering(w, [null, LIST]);
    render(w.view());
    expect(await settleMaybe(() => screen.queryByRole("alert") !== null, 1500)).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain(
      "The worktrees of this host could not be read.",
    );
    expect(screen.queryByRole("status", { name: "Reading the worktrees…" })).toBeNull();
    await click(screen.getByRole("button", { name: "Try again" }));
    expect(await settleMaybe(() => rows().length > 0, 1500)).toBe(true);
    expect(reads(w)).toHaveLength(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("Try again shows the reading state while it waits, and an older slow answer never undoes a newer one", async () => {
    const w = setup();
    const retry = open();
    answering(w, [null, retry.pending]);
    render(w.view());
    expect(await settleMaybe(() => screen.queryByRole("alert") !== null, 1500)).toBe(true);
    await click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status", { name: "Reading the worktrees…" })).not.toBeNull();
    await act(async () => retry.settleRead(LIST));
    expect(await settleMaybe(() => rows().length > 0, 1500)).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("Scan again is busy until the answer, and a second press starts no second scan", async () => {
    const w = setup();
    const second = open();
    answering(w, [LIST, second.pending]);
    render(w.view());
    expect(await settleMaybe(() => rows().length > 0, 1500)).toBe(true);
    const scan = () => screen.getByRole("button", { name: "Scan again" }) as HTMLButtonElement;
    await click(scan());
    expect([scan().disabled, scan().getAttribute("aria-busy")]).toEqual([true, "true"]);
    await click(scan());
    expect(reads(w)).toHaveLength(2);
    await act(async () => second.settleRead(LIST));
    expect(await settleMaybe(() => !scan().disabled, 1500)).toBe(true);
    expect(scan().getAttribute("aria-busy")).toBeNull();
  });

  test("a refused scan keeps the list and says the scan failed", async () => {
    const w = setup();
    answering(w, [LIST, null, LIST]);
    render(w.view());
    expect(await settleMaybe(() => rows().length > 0, 1500)).toBe(true);
    await click(screen.getByRole("button", { name: "Scan again" }));
    expect(await settleMaybe(() => screen.queryByRole("alert") !== null, 1500)).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("The scan failed");
    expect(rows()).toHaveLength(5);
    await click(screen.getByRole("button", { name: "Scan again" }));
    expect(await settleMaybe(() => screen.queryByRole("alert") === null, 1500)).toBe(true);
    expect(rows()).toHaveLength(5);
  });

  test("a new scan clears the lines about the last removal", async () => {
    const w = setup();
    render(w.view());
    expect(await settleMaybe(() => rows().length > 0, 1500)).toBe(true);
    await click(box("merged"));
    await click(screen.getByRole("button", { name: "Remove 1 worktree" }));
    await click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove worktrees" }),
    );
    expect(await settleMaybe(() => screen.queryByText("Freed 250 MB") !== null, 1500)).toBe(true);
    await click(screen.getByRole("button", { name: "Scan again" }));
    expect(await settleMaybe(() => reads(w).length >= 3, 1500)).toBe(true);
    expect(await settleMaybe(() => screen.queryByText("Freed 250 MB") === null, 1500)).toBe(true);
  });

  test("the new texts exist in pt-BR", async () => {
    const w = setup({ language: "pt-BR" });
    const first = open();
    answering(w, [first.pending, LIST]);
    render(w.view());
    expect(screen.queryByRole("status", { name: "Lendo as worktrees…" })).not.toBeNull();
    await act(async () => first.settleRead(null));
    expect(await settleMaybe(() => screen.queryByRole("alert") !== null, 1500)).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain(
      "Não foi possível ler as worktrees deste host.",
    );
    await click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await settleMaybe(() => rows().length > 0, 1500)).toBe(true);
  });
});
