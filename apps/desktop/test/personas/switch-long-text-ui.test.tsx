import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { PersonaSwitch } = await import("../../src/features/personas/persona-switch.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);

/**
 * The trigger reads "Persona: <name>" and a name can be long. The shared button never wraps its
 * text, so on a 360 px window it must be allowed to: happy-dom has no layout, so the test reads
 * the classes that let it (#5120).
 */
const LONG = "A persona whose given name is a very long one indeed, over sixty characters";
const BREAKS = /(?:^|\s)(?:wrap-anywhere|break-words|break-all)(?:\s|$)/;
const WRAPS = /(?:^|\s)whitespace-normal(?:\s|$)/;

describe.each(["en", "pt-BR"] as const)("persona-switch-long-text-ui (%s)", (language) => {
  test("the trigger lets a long persona name wrap inside its column", () => {
    const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
    store.i18n.start();
    seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["personas"] }]);
    render(
      <TContext.Provider value={store.i18n.t}>
        <PersonaSwitch
          store={store}
          hostId="h1"
          target={{ sessionId: "s1" }}
          current={{ id: "long", name: LONG } as never}
        />
      </TContext.Provider>,
    );
    const trigger = screen.queryByRole("button", { name: new RegExp(LONG) });
    expect(trigger).not.toBeNull();
    const cls = trigger?.getAttribute("class") ?? "";
    expect({
      wraps: WRAPS.test(cls),
      breaks: BREAKS.test(cls),
      shrinks: cls.includes("min-w-0"),
    }).toEqual({
      wraps: true,
      breaks: true,
      shrinks: true,
    });
  });
});
