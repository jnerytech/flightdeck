import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, settleMaybe, stays } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { CheckpointsButton } = await import("../../src/features/checkpoints/ui.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { formatDateTime } = await import("../../src/i18n/format.ts");

setDefaultTimeout(20_000);
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

/** One turn that changed a file: a `before` and an `after` snapshot with different trees. */
const SNAPSHOTS = {
  snapshots: [
    { kind: "before", n: 1, tree: "a", prompt: "fix the README", turnUuid: "u1" },
    { kind: "after", n: 2, tree: "b", prompt: null, turnUuid: null },
  ].map((row) => ({
    ...row,
    claudeSessionId: "c1",
    ref: `refs/${row.n}`,
    createdAt: "2026-11-21T10:00:00.000Z",
    repo: "/repo",
  })),
};
const PREVIEW = {
  via: "snapshot",
  files: [{ path: "README.md", change: "modified" }],
  insertions: 1,
  deletions: 1,
};

/** The turns above plus the safety snapshot a rewind leaves: the host has a rewind to undo. */
const SAFETY = {
  snapshots: [
    ...SNAPSHOTS.snapshots,
    {
      kind: "safety",
      n: 3,
      tree: "c",
      prompt: null,
      turnUuid: null,
      claudeSessionId: "c1",
      ref: "refs/3",
      createdAt: "2026-11-21T11:00:00.000Z",
      repo: "/repo",
    },
  ],
};
const EMPTY = { via: "snapshot", files: [], insertions: 0, deletions: 0 };

type Answer = () => Promise<unknown>;

/** A promise the test settles by hand: a call the host has not answered yet. */
function pending() {
  let settle: (value: unknown) => void = () => {};
  const promise = new Promise<unknown>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}

/** A refusal that carries the host's reason, which the app writes in its own language. */
const refused = (why: { reason: string; params?: Record<string, string | number> }) => ({
  refusal: { code: "refused", message: "the host said no", ...why },
});
const refusalOf = (data: unknown) =>
  typeof data === "object" && data !== null && "refusal" in data
    ? (data as ReturnType<typeof refused>).refusal
    : null;

/**
 * The timeline's button on a store whose host answers each command as the test says: a result, a
 * `refused(...)` or `null` for a plain refusal. Every command sent is recorded, in order, and so is
 * each one that went through `hostCommand`, which puts a refusal in the app banner.
 */
async function timeline(language: "en" | "pt-BR", answers: Record<string, Answer>, busy = false) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  cleanups.push(() => store.dispose());
  store.i18n.start();
  const sent: string[] = [];
  const banner: string[] = [];
  const answer = (type: string) => {
    sent.push(type);
    return (answers[type] ?? (async () => null))();
  };
  store.hostCommand = (async (_host: string, type: string) => {
    banner.push(type);
    const data = await answer(type);
    return refusalOf(data) ? null : data;
  }) as never;
  store.hostRequest = (async (_host: string, type: string) => {
    const data = await answer(type);
    const refusal = refusalOf(data);
    if (refusal) return { ok: false, ...refusal };
    return data === null
      ? { ok: false, code: "refused", message: "the host said no" }
      : { ok: true, data };
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <CheckpointsButton store={store} hostId="h1" claudeSessionId="c1" cwd="/repo" busy={busy} />
    </TContext.Provider>,
  );
  const names = {
    en: {
      open: "Timeline",
      fork: "Fork from here (turn 1)",
      rewind: "Rewind files to here (turn 1)",
    },
    "pt-BR": {
      open: "Linha do tempo",
      fork: "Bifurcar daqui (turno 1)",
      rewind: "Voltar arquivos até aqui (turno 1)",
    },
  }[language];
  const open = screen.queryByRole("button", { name: names.open });
  expect(open).not.toBeNull();
  await act(async () => {
    fireEvent.click(open as HTMLElement);
  });
  return { sent, banner, names, store };
}

const click = async (name: string | RegExp) => {
  const element = screen.queryByRole("button", { name });
  expect(element).not.toBeNull();
  await act(async () => {
    fireEvent.click(element as HTMLElement);
  });
};

const tick = async (name: string, role = "checkbox") => {
  const box = screen.queryByRole(role, { name });
  expect(box).not.toBeNull();
  await act(async () => {
    fireEvent.click(box as HTMLElement);
  });
};

/** What the person reads in alerts. */
const alerts = () => screen.queryAllByRole("alert").map((el) => el.textContent ?? "");
const isDisabled = (name: string) =>
  screen.queryByRole("button", { name })?.hasAttribute("disabled") === true;
const isBusy = (name: string) =>
  screen.queryByRole("button", { name })?.getAttribute("aria-busy") === "true";

describe("linha-do-tempo-falhas", () => {
  test("a refused load of the turns says so and offers Try again, then shows the turns", async () => {
    let tries = 0;
    await timeline("en", {
      "snapshots.list": async () => (++tries === 1 ? null : SNAPSHOTS),
    });
    expect(alerts().some((text) => text.includes("Could not load the turns"))).toBe(true);
    expect(screen.queryByText("Loading the turns…")).toBeNull();
    await click("Try again");
    expect(screen.queryByText("fix the README")).not.toBeNull();
    expect(alerts()).toEqual([]);
  });

  test("a refused load of the turns reads the same in Portuguese", async () => {
    await timeline("pt-BR", { "snapshots.list": async () => null });
    expect(alerts().some((text) => text.includes("Não deu para carregar os turnos"))).toBe(true);
    expect(screen.queryByRole("button", { name: "Tentar de novo" })).not.toBeNull();
    expect(screen.queryByText("Carregando os turnos…")).toBeNull();
  });

  test("Show files is busy until the host answers, so a second click sends nothing", async () => {
    const files = pending();
    const { sent } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "snapshots.files": () => files.promise,
    });
    await click("Show files of turn 1");
    expect(isBusy("Show files of turn 1")).toBe(true);
    await click("Show files of turn 1");
    expect(sent.filter((type) => type === "snapshots.files")).toHaveLength(1);
    await act(async () => files.settle(PREVIEW));
    expect(screen.queryByText("README.md")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Hide files of turn 1" })).not.toBeNull();
  });

  test("a refused read of a turn's files says so in its row, and Try again reads them again", async () => {
    let tries = 0;
    const { sent } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "snapshots.files": async () => (++tries === 1 ? null : PREVIEW),
    });
    await click("Show files of turn 1");
    expect(alerts().some((text) => text.includes("Could not read the files of turn 1"))).toBe(true);
    expect(screen.queryByRole("button", { name: "Hide files of turn 1" })).toBeNull();
    await click("Try again");
    expect(sent.filter((type) => type === "snapshots.files")).toHaveLength(2);
    expect(screen.queryByText("README.md")).not.toBeNull();
    expect(alerts()).toEqual([]);
  });

  test("once Try again reads the files, the focus is on the turn's Hide files button, where the person was", async () => {
    let tries = 0;
    await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "snapshots.files": async () => (++tries === 1 ? null : PREVIEW),
    });
    await click("Show files of turn 1");
    const retry = screen.queryByRole("button", { name: "Try again" });
    expect(retry).not.toBeNull();
    (retry as HTMLElement).focus();
    await click("Try again");
    const hide = screen.queryByRole("button", { name: "Hide files of turn 1" });
    expect(hide).not.toBeNull();
    expect(document.activeElement === hide).toBe(true); // NOSONAR: a failed toBe on a DOM node prints its whole happy-dom graph
  });

  test("a person who moved the focus on while Try again was reading keeps it there", async () => {
    let tries = 0;
    const retryRead = pending();
    await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "snapshots.files": () => (++tries === 1 ? Promise.resolve(null) : retryRead.promise),
    });
    await click("Show files of turn 1");
    await click("Try again");
    const elsewhere = screen.queryByRole("button", { name: "Fork from here (turn 1)" });
    expect(elsewhere).not.toBeNull();
    (elsewhere as HTMLElement).focus();
    await act(async () => retryRead.settle(PREVIEW));
    expect(screen.queryByRole("button", { name: "Hide files of turn 1" })).not.toBeNull();
    expect(document.activeElement === elsewhere).toBe(true); // NOSONAR: a failed toBe on a DOM node prints its whole happy-dom graph
  });

  test("Try again stays in sight and busy while the new read goes on", async () => {
    const again = pending();
    let tries = 0;
    await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "snapshots.files": () => (++tries === 1 ? Promise.resolve(null) : again.promise),
    });
    await click("Show files of turn 1");
    await click("Try again");
    expect(isBusy("Try again")).toBe(true);
    await act(async () => again.settle(PREVIEW));
    expect(screen.queryByText("README.md")).not.toBeNull();
    expect(alerts()).toEqual([]);
  });

  test("a refused read of a turn's files reads the same in Portuguese", async () => {
    await timeline("pt-BR", {
      "snapshots.list": async () => SNAPSHOTS,
      "snapshots.files": async () => null,
    });
    await click("Ver arquivos do turno 1");
    expect(alerts().some((text) => text.includes("Não deu para ler os arquivos do turno 1"))).toBe(
      true,
    );
    expect(screen.queryByRole("button", { name: "Tentar de novo" })).not.toBeNull();
  });

  test("the sheet's Close sits in the title row, above the description, and the title is heading-sized", async () => {
    await timeline("en", { "snapshots.list": async () => SNAPSHOTS });
    const title = screen.queryByText("Timeline", { selector: "[data-slot='sheet-title']" });
    const close = screen.queryByRole("button", { name: "Close" });
    expect(title).not.toBeNull();
    expect(close).not.toBeNull();
    const row = (title as HTMLElement).parentElement as HTMLElement;
    expect(row.contains(close)).toBe(true);
    const description = row.parentElement?.querySelector("[data-slot='sheet-description']");
    expect(description?.parentElement === row.parentElement && !row.contains(description)).toBe(
      true,
    );
    expect((title as HTMLElement).classList.contains("text-lg")).toBe(true);
  });

  test("the sheet's Close is in the title row in Portuguese too, and it still closes the sheet", async () => {
    await timeline("pt-BR", { "snapshots.list": async () => SNAPSHOTS });
    const title = screen.queryByText("Linha do tempo", { selector: "[data-slot='sheet-title']" });
    const close = screen.queryByRole("button", { name: "Fechar" });
    expect(title).not.toBeNull();
    expect(close).not.toBeNull();
    const row = (title as HTMLElement).parentElement as HTMLElement;
    expect(row.contains(close)).toBe(true);
    expect(row.querySelector("[data-slot='sheet-description']")).toBeNull();
    await click("Fechar");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("the Fork dialog says when the file preview failed and Try again runs it again", async () => {
    let tries = 0;
    const { sent, names } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "rewind.preview": async () => (++tries === 1 ? null : PREVIEW),
    });
    await click(names.fork);
    await tick("Also rewind the files");
    expect(alerts().some((text) => text.includes("Could not work out"))).toBe(true);
    expect(screen.queryByText("Working out what changes…")).toBeNull();
    expect(isDisabled("Fork")).toBe(true);
    await click("Try again");
    expect(sent.filter((type) => type === "rewind.preview")).toHaveLength(2);
    expect(screen.queryByText("README.md")).not.toBeNull();
    expect(isDisabled("Fork")).toBe(false);
  });

  test("Fork waits for the file preview and says why", async () => {
    const preview = pending();
    const { names } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "rewind.preview": () => preview.promise,
    });
    await click(names.fork);
    expect(isDisabled("Fork")).toBe(false);
    await tick("Also rewind the files");
    expect(isDisabled("Fork")).toBe(true);
    expect(screen.queryByText(/Fork needs the list of files above first/)).not.toBeNull();
    await act(async () => preview.settle(PREVIEW));
    expect(isDisabled("Fork")).toBe(false);
    expect(screen.queryByText(/Fork needs the list of files above first/)).toBeNull();
  });

  test("Fork is busy until the host answers, so a second click sends nothing", async () => {
    const forked = pending();
    const { sent, names } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "session.fork": () => forked.promise,
    });
    await click(names.fork);
    await click("Fork");
    expect(isBusy("Fork")).toBe(true);
    await click("Fork");
    expect(sent.filter((type) => type === "session.fork")).toHaveLength(1);
    await act(async () => forked.settle(null));
    expect(isBusy("Fork")).toBe(false);
  });

  test("Restore files in the undo dialog is busy until the host answers, so a second click sends nothing", async () => {
    const undone = pending();
    const { sent, names } = await timeline("en", {
      "snapshots.list": async () => SAFETY,
      "rewind.preview": async () => PREVIEW,
      "rewind.apply": async () => PREVIEW,
      "rewind.undoPreview": async () => PREVIEW,
      "rewind.undo": () => undone.promise,
    });
    await click(names.rewind);
    await click("Rewind files");
    expect(screen.queryByText("Files rewound to turn 1.")).not.toBeNull();
    await click("Undo rewind");
    await click("Restore files");
    expect(isBusy("Restore files")).toBe(true);
    await click("Restore files");
    expect(sent.filter((type) => type === "rewind.undo")).toHaveLength(1);
    await act(async () => undone.settle(PREVIEW));
    expect(screen.queryByText("Rewind undone.")).not.toBeNull();
  });

  // #4036: the Undo comes from what the host says, so it survives the sheet closing.
  test("a rewind the host can undo is offered on a fresh sheet, with no rewind in this one, and nothing is undone by looking", async () => {
    const { sent } = await timeline("en", {
      "snapshots.list": async () => SAFETY,
      "rewind.undoPreview": async () => PREVIEW,
    });
    expect(sent).toContain("rewind.undoPreview");
    expect(screen.queryByText(/The files of this session were rewound/)).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Undo rewind" })).not.toBeNull();
    expect(sent).not.toContain("rewind.undo");
  });

  test("an empty undo preview offers no Undo", async () => {
    const { sent } = await timeline("en", {
      "snapshots.list": async () => SAFETY,
      "rewind.undoPreview": async () => EMPTY,
    });
    expect(sent).toContain("rewind.undoPreview");
    expect(screen.queryByRole("button", { name: "Undo rewind" })).toBeNull();
    expect(screen.queryByText(/The files of this session were rewound/)).toBeNull();
  });

  test("a host that refuses the undo preview offers no Undo and shows no alert", async () => {
    const { sent } = await timeline("en", { "snapshots.list": async () => SAFETY });
    expect(sent).toContain("rewind.undoPreview");
    expect(screen.queryByRole("button", { name: "Undo rewind" })).toBeNull();
    expect(alerts()).toEqual([]);
  });

  test("a session with no rewind is asked once, the host refuses, and there is no Undo", async () => {
    const { sent } = await timeline("en", { "snapshots.list": async () => SNAPSHOTS });
    expect(screen.queryByText("fix the README")).not.toBeNull();
    expect(sent.filter((type) => type === "rewind.undoPreview")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Undo rewind" })).toBeNull();
  });

  test("with the session in a turn the Undo is off and says why, and the dialog is not opened", async () => {
    const { sent } = await timeline(
      "en",
      {
        "snapshots.list": async () => SAFETY,
        "rewind.undoPreview": async () => PREVIEW,
      },
      true,
    );
    expect(isDisabled("Undo rewind")).toBe(true);
    const reason = screen
      .queryByRole("button", { name: "Undo rewind" })
      ?.getAttribute("aria-describedby");
    expect(reason).toBeTruthy();
    expect(document.getElementById(reason as string)?.textContent).toContain("in a turn");
    await click("Undo rewind");
    expect(screen.queryByRole("dialog", { name: "Undo the rewind" })).toBeNull();
    expect(sent).not.toContain("rewind.undo");
  });

  test("an answer to an older undo preview does not bring the Undo back after a newer one said there is none", async () => {
    const first = pending();
    let asked = 0;
    await timeline("en", {
      "snapshots.list": async () => SAFETY,
      "rewind.preview": async () => PREVIEW,
      "rewind.apply": async () => PREVIEW,
      "rewind.undoPreview": () => (++asked === 1 ? first.promise : Promise.resolve(EMPTY)),
    });
    await click("Rewind files to here (turn 1)");
    await click("Rewind files");
    expect(screen.queryByText("Files rewound to turn 1.")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Undo rewind" })).toBeNull();
    await act(async () => first.settle(PREVIEW));
    expect(screen.queryByRole("button", { name: "Undo rewind" })).toBeNull();
  });

  test("an undo dialog whose preview is refused says so in its own words and keeps Restore off", async () => {
    let tries = 0;
    await timeline("en", {
      "snapshots.list": async () => SAFETY,
      "rewind.undoPreview": async () => (++tries === 1 ? PREVIEW : null),
    });
    await click("Undo rewind");
    expect(alerts()).toContain(
      "Could not work out what the undo changes: The host reported an error the app does not know. Try again; if it repeats, check the daemon's log. the host said noTry again",
    );
    expect(screen.queryByText("Working out what changes…")).toBeNull();
    expect(isDisabled("Restore files")).toBe(true);
  });

  test("Undo opens a dialog that lists the files and warns that later changes are overwritten; Cancel sends nothing, Restore sends the undo and the Undo goes away", async () => {
    let undone = false;
    const { sent } = await timeline("en", {
      "snapshots.list": async () => SAFETY,
      "rewind.undoPreview": async () => (undone ? EMPTY : PREVIEW),
      "rewind.undo": async () => {
        undone = true;
        return PREVIEW;
      },
    });
    await click("Undo rewind");
    const dialog = screen.queryByRole("dialog", { name: "Undo the rewind" });
    expect(dialog).not.toBeNull();
    const inside = within(dialog as HTMLElement);
    expect(inside.queryByText("README.md")).not.toBeNull();
    expect(inside.queryByText(/Changes made since the rewind are overwritten/)).not.toBeNull();
    await click("Cancel");
    expect(screen.queryByRole("dialog", { name: "Undo the rewind" })).toBeNull();
    expect(sent).not.toContain("rewind.undo");
    await click("Undo rewind");
    await click("Restore files");
    expect(sent.filter((type) => type === "rewind.undo")).toHaveLength(1);
    expect(screen.queryByRole("dialog", { name: "Undo the rewind" })).toBeNull();
    expect(screen.queryByText("Rewind undone.")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Undo rewind" })).toBeNull();
  });

  test("an undo dialog that finds nothing to restore says so and keeps Restore off", async () => {
    let tries = 0;
    await timeline("en", {
      "snapshots.list": async () => SAFETY,
      "rewind.undoPreview": async () => (++tries === 1 ? PREVIEW : EMPTY),
    });
    await click("Undo rewind");
    expect(screen.queryByText(/Nothing to undo/)).not.toBeNull();
    expect(isDisabled("Restore files")).toBe(true);
  });

  test("a refused undo keeps its dialog open with the reason", async () => {
    await timeline("en", {
      "snapshots.list": async () => SAFETY,
      "rewind.undoPreview": async () => PREVIEW,
      "rewind.undo": async () => null,
    });
    await click("Undo rewind");
    await click("Restore files");
    expect(screen.queryByRole("dialog", { name: "Undo the rewind" })).not.toBeNull();
    expect(alerts()).toContain(
      "Could not undo the rewind: The host reported an error the app does not know. Try again; if it repeats, check the daemon's log. the host said no",
    );
  });

  test("the undo dialog reads the same in Portuguese", async () => {
    await timeline("pt-BR", {
      "snapshots.list": async () => SAFETY,
      "rewind.undoPreview": async () => PREVIEW,
    });
    expect(screen.queryByText(/Os arquivos desta sessão voltaram/)).not.toBeNull();
    await click("Desfazer volta");
    expect(screen.queryByRole("dialog", { name: "Desfazer a volta" })).not.toBeNull();
    expect(screen.queryByText(/mudanças feitas depois da volta são sobrescritas/i)).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Restaurar arquivos" })).not.toBeNull();
  });

  test("a refused rewind keeps its dialog open with the reason, and a retry that works closes it", async () => {
    let tries = 0;
    const { names } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "rewind.preview": async () => PREVIEW,
      "rewind.apply": async () => (++tries === 1 ? null : PREVIEW),
    });
    await click(names.rewind);
    await click("Rewind files");
    expect(screen.queryByRole("dialog", { name: "Rewind files to turn 1" })).not.toBeNull();
    expect(alerts()).toContain(
      "Could not rewind the files: The host reported an error the app does not know. Try again; if it repeats, check the daemon's log. the host said no",
    );
    expect(isBusy("Rewind files")).toBe(false);
    expect(isDisabled("Rewind files")).toBe(false);
    await click("Rewind files");
    expect(screen.queryByRole("dialog", { name: "Rewind files to turn 1" })).toBeNull();
    expect(screen.queryByText("Files rewound to turn 1.")).not.toBeNull();
  });

  // #4112: a refusal is told once, where it happened, with the host's reason.
  const TURN_RUNNING = refused({ reason: "rewind_turn_running" });
  const TURN_RUNNING_TEXT = "The session is in a turn: stop it before rewinding.";

  test("a refused load of the turns is told once, with the host's reason, and not in the banner", async () => {
    const { banner } = await timeline("en", { "snapshots.list": async () => TURN_RUNNING });
    expect(alerts()).toEqual([
      `Could not load the turns of this session: ${TURN_RUNNING_TEXT}Try again`,
    ]);
    expect(banner).not.toContain("snapshots.list");
  });

  test("a refused load of the turns gives its reason in Portuguese", async () => {
    await timeline("pt-BR", { "snapshots.list": async () => TURN_RUNNING });
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toContain("Não deu para carregar os turnos desta sessão: ");
    expect(alerts()[0]).toContain("A sessão está num turno: pare-a antes de voltar.");
  });

  test("a refused rewind preview keeps its dialog open with the reason once, Rewind stays off and the banner is not used", async () => {
    const { names, banner } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "rewind.preview": async () => TURN_RUNNING,
    });
    await click(names.rewind);
    expect(screen.queryByRole("dialog", { name: "Rewind files to turn 1" })).not.toBeNull();
    expect(alerts()).toEqual([
      `Could not work out what the rewind changes: ${TURN_RUNNING_TEXT}Try again`,
    ]);
    expect(screen.queryByText("Working out what changes…")).toBeNull();
    expect(isDisabled("Rewind files")).toBe(true);
    expect(banner).not.toContain("rewind.preview");
  });

  // #4249: Rewind and Undo tell a refusal as Fork does, by its code in the app's language, and a refused preview can be asked again.
  test("a refused Rewind preview can be asked again, and then lists the files", async () => {
    let tries = 0;
    const { names } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "rewind.preview": async () => (++tries === 1 ? TURN_RUNNING : PREVIEW),
    });
    await click(names.rewind);
    await click("Try again");
    expect(alerts()).toEqual([]);
    expect(screen.queryByText("README.md")).not.toBeNull();
    expect(isDisabled("Rewind files")).toBe(false);
  });

  test("a refused Rewind gives the reason in the app's language", async () => {
    const { names } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "rewind.preview": async () => PREVIEW,
      "rewind.apply": async () => TURN_RUNNING,
    });
    await click(names.rewind);
    await click("Rewind files");
    expect(alerts()).toEqual([`Could not rewind the files: ${TURN_RUNNING_TEXT}`]);
  });

  test("a refused Rewind gives the reason in Portuguese", async () => {
    const { names } = await timeline("pt-BR", {
      "snapshots.list": async () => SNAPSHOTS,
      "rewind.preview": async () => PREVIEW,
      "rewind.apply": async () => TURN_RUNNING,
    });
    await click(names.rewind);
    await click("Voltar arquivos");
    expect(alerts()).toEqual([
      "Não deu para voltar os arquivos: A sessão está num turno: pare-a antes de voltar.",
    ]);
  });

  test("a refused Undo gives the reason in the app's language", async () => {
    await timeline("en", {
      "snapshots.list": async () => SAFETY,
      "rewind.undoPreview": async () => PREVIEW,
      "rewind.undo": async () => TURN_RUNNING,
    });
    await click("Undo rewind");
    await click("Restore files");
    expect(alerts()).toEqual([`Could not undo the rewind: ${TURN_RUNNING_TEXT}`]);
  });

  test("a refused Undo preview gives its reason, and Try again lists the files", async () => {
    let tries = 0;
    await timeline("en", {
      "snapshots.list": async () => SAFETY,
      "rewind.undoPreview": async () =>
        ++tries === 1 ? PREVIEW : tries === 2 ? TURN_RUNNING : PREVIEW,
    });
    await click("Undo rewind");
    expect(alerts()).toEqual([
      `Could not work out what the undo changes: ${TURN_RUNNING_TEXT}Try again`,
    ]);
    await click("Try again");
    expect(alerts()).toEqual([]);
    expect(screen.queryByText("README.md")).not.toBeNull();
    expect(isDisabled("Restore files")).toBe(false);
  });

  test("a refused Undo preview gives its reason in Portuguese", async () => {
    let tries = 0;
    await timeline("pt-BR", {
      "snapshots.list": async () => SAFETY,
      "rewind.undoPreview": async () => (++tries === 1 ? PREVIEW : TURN_RUNNING),
    });
    await click("Desfazer volta");
    expect(alerts()).toEqual([
      "Não deu para saber o que o desfazer muda: A sessão está num turno: pare-a antes de voltar.Tentar de novo",
    ]);
  });

  test("a refused Fork file preview gives its reason once and does not use the banner", async () => {
    const { names, banner } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "rewind.preview": async () => TURN_RUNNING,
    });
    await click(names.fork);
    await tick("Also rewind the files");
    expect(alerts()).toEqual([
      `Could not work out what the rewind changes: ${TURN_RUNNING_TEXT}Try again`,
    ]);
    expect(banner).not.toContain("rewind.preview");
  });

  test("a refused Fork keeps its dialog open with an alert that holds the reason, and Fork can be pressed again", async () => {
    let tries = 0;
    const { names, banner } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "session.fork": async () => (++tries === 1 ? TURN_RUNNING : { claudeSessionId: "c2" }),
    });
    await click(names.fork);
    await click("Fork");
    expect(screen.queryByRole("dialog", { name: "Fork from turn 1" })).not.toBeNull();
    expect(alerts()).toEqual([`Could not fork the conversation: ${TURN_RUNNING_TEXT}`]);
    expect(banner).not.toContain("session.fork");
    expect(isBusy("Fork")).toBe(false);
    await click("Fork");
    expect(alerts()).toEqual([]);
    expect(screen.queryByText(/Conversation forked/)).not.toBeNull();
  });

  test("a Fork refused for its folder offers to allow the folder, and allowing it sends the Fork again", async () => {
    let tries = 0;
    const { names, sent, store } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "session.fork": async () =>
        ++tries === 1 ? refused({ reason: "cwd_outside_roots", params: { cwd: "/repo" } }) : null,
    });
    const allowed: Array<[string, string]> = [];
    store.roster.allowRoot = (async (host: string, folder: string, retry?: () => void) => {
      allowed.push([host, folder]);
      retry?.();
      return true;
    }) as never;
    await click(names.fork);
    await click("Fork");
    expect(alerts()[0]).toContain("The folder /repo is outside the host's allowed folders");
    await click("Add to allowed folders");
    expect(allowed).toEqual([]);
    const confirm = screen.queryByRole("alertdialog");
    expect(confirm).not.toBeNull();
    await act(async () => {
      fireEvent.click(
        within(confirm as HTMLElement).getByRole("button", { name: "Add to allowed folders" }),
      );
    });
    expect(allowed).toEqual([["h1", "/repo"]]);
    expect(sent.filter((type) => type === "session.fork")).toHaveLength(2);
  });

  test("a Fork refused for another reason offers no way to allow a folder", async () => {
    const { names } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "session.fork": async () => TURN_RUNNING,
    });
    await click(names.fork);
    await click("Fork");
    expect(screen.queryByRole("button", { name: "Add to allowed folders" })).toBeNull();
  });

  test("a refused Fork reads the same in Portuguese", async () => {
    const { names } = await timeline("pt-BR", {
      "snapshots.list": async () => SNAPSHOTS,
      "session.fork": async () => TURN_RUNNING,
    });
    await click(names.fork);
    await click("Bifurcar");
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toContain("Não deu para bifurcar a conversa: ");
  });

  test("a reload refused after a rewind says so above the list, which stays, and Try again brings the new one", async () => {
    let loads = 0;
    const { names, banner } = await timeline("en", {
      "snapshots.list": async () => (++loads === 2 ? TURN_RUNNING : SNAPSHOTS),
      "rewind.preview": async () => PREVIEW,
      "rewind.apply": async () => PREVIEW,
    });
    await click(names.rewind);
    await click("Rewind files");
    expect(screen.queryByText("Files rewound to turn 1.")).not.toBeNull();
    expect(alerts()).toEqual([
      `Could not load the turns of this session: ${TURN_RUNNING_TEXT}Try again`,
    ]);
    expect(screen.queryByText("fix the README")).not.toBeNull();
    expect(banner).not.toContain("snapshots.list");
    await click("Try again");
    expect(alerts()).toEqual([]);
    expect(screen.queryByText("fix the README")).not.toBeNull();
  });

  // The button that had the focus is gone after Try again: the focus goes on, to the list or to the new Try again.
  const listHasFocus = () => {
    const list = screen.queryByRole("list", { name: "Turns" });
    expect(list).not.toBeNull();
    const focused = document.activeElement;
    return focused !== null && focused !== document.body && focused.contains(list);
  };

  test("after Try again brings the turns, the focus is on the list", async () => {
    let tries = 0;
    await timeline("en", { "snapshots.list": async () => (++tries === 1 ? null : SNAPSHOTS) });
    await click("Try again");
    expect(listHasFocus()).toBe(true);
  });

  test("after a Try again that is refused again, the focus is on Try again", async () => {
    await timeline("en", { "snapshots.list": async () => null });
    await click("Try again");
    expect(document.activeElement?.textContent).toBe("Try again");
  });

  test("a refusal that answers an older load does not replace the list a newer load brought", async () => {
    const older = pending();
    let loads = 0;
    const { names } = await timeline("en", {
      "snapshots.list": () => (++loads === 2 ? older.promise : Promise.resolve(SAFETY)),
      "rewind.undoPreview": async () => PREVIEW,
      "rewind.undo": async () => PREVIEW,
      "rewind.preview": async () => PREVIEW,
      "rewind.apply": async () => PREVIEW,
    });
    await click("Undo rewind");
    await click("Restore files");
    await click(names.rewind);
    await click("Rewind files");
    expect(loads).toBe(3);
    await act(async () => older.settle(TURN_RUNNING));
    expect(alerts()).toEqual([]);
    expect(screen.queryByText("fix the README")).not.toBeNull();
  });
  // #4250: a dialog says which turn it acts on, and the forked command can be copied.
  const LONG_PROMPT = `${"explain the whole design ".repeat(12)}and then fix the README`;
  const withPrompt = (prompt: string | null) => ({
    snapshots: SNAPSHOTS.snapshots.map((row) => (row.n === 1 ? { ...row, prompt } : row)),
  });
  const dialogOf = (name: string) => within(screen.queryByRole("dialog", { name }) as HTMLElement);

  test("the Rewind and Fork dialogs show the turn's time and prompt", async () => {
    const { names, store } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "rewind.preview": async () => PREVIEW,
    });
    await click(names.rewind);
    const rewind = dialogOf("Rewind files to turn 1");
    expect(rewind.queryByText("fix the README")).not.toBeNull();
    expect(
      rewind.queryByText(formatDateTime("2026-11-21T10:00:00.000Z", store.i18n.lang)),
    ).not.toBeNull();
    await click("Cancel");
    await click(names.fork);
    const fork = dialogOf("Fork from turn 1");
    expect(fork.queryByText("fix the README")).not.toBeNull();
    expect(
      fork.queryByText(formatDateTime("2026-11-21T10:00:00.000Z", store.i18n.lang)),
    ).not.toBeNull();
  });

  test("a long prompt is clamped in the dialog, with Show more", async () => {
    const { names } = await timeline("en", {
      "snapshots.list": async () => withPrompt(LONG_PROMPT),
      "rewind.preview": async () => PREVIEW,
    });
    await click(names.fork);
    const fork = dialogOf("Fork from turn 1");
    const more = fork.queryByRole("button", { name: "Show more" });
    expect(more?.getAttribute("aria-expanded")).toBe("false");
    await act(async () => {
      fireEvent.click(more as HTMLElement);
    });
    expect(fork.queryByRole("button", { name: "Show less" })?.getAttribute("aria-expanded")).toBe(
      "true",
    );
  });

  test("a turn with no prompt says so in the dialog", async () => {
    const { names } = await timeline("en", {
      "snapshots.list": async () => withPrompt(null),
      "rewind.preview": async () => PREVIEW,
    });
    await click(names.rewind);
    expect(dialogOf("Rewind files to turn 1").queryByText("(no prompt recorded)")).not.toBeNull();
  });

  test("the forked command can be copied", async () => {
    const { names, store } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "session.fork": async () => ({ claudeSessionId: "c2", command: "claude --resume c2" }),
    });
    const copied: string[] = [];
    store.system.copyText = (async (text: string) => {
      copied.push(text);
      return true;
    }) as never;
    await click(names.fork);
    await tick("Open in the terminal", "radio");
    await click("Fork");
    await click("Copy the command");
    expect(copied).toEqual(["claude --resume c2"]);
  });

  test("the dialog's time and the copy button read in Portuguese", async () => {
    const { names, store } = await timeline("pt-BR", {
      "snapshots.list": async () => SNAPSHOTS,
      "session.fork": async () => ({ claudeSessionId: "c2", command: "claude --resume c2" }),
    });
    await click(names.fork);
    expect(
      dialogOf("Bifurcar a partir do turno 1").queryByText(
        formatDateTime("2026-11-21T10:00:00.000Z", store.i18n.lang),
      ),
    ).not.toBeNull();
    await tick("Abrir no terminal", "radio");
    await click("Bifurcar");
    expect(screen.queryByRole("button", { name: "Copiar o comando" })).not.toBeNull();
  });
  // #4251: what a screen reader hears of the files and of a disabled checkbox.
  test("Show files says whether the files are shown, and points at their list", async () => {
    const { names } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "snapshots.files": async () => PREVIEW,
    });
    const toggle = () => screen.queryByRole("button", { name: /files of turn 1$/ });
    expect(toggle()?.getAttribute("aria-expanded")).toBe("false");
    await click("Show files of turn 1");
    expect(toggle()?.getAttribute("aria-expanded")).toBe("true");
    const list = screen.queryByRole("list", { name: "Files of turn 1" });
    expect(list).not.toBeNull();
    expect(toggle()?.getAttribute("aria-controls")).toBe(list?.id);
    expect(names.open).toBe("Timeline");
  });

  test("the files list is named in Portuguese", async () => {
    await timeline("pt-BR", {
      "snapshots.list": async () => SNAPSHOTS,
      "snapshots.files": async () => PREVIEW,
    });
    await click("Ver arquivos do turno 1");
    expect(screen.queryByRole("list", { name: "Arquivos do turno 1" })).not.toBeNull();
  });

  test("the Fork checkbox is described by the busy text, and only while busy", async () => {
    const busy = await timeline("en", { "snapshots.list": async () => SNAPSHOTS }, true);
    await click(busy.names.fork);
    const box = () =>
      within(screen.queryByRole("dialog", { name: "Fork from turn 1" }) as HTMLElement).queryByRole(
        "checkbox",
        { name: "Also rewind the files" },
      );
    const reason = document.getElementById(box()?.getAttribute("aria-describedby") ?? "");
    expect(reason?.textContent).toBe(busy.store.i18n.t("timeline.busy"));
    cleanup();
    const idle = await timeline("en", { "snapshots.list": async () => SNAPSHOTS });
    await click(idle.names.fork);
    expect(box()?.hasAttribute("aria-describedby")).toBe(false);
  });
});

