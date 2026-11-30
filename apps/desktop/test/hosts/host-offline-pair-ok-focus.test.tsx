import { afterEach, describe, expect, test } from "bun:test";
import { useState } from "react";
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
 * Issue #5090: a Pair again that works moves the host from refused to connecting, which takes the
 * token form off the page. The focus must land on the banner's heading, not fall to the page body.
 */
const HOST = {
  id: "h",
  name: "pc",
  url: "ws://10.0.0.5:7878/v1/ws",
  status: "unauthorized",
  retry: null,
  hostInfo: null,
} as never;
const CONNECTING = { ...(HOST as object), status: "connecting" } as never;

/** The banner of a host that turns to connecting once the try works, as the roster does. */
function Page(props: Readonly<{ answer: string | null; gate?: Promise<void> }>) {
  const [host, setHost] = useState(HOST);
  return (
    <>
      <button type="button">Elsewhere</button>
      <HostOfflineBanner
        host={host}
        onReconnect={() => undefined}
        formatTime={() => ""}
        onCopy={async () => true}
        onPairAgain={async () => {
          await props.gate;
          if (props.answer === null) setHost(CONNECTING);
          return props.answer;
        }}
      />
    </>
  );
}

describe.each(["en", "pt-BR"] as const)("host-offline-pair-ok-focus (%s)", (lang) => {
  const t = translator(lang);
  const open = async (answer: string | null, gate?: Promise<void>) => {
    render(
      <TContext.Provider value={t}>
        <Page answer={answer} gate={gate} />
      </TContext.Provider>,
    );
    const field = screen.queryByLabelText(t("hostOffline.pairLabel")) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(field, { target: { value: "tok-1" } });
    });
    return field;
  };
  const press = async () => {
    const button = screen.queryByRole("button", {
      name: t("hostOffline.pairAgain"),
    }) as HTMLElement;
    await act(async () => {
      button.focus();
      fireEvent.click(button);
    });
  };

  test("a try that works, with the focus on Pair again, puts the focus on the banner's heading", async () => {
    await open(null);
    await press();
    const heading = screen.queryByRole("heading", { name: t("hostOffline.connecting") });
    expect(heading).not.toBeNull();
    expect(document.activeElement === heading).toBe(true);
  });

  test("a try that works does not take the focus from a control the person moved to meanwhile", async () => {
    // The host's answer is held until the person has moved on, so the order is fixed.
    let answer = () => {};
    await open(null, new Promise<void>((resolve) => (answer = resolve)));
    const elsewhere = screen.queryByRole("button", { name: "Elsewhere" }) as HTMLElement;
    const button = screen.queryByRole("button", {
      name: t("hostOffline.pairAgain"),
    }) as HTMLElement;
    await act(async () => {
      button.focus();
      fireEvent.click(button);
    });
    elsewhere.focus();
    await act(async () => answer());
    expect(document.activeElement === elsewhere).toBe(true);
  });

  test("a refused try still puts the focus back on the token field", async () => {
    const field = await open("refused");
    await press();
    expect(document.activeElement === field).toBe(true);
  });
});
