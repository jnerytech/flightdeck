import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { AgentMcp } = await import("../../src/features/agentcfg/agent-mcp.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

type Lang = "en" | "pt-BR";

/** Issues #4733, #4734: a long unbroken text of the MCP tab breaks inside its box, so it never leaves the window at 360 px. */
const BREAKS = /\b(?:break-words|wrap-anywhere|break-all)\b|overflow-wrap:anywhere/;
const URI = `file:///home/user/projects/a-project-with-a-long-name/docs/a-resource-with-a-long-file-name-and-no-space.md`;
const TOOL = "mcp__a_server_with_a_long_name__a_tool_whose_name_has_no_space_to_break_at";
const ERROR = `spawn /home/user/.local/share/a-long-folder-name/bin/a-server-with-a-long-binary-name ENOENT`;
const SESSION = "a-session-whose-name-is-long-enough-to-need-a-break-inside-the-line";

const WORDS = {
  en: {
    test: "Test eco",
    run: "Run and test",
    tools: "Tools of eco",
    resources: "Resources of eco",
    live: `Live status from the session ${SESSION}.`,
  },
  "pt-BR": {
    test: "Testar eco",
    run: "Executar e testar",
    tools: "Ferramentas de eco",
    resources: "Recursos de eco",
    live: `Status ao vivo da sessão ${SESSION}.`,
  },
} as const;

const SERVER = {
  name: "eco",
  command: "node",
  origin: "project",
  readOnly: false,
  transport: "stdio",
  enabled: true,
};

/** A project with a live session; `status` is what the host reports, `refusePreview` makes the first step of Test refuse. */
async function mount(lang: Lang, opts: { status?: unknown[]; refusePreview?: boolean } = {}) {
  const s = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await s.i18n.setLang(lang);
  seedHosts(s, [{ id: "h1", name: "pc", online: true, features: [] }]);
  const hidden = s as unknown as { state: Record<string, unknown> };
  const host = (hidden.state.hosts as Array<Record<string, unknown>>)[0] as Record<string, unknown>;
  host.sessions = [{ id: "s1", name: SESSION, status: "idle", cwd: "/repo" }];
  hidden.state = { ...hidden.state, projects: { h1: [{ id: "p1", path: "/repo", name: "repo" }] } };
  const answer = (type: string, args: { confirm?: boolean }) => {
    if (type === "mcp.list") return { servers: [SERVER] };
    if (type === "mcp.status") return { servers: opts.status ?? [] };
    if (type === "mcp.test" && !args.confirm)
      return { preview: { command: "node", args: ["eco.js"] } };
    if (type === "mcp.test") return { tools: [TOOL], resources: [URI] };
    return null;
  };
  s.hostCommand = (async (_host: string, type: string, args: { confirm?: boolean }) =>
    answer(type, args)) as never;
  s.hostRequest = (async (_host: string, type: string, args: { confirm?: boolean }) =>
    opts.refusePreview && type === "mcp.test" && !args.confirm
      ? { ok: false, code: "bad_request", message: ERROR }
      : { ok: true, data: answer(type, args) }) as never;
  render(
    <TContext.Provider value={s.i18n.t}>
      <AgentMcp store={s} hostId="h1" projectId="p1" />
    </TContext.Provider>,
  );
  await act(async () => {});
  return WORDS[lang];
}

const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
const breaks = (el: Element | null) => BREAKS.test(el?.className ?? "");

describe.each(["en", "pt-BR"] as const)("the MCP tab, long texts (%s)", (lang) => {
  test("a Test result's heading and lists break inside their box", async () => {
    const w = await mount(lang);
    await settle(() => screen.queryByRole("button", { name: w.test }) !== null);
    await press(w.test);
    await settle(() => screen.queryByRole("alertdialog") !== null);
    await press(w.run);
    await settle(() => screen.queryByText(w.tools) !== null);
    const lists = [screen.getByText(TOOL), screen.getByText(URI)];
    const headings = [screen.getByText(w.tools), screen.getByText(w.resources)];
    expect([...headings, ...lists].map(breaks)).toEqual([true, true, true, true]);
  });

  test("a failed live status's error breaks inside its alert", async () => {
    await mount(lang, { status: [{ name: "eco", status: "failed", error: ERROR }] });
    await settle(() => screen.queryByText(ERROR) !== null);
    expect(breaks(screen.getByText(ERROR))).toBe(true);
  });

  test("a refusal in a server's row breaks inside its alert", async () => {
    const w = await mount(lang, { refusePreview: true });
    await settle(() => screen.queryByRole("button", { name: w.test }) !== null);
    await press(w.test);
    await settle(() => screen.queryByRole("alert") !== null);
    expect(breaks(screen.getByRole("alert"))).toBe(true);
  });

  test("the live session line breaks when the session's name is long", async () => {
    const w = await mount(lang, { status: [{ name: "eco", status: "connected" }] });
    await settle(() => screen.queryByText(w.live) !== null);
    expect(breaks(screen.getByText(w.live))).toBe(true);
  });
});
