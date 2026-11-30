import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, render } = await import("@testing-library/react");
const { ActionsPage } = await import("../../src/features/actions/page.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const EMPTY = { en: "No actions in this project", "pt-BR": "Nenhuma ação neste projeto" };

/**
 * #5465: the empty text mounted already filled after the load, so a screen reader heard Loading
 * and then nothing. The page keeps one `output` that is in it empty and fills it.
 */
async function openActions(language: "en" | "pt-BR", held: Promise<void>) {
  const host = await fakeHostStore(
    {
      "actions.list": async () => {
        await held;
        return { actions: [], errors: [] };
      },
    },
    { hostId: "h1", language, fallback: {} },
  );
  host.store.i18n.start();
  render(<ActionsPage store={host.store} hostId="h1" projectId="p1" projectName="api" />);
}

const empty = () => document.querySelector("[data-slot='actions-empty']");

describe.each(["en", "pt-BR"] as const)("actions empty list status (%s)", (language) => {
  test("an empty output is in the page before the host answers, and says the list is empty after", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openActions(language, held);
    const before = [empty()?.tagName, empty()?.textContent];
    await act(async () => {
      release();
    });
    await settleMaybe(() => empty()?.textContent?.includes(EMPTY[language]) === true, 3000);
    expect({ before, said: empty()?.textContent?.includes(EMPTY[language]) }).toEqual({
      before: ["OUTPUT", ""],
      said: true,
    });
  });
});
