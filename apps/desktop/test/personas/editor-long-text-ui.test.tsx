import { afterEach, describe, expect, test } from "bun:test";
import type { AppPersona } from "../../src/features/personas/domain/global-personas.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { waiter } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { PersonaEditor } = await import("../../src/features/personas/persona-editor.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { TooltipProvider } = await import("../../src/components/ui/tooltip.tsx");

afterEach(cleanup);
const settle = waiter(1500);

/**
 * Issue #4780: the editor's refusal line and the preview's model and tools lines hold words
 * with no space (a host's raw message with a path, a custom model id, an MCP tool name). On a
 * 360 px window they run past the panel. happy-dom has no layout, so the tests read the classes
 * that let the text break (the instructions' preview already does, #4657).
 */
const LONG = `/home/user/projects/a-project/${"very-long-path-segment-".repeat(4)}end`;
const BREAKS = /(?:^|\s)(?:break-words|wrap-anywhere|break-all)(?:\s|$)|overflow-wrap:anywhere/;
const breaks = (el: Element | null | undefined) => BREAKS.test(el?.getAttribute("class") ?? "");

const WORDS = {
  en: { save: "Save persona", preview: "Preview" },
  "pt-BR": { save: "Salvar persona", preview: "Prévia" },
} as const;

const persona: AppPersona = {
  id: "qa",
  name: "QA",
  description: "Writes the failing test first",
  body: "Write the test first.",
  icon: null,
  model: LONG,
  effort: null,
  tools: [`mcp__${LONG}`],
  // A mode this app does not know (a newer host) is shown as stored.
  permissionMode: `a-mode-from-a-newer-host-${"x".repeat(60)}` as never,
  hash: null,
  scope: "host",
  trusted: true,
  modified: false,
};

function mount(lang: "en" | "pt-BR", refusal?: string) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  store.hostRequest = (async () => ({
    ok: false,
    code: "a_code_the_app_has_no_text_for",
    message: refusal ?? "refused",
  })) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <TooltipProvider>
        <PersonaEditor
          store={store}
          hostId="h1"
          project=""
          persona={persona}
          onSaved={() => {}}
          onClose={() => {}}
          onOpenSettings={() => {}}
        />
      </TooltipProvider>
    </TContext.Provider>,
  );
  return WORDS[lang];
}

describe.each(["en", "pt-BR"] as const)("persona-editor-long-text (%s)", (lang) => {
  test("the lines of the preview that name the model, the tools and the mode let a long word break", () => {
    const w = mount(lang);
    const region = screen.getByRole("region", { name: w.preview });
    const lines = [...region.querySelectorAll("p")].filter((p) =>
      /very-long-path-segment|a-mode-from-a-newer-host/.test(p.textContent ?? ""),
    );
    expect({
      shown: lines.length,
      allBreak: lines.every((line) => breaks(line)),
    }).toEqual({ shown: 3, allBreak: true });
  });

  test("a refusal with a long word in it breaks inside the panel", async () => {
    const w = mount(lang, `EACCES: permission denied, open '${LONG}'`);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: w.save }));
    });
    await settle(() => screen.queryByRole("alert") !== null);
    const alert = screen.getByRole("alert");
    expect({ shown: alert.textContent?.includes(LONG), breaks: breaks(alert) }).toEqual({
      shown: true,
      breaks: true,
    });
  });
});
