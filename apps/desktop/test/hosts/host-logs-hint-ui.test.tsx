import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { HostLogs } = await import("../../src/features/hosts/host-logs.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const LONG =
  "C:\\Users\\someone-with-a-long-name\\AppData\\Roaming\\Flightdeck\\logs\\flightdeckd.log";

describe("host-logs-hint-ui: the hint that names the host's log file fits a narrow panel (#4601)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: a long log path may break where it must`, () => {
      const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
      store.i18n.start();
      const host = {
        id: "h1",
        name: "pc",
        status: "online",
        hostInfo: { daemonVersion: "x", features: ["logs"], logPath: LONG },
        sessions: [],
      } as never;
      render(
        <TContext.Provider value={store.i18n.t}>
          <HostLogs store={store} host={host} />
        </TContext.Provider>,
      );
      const hint = screen.queryByText((text) => text.includes(LONG));
      expect(hint !== null).toBe(true);
      // `wrap-anywhere`, not `break-words`: a long word would keep its whole width as the minimum.
      expect(hint?.className.includes("wrap-anywhere") ?? false).toBe(true);
    });
  }
});
