import { afterEach, describe, expect, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { HostOfflineBanner } = await import("../../src/features/hosts/host-offline-banner.tsx");

afterEach(() => cleanup());

/**
 * Issue #5091: the banner's sentence carries the host's address. One long word of an address
 * (a MagicDNS name) has no break point, so the sentence needs a wrap rule or it leaves the banner at
 * 360 px. happy-dom has no layout: the rule is read from the classes, as the other wrap tests do.
 */
const LONG = `ws://${"orangepi-with-a-very-long-internal-name".repeat(3)}.tail1234.ts.net:7878/v1/ws`;
const RETRY = { kind: "refused", lastTryAt: 1_000, nextRetryAt: 6_000 };

const STATES = {
  refused: { status: "offline", retry: RETRY },
  "connecting for the first time": { status: "connecting", retry: null },
  "connecting after a failure": { status: "connecting", retry: RETRY },
} as const;

describe.each(["en", "pt-BR"] as const)("host-offline-wrap (%s)", (lang) => {
  test.each(Object.keys(STATES) as Array<keyof typeof STATES>)(
    "the sentence with a long address wraps inside the banner: %s",
    (state) => {
      const host = { id: "h", name: "pc", url: LONG, hostInfo: null, ...STATES[state] } as never;
      render(
        <TContext.Provider value={translator(lang)}>
          <HostOfflineBanner
            host={host}
            onReconnect={() => undefined}
            formatTime={() => ""}
            onCopy={async () => true}
          />
        </TContext.Provider>,
      );
      const banner = screen.queryByRole("region") as HTMLElement | null;
      const sentence = [...(banner?.querySelectorAll("p") ?? [])].find((p) =>
        p.textContent?.includes(LONG),
      );
      expect(sentence).not.toBeUndefined();
      expect(sentence?.className.includes("wrap-anywhere") ?? false).toBe(true);
    },
  );
});
