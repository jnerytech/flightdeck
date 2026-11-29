import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe, uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { SubagentsSwitch } = await import("../../src/features/personas/subagents-switch.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

type Lang = "en" | "pt-BR";

const WORDS = {
  en: {
    label: "Personas as subagents",
    failed: "Could not read this project's subagent setting.",
    retry: "Try again",
    hint: "The project's sessions get the personas as persona-<id> agents, for Claude to delegate to.",
  },
  "pt-BR": {
    label: "Personas como subagentes",
    failed: "Não foi possível ler os subagentes deste projeto.",
    retry: "Tentar de novo",
    hint: "As sessões do projeto ganham as personas como agentes persona-<id>, para o Claude delegar.",
  },
} as const;

const PROJECT = { id: "p1", personaSubagents: "project" };

/** A host that refuses the first `refusals` project lists, then answers with one project. */
async function mount(lang: Lang, refusals: number) {
  const s = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await s.i18n.setLang(lang);
  let asked = 0;
  s.projectList.load = (async () => {
    asked += 1;
    return asked <= refusals ? null : [PROJECT];
  }) as never;
  render(
    <TContext.Provider value={s.i18n.t}>
      <SubagentsSwitch store={s} hostId="h1" projectId="p1" />
    </TContext.Provider>,
  );
  return WORDS[lang];
}

describe.each(["en", "pt-BR"] as const)("the subagent switch of a project (%s)", (lang) => {
  test("a refused read says so and offers Try again, instead of a disabled switch that reads All", async () => {
    const w = await mount(lang, 1);
    await settleMaybe(() => screen.queryByText(w.failed) !== null);
    expect(screen.queryByText(w.failed)).not.toBeNull();
    expect(screen.queryByRole("button", { name: w.retry })).not.toBeNull();
  });

  test("Try again reads the project's setting and enables the switch with it", async () => {
    const w = await mount(lang, 1);
    await settleMaybe(() => screen.queryByRole("button", { name: w.retry }) !== null);
    expect(screen.queryByRole("button", { name: w.retry })).not.toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: w.retry }));
    });
    await uiIdle();
    await settleMaybe(
      () => (screen.queryByLabelText(w.label) as HTMLSelectElement | null)?.value === "project",
    );
    expect((screen.getByLabelText(w.label) as HTMLSelectElement).disabled).toBe(false);
    expect(screen.queryByText(w.failed)).toBeNull();
  });

  test("after Try again enables the switch, the keyboard focus stays on the switch's panel, not on the page body (#4820)", async () => {
    const w = await mount(lang, 1);
    await settleMaybe(() => screen.queryByRole("button", { name: w.retry }) !== null);
    (screen.getByRole("button", { name: w.retry }) as HTMLElement).focus();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: w.retry }));
    });
    await uiIdle();
    await settleMaybe(() => screen.queryByLabelText(w.label) !== null);
    const focused = document.activeElement;
    expect(focused !== document.body && focused?.contains(screen.getByLabelText(w.label))).toBe(
      true,
    );
  });

  test("the switch is described by its hint, so a screen reader reads both", async () => {
    const w = await mount(lang, 0);
    await settleMaybe(
      () => (screen.queryByLabelText(w.label) as HTMLSelectElement | null)?.value === "project",
    );
    const select = screen.getByLabelText(w.label);
    const describedBy = select.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(describedBy)?.textContent).toBe(w.hint);
  });
});
