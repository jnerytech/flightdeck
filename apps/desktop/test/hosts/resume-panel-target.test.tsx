import { afterEach, describe, expect, test } from "bun:test";
import { FEATURE_RESUME_OFFER } from "@flightdeck/protocol";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { cleanup, render } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { ResumePanel } = await import("../../src/features/hosts/resume-panel.tsx");

afterEach(cleanup);

describe.each([
  ["en", "Resume automatically after a restart"],
  ["pt-BR", "Retomar sozinho depois de um reinício"],
] as const)("the host's resume setting (%s)", (lang, label) => {
  test("the switch is a 24 px target: it carries the shared hit-switch class (#5406)", () => {
    const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
    store.i18n.start();
    const host = {
      id: "h1",
      name: "pc",
      hostInfo: { features: [FEATURE_RESUME_OFFER] },
    } as never;
    const { queryByRole } = render(
      <TContext.Provider value={store.i18n.t}>
        <ResumePanel store={store} host={host} />
      </TContext.Provider>,
    );
    const auto = queryByRole("switch", { name: label });
    expect({ found: auto !== null, target: auto?.classList.contains("hit-switch") }).toEqual({
      found: true,
      target: true,
    });
  });
});
