import { afterEach, describe, expect, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { HostOfflineBanner } = await import("../../src/features/hosts/host-offline-banner.tsx");

afterEach(() => cleanup());

/**
 * Issue #5338: a Pair again refusal carries the host's own words, and one long word of them (a path
 * or an address) has no break point, so the line needs a wrap rule or it leaves the banner at 360 px.
 * happy-dom has no layout: the rule is read from the classes, as the other wrap tests do.
 */
const LONG = `refused for ws://${"orangepi-with-a-very-long-internal-name".repeat(3)}.tail1234.ts.net:7878/v1/ws`;
const REFUSED = {
  id: "h",
  name: "pc",
  url: "ws://10.0.0.5:7878/v1/ws",
  status: "unauthorized",
  retry: null,
  hostInfo: null,
} as never;

describe.each(["en", "pt-BR"] as const)("host-offline-pair-wrap (%s)", (lang) => {
  test("a refusal with a long word wraps inside the banner", async () => {
    render(
      <TContext.Provider value={translator(lang)}>
        <HostOfflineBanner
          host={REFUSED}
          onReconnect={() => undefined}
          formatTime={() => ""}
          onCopy={async () => true}
          onPairAgain={async () => LONG}
        />
      </TContext.Provider>,
    );
    const t = translator(lang);
    const field = screen.queryByLabelText(t("hostOffline.pairLabel")) as HTMLElement | null;
    expect(field).not.toBeNull();
    await act(async () => {
      fireEvent.change(field as HTMLElement, { target: { value: "tok" } });
    });
    await act(async () => {
      fireEvent.click(
        screen.queryByRole("button", { name: t("hostOffline.pairAgain") }) as HTMLElement,
      );
    });
    const said = screen.queryByRole("alert");
    expect(said?.textContent).toBe(LONG);
    expect((said?.className ?? "").split(" ").includes("wrap-anywhere")).toBe(true);
  });
});