// #4375: the result of a fork into the terminal replaces the Fork button, so it is announced and the focus goes to Copy.
describe("linha-do-tempo-falhas: the result of a fork into the terminal", () => {
  const forkResult = {
    "snapshots.list": async () => SNAPSHOTS,
    "session.fork": async () => ({ claudeSessionId: "c2", command: "claude --resume c2" }),
  };
  const toTerminal = async (names: { fork: string }, terminal: string, fork: string) => {
    await click(names.fork);
    await tick(terminal, "radio");
    await click(fork);
  };

  test("the result is a status that holds the sentence and the command, and Copy has the focus", async () => {
    const { names } = await timeline("en", forkResult);
    await toTerminal(names, "Open in the terminal", "Fork");
    const status = screen
      .queryAllByRole("status")
      .find((el) => /Conversation forked/.test(el.textContent ?? ""));
    expect(status?.textContent?.includes("claude --resume c2")).toBe(true);
    const copy = screen.queryByRole("button", { name: "Copy the command" });
    expect(document.activeElement === copy).toBe(true); // NOSONAR: a failed toBe or toBeNull on a DOM node prints its whole happy-dom graph; the boolean fails in one line
    // A screen reader that skips a live region inserted with its text still reads it with the focused button.
    expect(copy?.getAttribute("aria-describedby") === status?.id && !!status?.id).toBe(true);
  });

  test("the same holds in Portuguese", async () => {
    const { names } = await timeline("pt-BR", forkResult);
    await toTerminal(names, "Abrir no terminal", "Bifurcar");
    const status = screen
      .queryAllByRole("status")
      .find((el) => /Conversa bifurcada/.test(el.textContent ?? ""));
    expect(status?.textContent?.includes("claude --resume c2")).toBe(true);
    const copy = screen.queryByRole("button", { name: "Copiar o comando" });
    expect(document.activeElement === copy).toBe(true); // NOSONAR: a failed toBe or toBeNull on a DOM node prints its whole happy-dom graph; the boolean fails in one line
  });
});

