import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ActionsPage } = await import("../../src/features/actions/page.tsx");
const { RequestError } = await import("../../src/features/hosts/host-connection.ts");

setDefaultTimeout(30_000);
afterEach(cleanup);

/** #4998: the reason a Remove, Trust or Runs was refused stays above the list after the next press. */
const base = {
  source: "app",
  projectId: "p1",
  host: null,
  ssh: null,
  run: ["./go.sh"],
  cwd: null,
  env: {},
  params: {},
  timeoutS: 60,
  approval: "ask",
  tags: [],
  secrets: { values: [], files: [] },
  changed: [],
  hash: "h",
};
const alpha = { ...base, name: "alpha", description: "First", trusted: true };
const beta = { ...base, name: "beta", description: "Second", trusted: true };

const WORDS = {
  en: { runs: (n: string) => `Runs of ${n}`, edit: (n: string) => `Edit ${n}`, save: "Save" },
  "pt-BR": {
    runs: (n: string) => `Execuções de ${n}`,
    edit: (n: string) => `Editar ${n}`,
    save: "Salvar",
  },
} as const;

const refusalShown = () =>
  screen.queryAllByRole("alert").some((a) => a.textContent?.includes("the host said no")); // NOSONAR: a boolean keeps the DOM out of a failure diff

async function openWithRefusedRuns(language: "en" | "pt-BR") {
  const host = await fakeHostStore(
    {
      "actions.list": () => ({ actions: [alpha, beta], errors: [] }),
      "actions.runs": () => {
        throw new RequestError("internal", "the host said no");
      },
      "actions.save": () => alpha,
    },
    { hostId: "h1", language, fallback: {} },
  );
  host.store.i18n.start();
  render(<ActionsPage store={host.store} hostId="h1" projectId="p1" projectName="api" />);
  await settleMaybe(() => screen.queryByRole("listitem", { name: /alpha/ }) !== null, 3000);
  const press = (name: string, scope?: HTMLElement) =>
    act(async () => {
      const button = (scope ? within(scope) : screen).queryByRole("button", { name });
      expect(button).not.toBeNull();
      fireEvent.click(button as HTMLElement);
    });
  await press(WORDS[language].runs("alpha"));
  await settleMaybe(refusalShown, 1500);
  expect(refusalShown()).toBe(true);
  return { host, press };
}

describe.each(["en", "pt-BR"] as const)("the refusal notice of an action row (%s)", (language) => {
  const w = WORDS[language];

  test("a save clears the reason of the refusal before it", async () => {
    const { press } = await openWithRefusedRuns(language);
    await press(w.edit("alpha"));
    await press(w.save, screen.queryByRole("dialog") as HTMLElement);
    await settleMaybe(() => screen.queryByRole("dialog") === null && !refusalShown(), 1500);
    expect({ closed: screen.queryByRole("dialog") === null, stale: refusalShown() }).toEqual({
      closed: true,
      stale: false,
    });
  });
});

test("a new read of the list clears the reason of the refusal before it", async () => {
  const { host } = await openWithRefusedRuns("en");
  await act(async () => {
    await host.store.i18n.setLang("pt-BR");
  });
  await settleMaybe(() => !refusalShown(), 1500);
  expect(refusalShown()).toBe(false);
});
