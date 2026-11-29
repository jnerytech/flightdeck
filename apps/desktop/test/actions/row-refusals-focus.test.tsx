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

/**
 * #4986, #4987: a refused Remove, Trust or Runs said nothing on the page (the banner's Try again threw
 * its answer away), and a removed action's row took the focus with it.
 */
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
const beta = { ...base, name: "beta", description: "Second", trusted: false };

const WORDS = {
  en: {
    remove: (n: string) => `Remove ${n}`,
    confirm: "Remove",
    runs: (n: string) => `Runs of ${n}`,
    trust: (n: string) => `Trust ${n}`,
    trustConfirm: "Trust",
    create: "New action",
  },
  "pt-BR": {
    remove: (n: string) => `Remover ${n}`,
    confirm: "Remover",
    runs: (n: string) => `Execuções de ${n}`,
    trust: (n: string) => `Confiar em ${n}`,
    trustConfirm: "Confiar",
    create: "Nova ação",
  },
} as const;

async function openActions(
  language: "en" | "pt-BR",
  handlers: Record<string, () => unknown>,
  list = [alpha, beta],
) {
  const host = await fakeHostStore(
    { "actions.list": () => ({ actions: list, errors: [] }), ...handlers },
    { hostId: "h1", language, fallback: {} },
  );
  host.store.i18n.start();
  render(<ActionsPage store={host.store} hostId="h1" projectId="p1" projectName="api" />);
  await settleMaybe(() => screen.queryByRole("listitem", { name: /alpha/ }) !== null, 3000);
  return host;
}

const press = (name: string) =>
  act(async () => {
    const button = screen.queryByRole("button", { name });
    expect(button).not.toBeNull();
    fireEvent.click(button as HTMLElement);
  });
const confirm = (label: string) =>
  act(async () => {
    const button = within(screen.queryByRole("alertdialog") as HTMLElement).queryByRole("button", {
      name: label,
    });
    expect(button).not.toBeNull();
    fireEvent.click(button as HTMLElement);
  });
const refusalShown = () =>
  screen.queryAllByRole("alert").some((a) => a.textContent?.includes("the host said no")); // NOSONAR: a boolean keeps the DOM out of a failure diff
const refuse = () => {
  throw new RequestError("internal", "the host said no");
};

describe.each(["en", "pt-BR"] as const)("an action row (%s)", (language) => {
  const w = WORDS[language];

  test("a refused Remove says why on the page and the row stays (#4986)", async () => {
    await openActions(language, { "actions.remove": refuse });
    await press(w.remove("alpha"));
    await confirm(w.confirm);
    await settleMaybe(refusalShown, 1500);
    expect(refusalShown()).toBe(true);
    expect(screen.queryByRole("listitem", { name: /alpha/ })).not.toBeNull();
  });

  test("a refused Trust says why on the page (#4986)", async () => {
    await openActions(language, { "actions.trust": refuse });
    await press(w.trust("beta"));
    await confirm(w.trustConfirm);
    await settleMaybe(refusalShown, 1500);
    expect(refusalShown()).toBe(true);
  });

  test("a refused Runs says why on the page (#4986)", async () => {
    await openActions(language, { "actions.runs": refuse });
    await press(w.runs("alpha"));
    await settleMaybe(refusalShown, 1500);
    expect(refusalShown()).toBe(true);
  });

  test("after a Remove the focus goes to the next action's first button (#4987)", async () => {
    await openActions(language, { "actions.remove": () => ({ actions: [beta], errors: [] }) });
    await press(w.remove("alpha"));
    await confirm(w.confirm);
    const row = () => screen.queryByRole("listitem", { name: /beta/ });
    const landed = () => row()?.querySelector("button") === document.activeElement;
    await settleMaybe(landed, 1500);
    expect(landed()).toBe(true);
  });

  test("after a Trust the focus stays in the row, whose Trust button is gone (#4987)", async () => {
    await openActions(language, { "actions.trust": () => ({ ...beta, trusted: true }) });
    await press(w.trust("beta"));
    await confirm(w.trustConfirm);
    const row = () => screen.queryByRole("listitem", { name: /beta/ });
    const landed = () => row()?.querySelector("button") === document.activeElement;
    await settleMaybe(landed, 1500);
    expect(landed()).toBe(true);
  });

  test("after the last action is removed the focus goes to New action (#4987)", async () => {
    await openActions(language, { "actions.remove": () => ({ actions: [], errors: [] }) }, [alpha]);
    await press(w.remove("alpha"));
    await confirm(w.confirm);
    const landed = () => {
      const active = document.activeElement as HTMLElement | null;
      return active?.tagName === "BUTTON" && active.textContent === w.create;
    };
    await settleMaybe(landed, 1500);
    expect(landed()).toBe(true);
  });
});