// #4374: the list of files in a dialog can outgrow its box, so it takes the keyboard focus and has a name.
describe("linha-do-tempo-falhas: the list of files in a dialog", () => {
  const filesList = (name: string) => screen.queryByRole("list", { name });
  const scrolls = (name: string) => filesList(name)?.getAttribute("tabindex") === "0";

  test("the Rewind dialog's files are a named list the keyboard can reach", async () => {
    const { names } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "rewind.preview": async () => PREVIEW,
    });
    await click(names.rewind);
    expect(filesList("Files this rewind changes")).not.toBeNull();
    expect(scrolls("Files this rewind changes")).toBe(true);
  });

  test("the Undo dialog's files are a named list the keyboard can reach", async () => {
    await timeline("en", {
      "snapshots.list": async () => SAFETY,
      "rewind.undoPreview": async () => PREVIEW,
    });
    await click("Undo rewind");
    expect(filesList("Files this undo restores")).not.toBeNull();
    expect(scrolls("Files this undo restores")).toBe(true);
  });

  test("the Fork dialog's files are a named list the keyboard can reach once they are asked for", async () => {
    const { names } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "rewind.preview": async () => PREVIEW,
    });
    await click(names.fork);
    expect(filesList("Files this fork rewinds")).toBeNull();
    await tick("Also rewind the files");
    expect(filesList("Files this fork rewinds")).not.toBeNull();
    expect(scrolls("Files this fork rewinds")).toBe(true);
  });

  test("the names read in Portuguese", async () => {
    const { names } = await timeline("pt-BR", {
      "snapshots.list": async () => SNAPSHOTS,
      "rewind.preview": async () => PREVIEW,
    });
    await click(names.rewind);
    expect(scrolls("Arquivos que esta volta altera")).toBe(true);
    await click("Cancelar");
    await click(names.fork);
    await tick("Voltar os arquivos também");
    expect(scrolls("Arquivos que esta bifurcação volta")).toBe(true);
  });

  test("the Undo name reads in Portuguese", async () => {
    await timeline("pt-BR", {
      "snapshots.list": async () => SAFETY,
      "rewind.undoPreview": async () => PREVIEW,
    });
    await click("Desfazer volta");
    expect(scrolls("Arquivos que este desfazer restaura")).toBe(true);
  });

  // #4529, #4530, #4531: the audit of the Timeline's refusals, announcements and long text.
  test("a refused read of a turn's files is told once, in its row, and not in the banner (#4529)", async () => {
    const { banner } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "snapshots.files": async () => null,
    });
    await click("Show files of turn 1");
    expect(alerts().some((text) => text.includes("Could not read the files of turn 1"))).toBe(true);
    expect(banner.filter((type) => type === "snapshots.files")).toEqual([]);
  });

  test("a second rewind to the same turn brings a new notice, and a cancelled one keeps the old (#4530)", async () => {
    const { names } = await timeline("en", {
      "snapshots.list": async () => SNAPSHOTS,
      "rewind.preview": async () => PREVIEW,
      "rewind.apply": async () => PREVIEW,
    });
    await click(names.rewind);
    await click("Rewind files");
    const first = screen.queryByText("Files rewound to turn 1.");
    expect(first !== null).toBe(true);
    // Looking is not doing: a cancelled rewind leaves what was said where it was.
    await click(names.rewind);
    await click("Cancel");
    expect(screen.queryByText("Files rewound to turn 1.") === first).toBe(true);
    await click(names.rewind);
    await click("Rewind files");
    // The same words are said again as a new notice, which a live region announces.
    const second = screen.queryByText("Files rewound to turn 1.");
    expect(second !== null && second !== first).toBe(true);
  });

  test("a long word in a prompt breaks at the edge instead of widening the row (#4531)", async () => {
    await timeline("en", { "snapshots.list": async () => SNAPSHOTS });
    const prompt = screen.queryByText("fix the README") as HTMLElement;
    expect(prompt.className.split(" ").includes("wrap-anywhere")).toBe(true);
  });
});

