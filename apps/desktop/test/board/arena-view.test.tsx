import { afterEach, describe, expect, test } from "bun:test";
import type { Arena, ArenaVariant, CardDiff } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ArenaView } = await import("../../src/features/board/arena-view.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

afterEach(cleanup);

const variant = (over: Partial<ArenaVariant>): ArenaVariant => ({
  id: "v1",
  label: "a",
  model: null,
  effort: null,
  persona: null,
  branch: "fd/x-a",
  worktreePath: "/tmp/x-a",
  queued: false,
  sessionStatus: null,
  column: "review",
  startedAt: null,
  endedAt: null,
  durationMs: 90_000,
  costUsd: null,
  files: [],
  checks: [],
  notice: null,
  ...over,
});

const diff: CardDiff = {
  base: "main",
  files: [
    {
      path: "src/a.ts",
      oldPath: null,
      status: "modified",
      additions: 3,
      deletions: 1,
      uncommitted: true,
      binary: false,
      hunks: [{ header: "@@ -1 +1 @@", lines: [{ op: "+", text: "x" }] }],
    },
    {
      path: "src/b.ts",
      oldPath: null,
      status: "added",
      additions: 1,
      deletions: 0,
      uncommitted: false,
      binary: false,
      hunks: [],
    },
  ],
};

describe("ArenaView", () => {
  // Issue #5022: a check's status is worded in the app language, as the run timeline words it.
  test.each([
    ["en", "Variant a", ["verify: completed", "lint: failed", "odd: paused-by-host"]],
    ["pt-BR", "Variante a", ["verify: concluída", "lint: falhou", "odd: paused-by-host"]],
  ] as const)("a variant's check statuses read in %s (#5022)", (language, name, lines) => {
    const arena: Arena = {
      cardId: "c1",
      variants: [
        variant({
          checks: [
            { stepId: "verify", status: "completed" },
            { stepId: "lint", status: "failed" },
            { stepId: "odd", status: "paused-by-host" },
          ],
        }),
      ],
    };
    render(
      <TContext.Provider value={translator(language)}>
        <ArenaView arena={arena} loadDiff={async () => null} onChoose={() => {}} />
      </TContext.Provider>,
    );
    const region = screen.queryByRole("region", { name }) as HTMLElement;
    expect(region).not.toBeNull();
    for (const line of lines) expect(region.textContent).toContain(line);
  });

  test("a variant with changes and checks lists their totals and states", () => {
    const arena: Arena = {
      cardId: "c1",
      variants: [
        variant({
          files: [
            { path: "a.ts", additions: 3, deletions: 1 },
            { path: "b.ts", additions: 2, deletions: 0 },
          ],
          checks: [
            { stepId: "verify", status: "completed" },
            { stepId: "lint", status: "failed" },
          ],
          notice: "worktree gone",
        }),
      ],
    };
    render(<ArenaView arena={arena} loadDiff={async () => null} onChoose={() => {}} />);
    const region = screen.queryByRole("region", { name: "Variante a" }) as HTMLElement;
    expect(region.textContent).toContain("2 · +5 −1");
    expect(region.textContent).toContain("verify: concluída");
    expect(region.textContent).toContain("lint: falhou");
    expect(region.textContent).toContain("worktree gone");
    expect(region.textContent).toContain("2 min");
  });

  test("Ver mudanças loads the diff and lists its files, marking the uncommitted ones", async () => {
    const loaded: string[] = [];
    const arena: Arena = { cardId: "c1", variants: [variant({})] };
    render(
      <ArenaView
        arena={arena}
        loadDiff={async (id) => {
          loaded.push(id);
          return diff;
        }}
        onChoose={() => {}}
      />,
    );
    const region = screen.queryByRole("region", { name: "Variante a" }) as HTMLElement;
    await act(async () => {
      fireEvent.click(within(region).getByRole("button", { name: "Ver mudanças" }));
    });
    expect(loaded).toEqual(["v1"]);
    const list = within(region).getByRole("list", { name: "Arquivos alterados" });
    expect(list.textContent).toContain("src/a.ts");
    expect(list.textContent).toContain("src/b.ts");
    expect(list.textContent).toContain("+3 −1");
    expect(within(list).queryAllByText("não commitado")).toHaveLength(1);
    // The comparison is read-only: picking a line number does nothing.
    const line = region.querySelector("button[aria-pressed]") as HTMLElement;
    await act(async () => {
      fireEvent.click(line);
    });
    expect(line.getAttribute("aria-pressed")).toBe("false");
  });

  test("Escolher hands the variant over", async () => {
    const chosen: string[] = [];
    const arena: Arena = { cardId: "c1", variants: [variant({})] };
    render(
      <ArenaView arena={arena} loadDiff={async () => null} onChoose={(v) => chosen.push(v.id)} />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Escolher a variante a" }));
    });
    expect(chosen).toEqual(["v1"]);
  });

  test("a variant that failed to start has no worktree and cannot be chosen, one with a notice and a worktree can (#4560)", () => {
    const arena: Arena = {
      cardId: "c1",
      variants: [
        variant({ id: "v1", label: "a", worktreePath: null, notice: "could not start" }),
        variant({ id: "v2", label: "b", notice: "worktree gone" }),
      ],
    };
    render(<ArenaView arena={arena} loadDiff={async () => null} onChoose={() => {}} />);
    const off = (name: string) =>
      (screen.getByRole("button", { name }) as HTMLButtonElement).disabled;
    expect([off("Escolher a variante a"), off("Escolher a variante b")]).toEqual([true, false]);
  });

  test("Ver mudanças says it is loading, then shows the files (#4562)", async () => {
    let answer: (value: CardDiff | null) => void = () => {};
    const arena: Arena = { cardId: "c1", variants: [variant({})] };
    render(
      <ArenaView
        arena={arena}
        loadDiff={() => new Promise<CardDiff | null>((resolve) => (answer = resolve))}
        onChoose={() => {}}
      />,
    );
    const region = screen.queryByRole("region", { name: "Variante a" }) as HTMLElement;
    await act(async () => {
      fireEvent.click(within(region).getByRole("button", { name: "Ver mudanças" }));
    });
    const loading = within(region).queryByText("Carregando as mudanças…") !== null;
    await act(async () => answer(diff));
    expect([
      loading,
      within(region).queryByText("Carregando as mudanças…") !== null,
      within(region).queryByRole("list", { name: "Arquivos alterados" }) !== null,
    ]).toEqual([true, false, true]);
  });

  test("an answer to an earlier Ver mudanças does not end the loading of the latest one (#4562)", async () => {
    const answers: Array<(value: CardDiff | null) => void> = [];
    const arena: Arena = { cardId: "c1", variants: [variant({})] };
    render(
      <ArenaView
        arena={arena}
        loadDiff={() => new Promise<CardDiff | null>((resolve) => answers.push(resolve))}
        onChoose={() => {}}
      />,
    );
    const region = screen.queryByRole("region", { name: "Variante a" }) as HTMLElement;
    const press = async (name: string) =>
      act(async () => {
        fireEvent.click(within(region).getByRole("button", { name }));
      });
    await press("Ver mudanças");
    await press("Ocultar mudanças");
    await press("Ver mudanças");
    await act(async () => answers[0]?.(diff));
    const stillLoading = within(region).queryByText("Carregando as mudanças…") !== null;
    await act(async () => answers[1]?.(diff));
    expect([
      stillLoading,
      within(region).queryByText("Carregando as mudanças…") !== null,
      within(region).queryByRole("list", { name: "Arquivos alterados" }) !== null,
    ]).toEqual([true, false, true]);
  });

  test("a refused diff says so in an alert, and Ver mudanças asks again (#4562)", async () => {
    const answers: Array<CardDiff | null> = [null, diff];
    const arena: Arena = { cardId: "c1", variants: [variant({})] };
    render(
      <ArenaView
        arena={arena}
        loadDiff={async () => answers.shift() ?? null}
        onChoose={() => {}}
      />,
    );
    const region = screen.queryByRole("region", { name: "Variante a" }) as HTMLElement;
    const toggle = async (name: string) =>
      act(async () => {
        fireEvent.click(within(region).getByRole("button", { name }));
      });
    await toggle("Ver mudanças");
    const refused = within(region).queryByRole("alert")?.textContent;
    await toggle("Ocultar mudanças");
    await toggle("Ver mudanças");
    expect([
      refused,
      within(region).queryByRole("alert") === null,
      within(region).queryByRole("list", { name: "Arquivos alterados" }) !== null,
    ]).toEqual(["Não foi possível carregar as mudanças.", true, true]);
  });

  // happy-dom has no layout: the wrapping rule is read from the classes (as the clients page's test does).
  test("a long path, notice, check name and label wrap inside the variant's column (#4563)", async () => {
    const long = `src/${"deeply-nested-".repeat(12)}file.ts`;
    const arena: Arena = {
      cardId: "c1",
      variants: [
        variant({
          label: long,
          notice: `${"error-".repeat(30)}`,
          checks: [{ stepId: "check-".repeat(20), status: "failed" }],
        }),
      ],
    };
    const longDiff: CardDiff = {
      base: "main",
      files: [
        {
          path: long,
          oldPath: null,
          status: "added",
          additions: 1,
          deletions: 0,
          uncommitted: false,
          binary: false,
          hunks: [],
        },
      ],
    };
    render(<ArenaView arena={arena} loadDiff={async () => longDiff} onChoose={() => {}} />);
    const region = screen.queryByRole("region", { name: `Variante ${long}` }) as HTMLElement;
    await act(async () => {
      fireEvent.click(within(region).getByRole("button", { name: "Ver mudanças" }));
    });
    const wraps = (el: Element | null | undefined) =>
      el?.className.includes("wrap-anywhere") ?? false;
    const files = within(region).getByRole("list", { name: "Arquivos alterados" });
    const found = {
      column: region.className.includes("min-w-0"),
      label: wraps(region.querySelector("h3")),
      notice: wraps(within(region).getByText(/^error-/)),
      check: wraps(within(region).getByText(/^check-/)),
      path: wraps(within(files).getByText(long)),
    };
    expect(found).toEqual({ column: true, label: true, notice: true, check: true, path: true });
  });

  // The model is typed in the start form and the persona is named by a person: neither has spaces to break at (#5170).
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: a long model and persona name wrap inside the variant's column (#5170)`, () => {
      const model = `claude-${"x".repeat(60)}`;
      const persona = `persona-${"y".repeat(60)}`;
      const arena: Arena = {
        cardId: "c1",
        variants: [variant({ model, persona, effort: "high" })],
      };
      render(
        <TContext.Provider value={translator(lang)}>
          <ArenaView
            arena={arena}
            loadDiff={async () => null}
            onChoose={() => {}}
            personaName={(id) => id}
          />
        </TContext.Provider>,
      );
      const line = screen.queryByText((text) => text.includes(model));
      expect(line?.className.includes("wrap-anywhere"), "the model line wraps anywhere").toBe(true);
    });
  }
});
