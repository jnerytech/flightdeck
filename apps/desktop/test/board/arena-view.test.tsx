import { afterEach, describe, expect, test } from "bun:test";
import type { Arena, ArenaVariant, CardDiff } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ArenaView } = await import("../../src/features/board/arena-view.tsx");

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
    expect(region.textContent).toContain("verify: completed");
    expect(region.textContent).toContain("lint: failed");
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
});
