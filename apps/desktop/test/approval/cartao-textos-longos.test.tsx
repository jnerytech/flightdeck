import { afterEach, describe, expect, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ApprovalCard } = await import("../../src/features/permissions/approval-card.tsx");

afterEach(cleanup);

/** Issue #4751: a long text with no space in an approval card breaks inside it, so it never leaves the window at 360 px. */
const BREAKS = /(?:^|\s)(?:break-words|wrap-anywhere|break-all)(?:\s|$)|overflow-wrap:anywhere/;
const TOOL = "mcp__plugin_a_long_plugin_name__a_tool_whose_name_has_no_space_to_break_at";
const PATH = "/home/user/projects/a-project-with-a-long-name/src/a-folder-with-a-long-name/file.ts";
const AT = "2026-10-29T12:00:00.000Z";
const NOW = Date.parse(AT) + 60_000;

const breaks = (el: Element | null) => BREAKS.test(el?.className ?? "");

function card(lang: "en" | "pt-BR", over: Record<string, unknown> = {}, request = {}) {
  return render(
    <ApprovalCard
      request={{
        requestId: "r1",
        toolName: "Bash",
        input: { command: "npm test" },
        cwd: "/repo",
        createdAt: AT,
        ...request,
      }}
      t={translator(lang)}
      nowMs={NOW}
      onRespond={() => {}}
      {...over}
    />,
  );
}

describe.each(["en", "pt-BR"] as const)("approval-long-text (%s)", (lang) => {
  test("a tool name with no space breaks inside the card's title", () => {
    card(lang, {}, { toolName: TOOL });
    expect(breaks(screen.getByText(TOOL))).toBe(true);
  });

  test("a high-risk reason with a long path breaks inside the card", () => {
    card(lang, {}, { risk: "high", riskReason: `Writes ${PATH}` });
    const reasons = screen.getAllByText(`Writes ${PATH}`);
    expect(reasons.map(breaks)).toEqual(reasons.map(() => true));
  });

  test("the reason of a denial with a long path breaks inside the card's outcome line", () => {
    card(lang, { resolution: { decision: "deny", message: PATH } });
    const line = screen.getByText(new RegExp(PATH.replaceAll("/", "\\/")));
    expect(breaks(line)).toBe(true);
  });

  test("the reason of a denial that arrives while the card is open breaks in the live outcome line", () => {
    const shown = card(lang);
    shown.rerender(
      <ApprovalCard
        request={{
          requestId: "r1",
          toolName: "Bash",
          input: { command: "npm test" },
          cwd: "/repo",
          createdAt: AT,
        }}
        t={translator(lang)}
        nowMs={NOW}
        resolution={{ decision: "deny", message: PATH }}
        onRespond={() => {}}
      />,
    );
    const line = screen.getByText(new RegExp(PATH.replaceAll("/", "\\/")));
    expect(breaks(line)).toBe(true);
  });

  test("a Bash description with one long word breaks inside the card (#4904)", () => {
    const url = `https://example.invalid/${"a".repeat(80)}`;
    card(lang, {}, { input: { command: "npm test", description: url } });
    expect(breaks(screen.getByText(url))).toBe(true);
  });

  test("the key of a tool input with one long word breaks inside the card (#4904)", () => {
    const key = `a_key_${"k".repeat(80)}`;
    card(lang, {}, { toolName: "mcp__a__tool", input: { [key]: "value" } });
    expect(breaks(screen.getByText(key))).toBe(true);
  });

  test("a question's header, text, option label and option description break inside the card (#4904)", () => {
    const word = (name: string) => `${name}_${"w".repeat(80)}`;
    const [header, question, label, description] = [
      word("header"),
      word("question"),
      word("label"),
      word("desc"),
    ] as [string, string, string, string];
    card(
      lang,
      {},
      {
        toolName: "AskUserQuestion",
        input: {
          questions: [
            {
              header,
              question,
              multiSelect: false,
              options: [
                { label, description },
                { label: "other", description: "short" },
              ],
            },
          ],
        },
      },
    );
    const shown = [header, question, label, description].map((text) => screen.getByText(text));
    expect(shown.map(breaks)).toEqual([true, true, true, true]);
  });
});
