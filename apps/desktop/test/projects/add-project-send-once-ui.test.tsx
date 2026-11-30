import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe, stays } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { AddProject } = await import("../../src/features/projects/add-project.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

// Issue #5458: the Add project dialog did not submit on Enter and let a suggested folder be added
// twice while the host was still answering; the host Projects page form was fixed in #4930.
const ROOT = "/srv/git";
const FOLDER = `${ROOT}/clients/acme/storefront`;

const WORDS = {
  en: {
    field: "Project folder",
    suggested: "Folders of recent sessions",
    needed: "Pick or type a folder.",
  },
  "pt-BR": {
    field: "Pasta do projeto",
    suggested: "Pastas das sessões recentes",
    needed: "Escolha ou digite uma pasta.",
  },
} as const;

/** The dialog, open on a host with one suggested folder; `project.add` answers when `release` is called. */
function setup(language: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  const sent: string[] = [];
  let release: (value: unknown) => void = () => {};
  store.hostCommand = ((_host: string, _type: string, payload: { path: string }) => {
    sent.push(payload.path);
    return new Promise((resolve) => {
      release = () => resolve({ id: "p1", name: "storefront", path: payload.path });
    });
  }) as never;
  const real = store.getState();
  store.getState = () =>
    ({
      ...real,
      hosts: [
        {
          id: "h1",
          name: "alfa",
          sessions: [{ cwd: FOLDER, updatedAt: "2026-11-01T10:00:00Z" }],
          info: { allowedRoots: [ROOT] },
        },
      ],
      projects: {},
    }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <AddProject store={store} hostId="h1" bare onAdded={() => {}} />
    </TContext.Provider>,
  );
  return { sent, release: () => release(null) };
}

const type = async (label: string, value: string) => {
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

describe.each(["en", "pt-BR"] as const)("add-project-send-once-ui (%s)", (language) => {
  const words = WORDS[language];

  test("Enter in the folder field adds the typed folder once", async () => {
    const page = setup(language);
    await type(words.field, "/srv/git/api");
    await enter(words.field);
    expect(await settleMaybe(() => page.sent.length > 0, 1500)).toBe(true);
    expect(page.sent).toEqual(["/srv/git/api"]);
    await act(async () => page.release());
  });

  test("Enter with an empty folder sends nothing", async () => {
    const page = setup(language);
    await enter(words.field);
    await stays(() => page.sent.length === 0, 300, "no add without a folder");
  });

  test("a second Enter while the host is answering sends nothing", async () => {
    const page = setup(language);
    await type(words.field, "/srv/git/api");
    await enter(words.field);
    await enter(words.field);
    expect(await settleMaybe(() => page.sent.length > 0, 1500)).toBe(true);
    expect(page.sent).toEqual(["/srv/git/api"]);
    await act(async () => page.release());
  });

  test("a suggested folder pressed twice while the host is answering is added once", async () => {
    const page = setup(language);
    const row = screen.queryByRole("region", { name: words.suggested })?.querySelector("button");
    expect(row).not.toBeNull();
    await act(async () => {
      fireEvent.click(row as HTMLElement);
      fireEvent.click(row as HTMLElement);
    });
    expect(await settleMaybe(() => page.sent.length > 0, 1500)).toBe(true);
    expect(page.sent).toEqual([FOLDER]);
    await act(async () => page.release());
  });

  test("a suggested folder being added does not tell the person to pick a folder", async () => {
    const page = setup(language);
    const row = screen.queryByRole("region", { name: words.suggested })?.querySelector("button");
    expect(row).not.toBeNull();
    expect(screen.queryByText(words.needed) !== null).toBe(true);
    await act(async () => {
      fireEvent.click(row as HTMLElement);
    });
    expect(await settleMaybe(() => page.sent.length > 0, 1500)).toBe(true);
    expect(screen.queryByText(words.needed) !== null).toBe(false);
    await act(async () => page.release());
  });
});
