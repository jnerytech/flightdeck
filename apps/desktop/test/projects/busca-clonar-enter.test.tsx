import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settle, settleMaybe, stays } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { FindProjects } = await import("../../src/features/projects/find-projects.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const added = {
  id: "p9",
  name: "repo",
  path: "/work/repo",
  baseBranch: "main",
  projectKey: "k:repo",
};
const WORDS = {
  en: { open: "Find my projects", url: "Repository address", clone: "Clone" },
  "pt-BR": { open: "Achar meus projetos", url: "Endereço do repositório", clone: "Clonar" },
};

/** The dialog of "Find my projects" on a host whose allowed folder is /work; `clone` answers a clone. */
async function openDialog(language: "en" | "pt-BR", clone: () => unknown) {
  const host = await fakeHostStore(
    { "projects.clone": clone, "project.add": () => added },
    { hostId: "h1", language, fallback: {} },
  );
  host.store.i18n.start();
  (host.store.getState().hosts[0] as { info?: unknown }).info = { allowedRoots: ["/work"] };
  let onAdded = 0;
  render(
    <TContext.Provider value={host.store.i18n.t}>
      <FindProjects store={host.store} hostId="h1" onAdded={() => onAdded++} />
    </TContext.Provider>,
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: WORDS[language].open }));
  });
  const asked = (type: string) => host.calls.filter((c) => c.type === type);
  return { asked, added: () => onAdded };
}

const typeUrl = async (label: string, value: string) => {
  await act(async () => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  });
};
/** What Enter in a field does in a browser: submits the form around it. */
const enter = async (label: string) => {
  const form = screen.queryByLabelText(label)?.closest("form") ?? null;
  expect(form).not.toBeNull();
  await act(async () => {
    fireEvent.submit(form as HTMLFormElement);
  });
};

describe.each(["en", "pt-BR"] as const)("find my projects: clone by Enter (%s)", (language) => {
  const words = WORDS[language];

  test("Enter in the address field clones the repository and registers it", async () => {
    const page = await openDialog(language, () => ({ path: "/work/repo" }));
    await typeUrl(words.url, "https://github.com/o/repo.git");
    await enter(words.url);
    await settleMaybe(() => page.asked("project.add").length === 1, 1500);
    expect(page.asked("projects.clone").map((c) => c.payload)).toEqual([
      { url: "https://github.com/o/repo.git", root: "/work" },
    ]);
    expect(page.asked("project.add").length).toBe(1);
    expect(page.added()).toBe(1);
  });

  test("Enter with no address sends nothing", async () => {
    const page = await openDialog(language, () => ({ path: "/work/repo" }));
    await enter(words.url);
    await stays(
      () => page.asked("projects.clone").length === 0,
      300,
      "no clone without an address",
    );
  });

  test("a second Enter while the clone runs sends nothing", async () => {
    let release: (value: unknown) => void = () => {};
    const page = await openDialog(language, () => new Promise((resolve) => (release = resolve)));
    await typeUrl(words.url, "https://github.com/o/repo.git");
    await enter(words.url);
    await enter(words.url);
    await settle(() => page.asked("projects.clone").length >= 1, 1500, "the clone");
    expect(page.asked("projects.clone").length).toBe(1);
    await act(async () => release({ path: "/work/repo" }));
  });
});
