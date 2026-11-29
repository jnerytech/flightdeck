import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TeamsPage } = await import("../../src/features/teams/page.tsx");
const { TooltipProvider } = await import("../../src/components/ui/tooltip.tsx");
const { RequestError } = await import("../../src/features/hosts/host-connection.ts");

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: {
    pause: "Pause login",
    addWorker: "Add worker to login",
    persona: "Persona of the new worker of login (optional)",
    addTo: "Add to login",
    cancel: "Cancel",
    model: "Model of the new worker of login",
    effort: "Effort of the new worker of login",
    permission: "Permissions of the new worker of login",
    bypassConfirm: "Add without permission prompts",
    notDone: "Not done:",
  },
  "pt-BR": {
    pause: "Pausar login",
    addWorker: "Adicionar executora a login",
    persona: "Persona da nova executora de login (opcional)",
    addTo: "Adicionar a login",
    cancel: "Cancelar",
    model: "Modelo da nova executora de login",
    effort: "Esforço da nova executora de login",
    permission: "Permissões da nova executora de login",
    bypassConfirm: "Adicionar sem pedidos de permissão",
    notDone: "Não foi feito:",
  },
};

/** What a person chooses for a new worker: each select, by its value. */
const CHOICES = { model: "sonnet", effort: "high", permission: "plan" } as const;

/** #4617: the host refuses every Add worker and keeps the payloads it was sent. */
async function openRefusingTeam(language: "en" | "pt-BR") {
  const sent: unknown[] = [];
  const team = {
    id: "t1",
    name: "login",
    projectId: "p1",
    goal: "ship it",
    coordinator: "coord",
    checks: [],
    state: "active",
    pausedBy: null,
    instructionsVersion: "1",
    createdAt: "2026-11-13T00:00:00Z",
    members: [],
  };
  const host = await fakeHostStore(
    {
      "teams.list": () => ({ teams: [team] }),
      "teams.update": (payload: { addMember?: unknown }) => {
        sent.push(payload.addMember);
        throw new RequestError("invalid", "the team has a worker at work");
      },
      "personas.list": () => ({ personas: [] }),
    },
    {
      hostId: "h1",
      features: ["teams", "teams.permissions", "teams.effort"],
      language,
      fallback: null,
    },
  );
  host.store.i18n.start();
  host.store.projectList.load = async () => null;
  // The host's own switch for Bypass: without it the form offers no such mode.
  const first = host.store.getState().hosts[0];
  (host.store as unknown as { update(patch: object): void }).update({
    hosts: [{ ...first, hostInfo: { ...first?.hostInfo, allowBypassPermissions: true } }],
  });
  render(
    <TooltipProvider>
      <TeamsPage store={host.store} go={() => {}} />
    </TooltipProvider>,
  );
  const words = WORDS[language];
  await settleMaybe(() => screen.queryByRole("button", { name: words.pause }) !== null, 3000);
  return { words, sent };
}

const click = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
const choose = (label: string, value: string) =>
  act(async () => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  });
const chosenIn = (label: string) => (screen.getByLabelText(label) as HTMLSelectElement).value;
const said = (text: string) =>
  screen.queryAllByRole("alert").some((el) => el.textContent?.includes(text));
const focusedName = () => document.activeElement?.getAttribute("aria-label") ?? "";

describe.each(["en", "pt-BR"] as const)("the Add worker form after a refusal (%s)", (language) => {
  /** Fills the form with the choices and presses Add; the host refuses and the form is closed again. */
  const addRefused = async (
    words: (typeof WORDS)["en"],
    permission: string = CHOICES.permission,
  ) => {
    await click(words.addWorker);
    await choose(words.model, CHOICES.model);
    await choose(words.effort, CHOICES.effort);
    await choose(words.permission, permission);
    await click(words.addTo);
  };

  test("the model, effort and permission chosen are in the form when it opens again", async () => {
    const { words } = await openRefusingTeam(language);
    await addRefused(words);
    await settleMaybe(() => said(words.notDone) && focusedName() === words.addWorker, 3000);
    await click(words.addWorker);
    expect(
      [chosenIn(words.model), chosenIn(words.effort), chosenIn(words.permission)],
      "the refusal threw away what the person chose for the new worker",
    ).toEqual([CHOICES.model, CHOICES.effort, CHOICES.permission]);
  });

  test("pressing Add again sends the same worker as the refused try", async () => {
    const { words, sent } = await openRefusingTeam(language);
    await addRefused(words);
    await settleMaybe(() => said(words.notDone) && focusedName() === words.addWorker, 3000);
    await click(words.addWorker);
    await click(words.addTo);
    await settleMaybe(() => sent.length === 2, 3000);
    expect(
      sent.length === 2 && JSON.stringify(sent[1]) === JSON.stringify(sent[0]),
      `the host got ${JSON.stringify(sent)}`,
    ).toBe(true);
  });

  test("a Bypass worker refused after the confirm keeps Bypass and is asked about again", async () => {
    const { words, sent } = await openRefusingTeam(language);
    await addRefused(words, "bypassPermissions");
    await click(words.bypassConfirm); // the alert dialog's button
    await settleMaybe(() => said(words.notDone) && focusedName() === words.addWorker, 3000);
    await click(words.addWorker);
    const kept = chosenIn(words.permission);
    await click(words.addTo);
    expect(
      [kept, screen.queryByRole("alertdialog") !== null, sent.length],
      "Bypass was lost, or the host got the worker without the person's yes",
    ).toEqual(["bypassPermissions", true, 1]);
  });

  test("Cancel after a refusal drops what was chosen", async () => {
    const { words } = await openRefusingTeam(language);
    await addRefused(words);
    await settleMaybe(() => said(words.notDone) && focusedName() === words.addWorker, 3000);
    await click(words.addWorker);
    await click(words.cancel);
    await click(words.addWorker);
    expect(
      [chosenIn(words.model), chosenIn(words.effort), chosenIn(words.permission)],
      "Cancel left the refused choices in the next form",
    ).toEqual(["", "", ""]);
  });
});

describe.each(["en", "pt-BR"] as const)("the Add worker form's focus (%s, #4838)", (language) => {
  test("Add worker puts the focus in the form's first control", async () => {
    const { words } = await openRefusingTeam(language);
    await click(words.addWorker);
    const first = () => screen.queryByLabelText(words.persona);
    await settleMaybe(() => first() !== null && document.activeElement === first(), 1500);
    expect(
      document.activeElement === first(),
      `the focus is on ${document.activeElement?.tagName} ${focusedName()}`,
    ).toBe(true);
  });

  test("Cancel puts the focus back on Add worker, not on the page body", async () => {
    const { words } = await openRefusingTeam(language);
    await click(words.addWorker);
    await click(words.cancel);
    const opener = () => screen.queryByRole("button", { name: words.addWorker });
    await settleMaybe(() => opener() !== null && document.activeElement === opener(), 1500);
    expect(
      opener() !== null && document.activeElement === opener(),
      `the focus is on ${document.activeElement?.tagName} ${focusedName()}`,
    ).toBe(true);
  });
});
