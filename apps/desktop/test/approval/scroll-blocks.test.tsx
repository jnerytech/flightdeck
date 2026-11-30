import { afterEach, describe, expect, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ApprovalCard } = await import("../../src/features/permissions/approval-card.tsx");
const { GateText } = await import("../../src/features/permissions/gate-text.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

/**
 * Issue #5053: the command, the change and the gate output of an approval scroll, so the keyboard
 * must reach them (axe `scrollable-region-focusable`) and a screen reader must hear what they are.
 * happy-dom has no layout, so the tests read the tab stop and the name.
 */
const AT = "2026-10-29T12:00:00.000Z";
const NOW = Date.parse(AT) + 60_000;

function card(lang: "en" | "pt-BR", request: object, onRespond: () => void = () => {}) {
  return render(
    <ApprovalCard
      request={{
        requestId: "r1",
        toolName: "Bash",
        input: {},
        cwd: "/repo",
        createdAt: AT,
        ...request,
      }}
      t={translator(lang)}
      nowMs={NOW}
      onRespond={onRespond}
    />,
  );
}

/** The scroller of that name: its tab stop, or null when the card has none of that name. */
const block = (name: string) => {
  const found = screen.queryByRole("region", { name });
  return found ? { tabIndex: (found as HTMLElement).tabIndex } : null;
};

const NAMES = {
  en: { command: "Command", change: "Changes to src/a.ts", gate: "Output of the step" },
  "pt-BR": { command: "Comando", change: "Alterações em src/a.ts", gate: "Saída da etapa" },
} as const;

describe.each(["en", "pt-BR"] as const)("approval-scroll-blocks (%s)", (lang) => {
  const names = NAMES[lang];

  test("the command of a Bash request is a tab stop with a name", () => {
    card(lang, { input: { command: "npm test" } });
    expect(block(names.command)).toEqual({ tabIndex: 0 });
  });

  test("the change of a file request is a tab stop named after the file", () => {
    card(lang, {
      toolName: "Edit",
      input: { file_path: "/repo/src/a.ts", old_string: "um", new_string: "dois" },
    });
    expect(block(names.change)).toEqual({ tabIndex: 0 });
  });

  test("the output of a workflow gate is a tab stop with a name", () => {
    render(
      <TContext.Provider value={translator(lang)}>
        <GateText message="Ship it?" output={"line\n".repeat(80)} />
      </TContext.Provider>,
    );
    expect(block(names.gate)).toEqual({ tabIndex: 0 });
  });

  test("a key typed on the command block does not answer the request", () => {
    const answers: string[] = [];
    card(lang, { input: { command: "npm test" } }, () => void answers.push("answered"));
    const found = screen.queryByRole("region", { name: names.command });
    expect(found).not.toBeNull();
    if (found) fireEvent.keyDown(found, { key: "a" });
    expect(answers).toEqual([]);
  });
});