describe("linha-do-tempo-falhas: where the keyboard starts (#4641)", () => {
  /** Three turns that each changed a file, so the newest is turn 3. */
  const THREE_TURNS = {
    snapshots: [1, 2, 3].flatMap((turn) =>
      [
        {
          kind: "before",
          n: 2 * turn - 1,
          tree: `t${turn}`,
          prompt: `prompt ${turn}`,
          turnUuid: `u${turn}`,
        },
        { kind: "after", n: 2 * turn, tree: `t${turn + 1}`, prompt: null, turnUuid: null },
      ].map((row) => ({
        ...row,
        claudeSessionId: "c1",
        ref: `refs/${row.n}`,
        createdAt: "2026-11-21T10:00:00.000Z",
        repo: "/repo",
      })),
    ),
  };

  /** The row of the newest turn: the last item of the list of turns. */
  const newestRow = (list: string) =>
    screen.queryByRole("list", { name: list })?.lastElementChild ?? null;

  test("the focus is on the newest turn once the turns load, so Tab goes on from the turn in view", async () => {
    await timeline("en", { "snapshots.list": async () => THREE_TURNS });
    const row = newestRow("Turns");
    expect(row).not.toBeNull();
    expect(document.activeElement === row).toBe(true);
  });

  test("the newest turn's row is named by its turn, in English", async () => {
    await timeline("en", { "snapshots.list": async () => THREE_TURNS });
    const row = screen.queryByRole("listitem", { name: "Turn 3" });
    expect(row !== null && row === newestRow("Turns")).toBe(true);
  });

  test("the newest turn's row has the focus and its name in Portuguese", async () => {
    await timeline("pt-BR", { "snapshots.list": async () => THREE_TURNS });
    const row = newestRow("Turnos");
    expect(row).not.toBeNull();
    expect(document.activeElement === row).toBe(true);
    expect(screen.queryByRole("listitem", { name: "Turno 3" }) === row).toBe(true);
  });

  test("the focused row draws its outline inside its edge, which the scroll box would clip", async () => {
    await timeline("en", { "snapshots.list": async () => THREE_TURNS });
    const classes = (newestRow("Turns") as HTMLElement).className.split(" ");
    expect(classes.includes("focus-visible:-outline-offset-2")).toBe(true);
  });

  test("with no turns the focus stays on Close", async () => {
    await timeline("en", { "snapshots.list": async () => ({ snapshots: [] }) });
    expect(document.activeElement?.textContent).toBe("Close");
  });

  test("Try again after a refused first load keeps the focus on the list, as before", async () => {
    let tries = 0;
    await timeline("en", { "snapshots.list": async () => (++tries === 1 ? null : THREE_TURNS) });
    await click("Try again");
    const list = screen.queryByRole("list", { name: "Turns" });
    expect(list).not.toBeNull();
    // The scroll box that holds the list, not the body and not a turn's row.
    expect(document.activeElement === list?.parentElement).toBe(true);
  });
  // Issue #4958: Try again of a refused file preview leaves the page with the error, so the focus must stay in the dialog.
  describe("a refused file preview in a dialog: the focus after Try again (#4958)", () => {
    /** The dialog on top: the sheet is a dialog too, and stays under it. */
    const topDialog = () => screen.queryAllByRole("dialog").at(-1) ?? null;
    const tryAgain = { en: "Try again", "pt-BR": "Tentar de novo" } as const;
    for (const lang of ["en", "pt-BR"] as const) {
      test(`the Rewind dialog keeps the focus inside after Try again, on a new refusal and on the files (${lang})`, async () => {
        let tries = 0;
        const { names } = await timeline(lang, {
          "snapshots.list": async () => SNAPSHOTS,
          "rewind.preview": async () => (++tries < 3 ? null : PREVIEW),
        });
        await click(names.rewind);
        const dialog = topDialog;
        const retry = () => screen.queryByRole("button", { name: tryAgain[lang] });
        const focusedRetry = async () => {
          (retry() as HTMLElement).focus();
          await act(async () => {
            fireEvent.click(retry() as HTMLElement);
          });
        };
        await focusedRetry();
        // Refused again: the focus is on the Try again of the new error.
        await settle(() => tries === 2 && retry() !== null && document.activeElement === retry());
        expect(document.activeElement === retry()).toBe(true);
        await focusedRetry();
        // The files came: the focus is in the dialog, on a control or the preview, not on the page and not on the dialog frame.
        await settle(
          () =>
            tries === 3 &&
            screen.queryByText("README.md") !== null &&
            dialog()?.contains(document.activeElement) === true &&
            document.activeElement !== dialog(),
        );
        expect(document.activeElement === document.body).toBe(false);
      });
    }

    test("a second press of Try again while the read goes on sends nothing", async () => {
      const second = pending();
      let reads = 0;
      const { sent, names } = await timeline("en", {
        "snapshots.list": async () => SNAPSHOTS,
        "rewind.preview": async () => (++reads === 1 ? null : second.promise),
      });
      await click(names.rewind);
      for (let press = 0; press < 2; press++) {
        const retry = screen.queryByRole("button", { name: "Try again" });
        expect(retry).not.toBeNull();
        (retry as HTMLElement).focus();
        await act(async () => {
          fireEvent.click(retry as HTMLElement);
        });
      }
      expect(sent.filter((type) => type === "rewind.preview")).toHaveLength(2);
      await act(async () => second.settle(PREVIEW));
      await settle(() => screen.queryByText("README.md") !== null);
    });

    test("the Undo and the Fork dialogs keep the focus inside after Try again too", async () => {
      // The undo preview is read once when the sheet loads, then when its dialog opens.
      let undoReads = 0;
      let forkReads = 0;
      await timeline("en", {
        "snapshots.list": async () => SAFETY,
        "rewind.undoPreview": async () => (++undoReads === 2 ? null : PREVIEW),
        "rewind.preview": async () => (++forkReads === 1 ? null : PREVIEW),
      });
      const inside = () =>
        topDialog()?.contains(document.activeElement) === true &&
        document.activeElement !== topDialog();
      await click("Undo rewind");
      (screen.queryByRole("button", { name: "Try again" }) as HTMLElement).focus();
      await act(async () => {
        fireEvent.click(screen.queryByRole("button", { name: "Try again" }) as HTMLElement);
      });
      await settle(() => screen.queryByText("README.md") !== null && inside());
      await click("Cancel");
      await click("Fork from here (turn 1)");
      await tick("Also rewind the files");
      (screen.queryByRole("button", { name: "Try again" }) as HTMLElement).focus();
      await act(async () => {
        fireEvent.click(screen.queryByRole("button", { name: "Try again" }) as HTMLElement);
      });
      await settle(() => screen.queryByText("README.md") !== null && inside());
      expect(inside()).toBe(true);
    });
  });
  describe("the file preview of a dialog: a rejected read and a read again (#5000, #5001)", () => {
    const words = {
      en: {
        retry: "Try again",
        failed: "Could not work out what the rewind changes",
        files: "Also rewind the files",
      },
      "pt-BR": {
        retry: "Tentar de novo",
        failed: "Não deu para calcular o que a volta muda",
        files: "Voltar os arquivos também",
      },
    } as const;
    const OTHER = { ...PREVIEW, files: [{ path: "NEW.md", change: "created" }] };
    const shown = (path: string) => screen.queryByText(path) !== null;

    for (const lang of ["en", "pt-BR"] as const) {
      test(`ticking the files again shows the wait, not the old files, until the new read answers (${lang})`, async () => {
        const second = pending();
        let reads = 0;
        const { names } = await timeline(lang, {
          "snapshots.list": async () => SNAPSHOTS,
          "rewind.preview": async () => (++reads === 1 ? PREVIEW : second.promise),
        });
        await click(names.fork);
        await tick(words[lang].files);
        await settle(() => shown("README.md"));
        // Off, then on again: the second read starts and has not answered.
        await tick(words[lang].files);
        await tick(words[lang].files);
        // The second read has not answered: the old list is gone and the wait shows.
        await settleMaybe(() => !shown("README.md"), 1500);
        expect(shown("README.md")).toBe(false);
        expect(screen.queryByRole("status")).not.toBeNull();
        await act(async () => second.settle(OTHER));
        await settle(() => shown("NEW.md"));
      });
    }

    test("an older read that answers after a newer one does not replace it", async () => {
      const first = pending();
      const second = pending();
      let reads = 0;
      await timeline("en", {
        "snapshots.list": async () => SNAPSHOTS,
        "rewind.preview": async () => (++reads === 1 ? first.promise : second.promise),
      });
      await click("Fork from here (turn 1)");
      // On (read 1, pending), off, on (read 2): the box ends ticked, and read 2 is the newest.
      await tick(words.en.files);
      await tick(words.en.files);
      await tick(words.en.files);
      await act(async () => second.settle(OTHER));
      await settle(() => shown("NEW.md"));
      await act(async () => first.settle(PREVIEW));
      // The late answer of the first read is applied by now if it is ever going to be: it must stay out.
      await stays(() => !shown("README.md") && shown("NEW.md"), 300);
    });

    for (const lang of ["en", "pt-BR"] as const) {
      test(`a read that rejects shows the refused state with Try again, and Try again reads the files (${lang})`, async () => {
        let reads = 0;
        const { names } = await timeline(lang, {
          "snapshots.list": async () => SNAPSHOTS,
          "rewind.preview": async () => {
            if (++reads === 1) throw new Error("socket closed");
            return PREVIEW;
          },
        });
        await click(names.rewind);
        const retry = () => screen.queryByRole("button", { name: words[lang].retry });
        const said = () => alerts().some((text) => text.includes(words[lang].failed));
        await settleMaybe(() => said() && retry() !== null, 1500);
        expect(said()).toBe(true);
        expect(retry()).not.toBeNull();
        await click(words[lang].retry);
        await settle(() => shown("README.md"));
      });
    }
  });
});
