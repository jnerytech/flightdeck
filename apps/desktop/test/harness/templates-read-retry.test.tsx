import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";
import {
  act,
  cleanup,
  FEATURES,
  fireEvent,
  listing,
  render,
  screen,
  setup,
} from "./setup-ui-setup.tsx";

// The set-up helper registers the DOM before the imports below.
const { AppStore } = await import("../../src/lib/app-store.ts");
const { HarnessTemplatesSection } = await import(
  "../../src/features/harness/templates-section.tsx"
);
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

/**
 * #5052: the banner's Try again re-sends a command and drops its answer. The templates section has its own Try again
 * (it moves the focus to a row), so a refused `harness.templates.list` must not raise the banner's, and neither must
 * the same read of the set-up dialog.
 */
describe("harness templates: the list read does not raise the banner retry", () => {
  test("the section's first read and its Try again send harness.templates.list with the banner retry off", async () => {
    const store = new AppStore(memoryPlatform(false, "en").platform, { baseDelayMs: 600_000 });
    await store.i18n.setLang("en");
    const options: unknown[] = [];
    store.hostCommand = (async (_host: string, type: string, _payload: unknown, opts?: unknown) => {
      if (type !== "harness.templates.list") return null;
      options.push(opts);
      return options.length === 1 ? null : { templates: [] };
    }) as never;
    render(
      <TContext.Provider value={store.i18n.t}>
        <HarnessTemplatesSection store={store} hostId="h1" />
      </TContext.Provider>,
    );
    expect(
      await settleMaybe(() => screen.queryByRole("button", { name: "Try again" }) !== null),
    ).toBe(true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    expect(await settleMaybe(() => options.length === 2, 3000)).toBe(true);
    expect(options).toEqual([{ retry: false }, { retry: false }]);
  });

  test("the set-up dialog's read sends harness.templates.list with the banner retry off", async () => {
    const { view, listOptions } = setup({ features: [...FEATURES, "harnessTemplates"] });
    render(view);
    await listing();
    expect(await settleMaybe(() => listOptions.length >= 1, 3000)).toBe(true);
    expect(listOptions[0]).toEqual({ retry: false });
  });
});
