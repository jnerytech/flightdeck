import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { AgentMcp } = await import("../../src/features/agentcfg/agent-mcp.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

type Lang = "en" | "pt-BR";

/** A server's switch and Remove button show that the host is still writing, and take no second press. */
const WORDS = {
  en: {
    add: "Add server",
    remove: (n: string) => `Remove ${n}`,
    removeConfirm: "Remove server",
  },
  "pt-BR": {
    add: "Adicionar servidor",
    remove: (n: string) => `Remover ${n}`,
    removeConfirm: "Remover servidor",
  },
} as const;

const server = (name: string, enabled = true) => ({
  name,
  command: "node",
  origin: "project",
  readOnly: false,
  transport: "stdio",
  enabled,
});

type Answer = { ok: true; data: { servers: unknown[] } };

/** The MCP tab over a host that lists `eco` and `api`; a write waits until the test lets it answer. */
async function mount(lang: Lang) {
  const s = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await s.i18n.setLang(lang);
  const sent: string[] = [];
  const waiting: Array<(answer: Answer) => void> = [];
  s.hostCommand = (async (_host: string, type: string) =>
    type === "mcp.list" ? { servers: [server("eco"), server("api")] } : null) as never;
  s.hostRequest = ((_host: string, type: string) => {
    sent.push(type);
    return new Promise((resolve) => waiting.push(resolve));
  }) as never;
  render(
    <TContext.Provider value={s.i18n.t}>
      <AgentMcp store={s} hostId="h1" projectId="p1" />
    </TContext.Provider>,
  );
  await settle(() => screen.queryByRole("button", { name: WORDS[lang].add }) !== null);
  return {
    w: WORDS[lang],
    sent,
    answer: (servers: unknown[]) => waiting.shift()?.({ ok: true, data: { servers } }),
  };
}

describe.each(["en", "pt-BR"] as const)("the MCP tab, writes in flight (%s)", (lang) => {
  const switchOf = (name: string) => screen.queryByRole("switch", { name }) as HTMLElement;
  const busy = (element: HTMLElement | null) => element?.getAttribute("aria-busy") === "true";
  async function click(element: HTMLElement) {
    await act(async () => {
      fireEvent.click(element);
    });
    await uiIdle();
  }

  test("a switch is busy while its toggle runs, takes no second press, and the other rows stay free", async () => {
    const { sent, answer } = await mount(lang);
    await click(switchOf("eco"));
    const during = { eco: busy(switchOf("eco")), api: busy(switchOf("api")) };
    await click(switchOf("eco"));
    const requests = sent.length;
    await act(async () => {
      answer([server("eco", false), server("api")]);
    });
    await uiIdle();
    expect({ during, requests, after: busy(switchOf("eco")) }).toEqual({
      during: { eco: true, api: false },
      requests: 1,
      after: false,
    });
  });

  test("Remove is busy once confirmed, offers no second dialog, and leaves the list when the host answers", async () => {
    const { w, sent, answer } = await mount(lang);
    const remove = () => screen.queryByRole("button", { name: w.remove("eco") }) as HTMLElement;
    await click(remove());
    await click(screen.queryByRole("button", { name: w.removeConfirm }) as HTMLElement);
    const during = busy(remove());
    await click(remove());
    const reopened = screen.queryByRole("button", { name: w.removeConfirm }) !== null;
    await act(async () => {
      answer([server("api")]);
    });
    await uiIdle();
    expect({ during, reopened, requests: sent.length }).toEqual({
      during: true,
      reopened: false,
      requests: 1,
    });
  });
});
