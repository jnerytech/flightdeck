import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { HostInfoPanel } = await import("../../src/features/hosts/host-info-panel.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const HOUR = 3600;

/** The Information panel of a host whose daemon reported `uptimeSec` just now; its uptime line. */
function uptimeLine(lang: "en" | "pt-BR", uptimeSec: number): string {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  const host = {
    id: "h1",
    name: "pc",
    status: "online",
    infoAt: Date.now(),
    hostInfo: {
      os: "linux",
      arch: "arm64",
      daemonVersion: "1.0.0",
      claudeVersion: null,
      activeSessions: 0,
      uptimeSec,
      features: [],
    },
    sessions: [],
  } as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <HostInfoPanel store={store} host={host} offline={false} />
    </TContext.Provider>,
  );
  const line = screen.queryByText((text) => /^(up for|no ar há) /.test(text));
  return line?.textContent ?? "";
}

describe("host-uptime-ui: the Information panel says how long the daemon has been up as a duration (#4600)", () => {
  test("en: three days read as hours", () => {
    expect(uptimeLine("en", 72 * HOUR)).toBe("up for 72 h");
  });

  test("pt-BR: three days read as hours", () => {
    expect(uptimeLine("pt-BR", 72 * HOUR)).toBe("no ar há 72 h");
  });

  test("en: a few seconds stay seconds", () => {
    expect(uptimeLine("en", 5)).toBe("up for 5 s");
  });
});
