import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { seedHosts } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ProjectsPage } = await import("../../src/features/projects/page.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const api = { id: "p1", name: "api", path: "/work/api", baseBranch: "main", projectKey: "k:api" };
const SAID = {
  en: "alfa is offline. Any projects shown are the last read; registering, editing and saving the limit need it back.",
  "pt-BR":
    "alfa está offline. Os projetos mostrados, se houver, são a última leitura; cadastrar, editar e salvar o limite precisam dele de volta.",
};
const OPEN_BOARD = { en: "Open the board of api", "pt-BR": "Abrir board de api" };

/** The Projects page of the host "alfa" with its list loaded, in `language`. */
async function openPage(language: "en" | "pt-BR") {
  const host = await fakeHostStore(
    { "project.list": () => ({ projects: [api], maxParallelRuns: 3 }) },
    { hostId: "h1", language, fallback: {} },
  );
  host.store.i18n.start();
  render(
    <TContext.Provider value={host.store.i18n.t}>
      <ProjectsPage
        store={host.store}
        hostId="h1"
        hostName="alfa"
        onOpenBoard={() => {}}
        onOpenWorkflows={() => {}}
        automations={false}
        onOpenAutomations={() => {}}
        actions={false}
        onOpenActions={() => {}}
        rules={false}
        agent={false}
        onOpenAgent={() => {}}
      />
    </TContext.Provider>,
  );
  await settle(
    () => screen.queryByRole("button", { name: OPEN_BOARD[language] }) !== null,
    3000,
    "the loaded list",
  );
  return host.store;
}

/** The host drops or comes back: the store says so to every screen, as its link does. */
async function hostIs(
  store: Awaited<ReturnType<typeof openPage>>,
  online: boolean,
  status?: "connecting" | "unauthorized" | "incompatible",
) {
  await act(async () => {
    seedHosts(store, [{ id: "h1", name: "alfa", online }]);
    if (status) (store.getState().hosts[0] as { status: string }).status = status;
    (store as unknown as { update(patch: object): void }).update({ hosts: store.getState().hosts });
  });
}

describe("host projects page: an offline host", () => {
  for (const language of ["en", "pt-BR"] as const) {
    test(`a status names the host while it is offline and goes when it is back, in ${language}`, async () => {
      const store = await openPage(language);
      expect(screen.queryByText(SAID[language]) === null).toBe(true);
      await hostIs(store, false);
      expect(screen.queryByText(SAID[language]) !== null).toBe(true);
      await hostIs(store, true);
      expect(screen.queryByText(SAID[language]) === null).toBe(true);
    });
  }

  for (const status of ["connecting", "unauthorized", "incompatible"] as const) {
    test(`a host that is ${status} is not said to be offline`, async () => {
      const store = await openPage("en");
      await hostIs(store, false, status);
      expect(screen.queryByText(SAID.en) === null).toBe(true);
    });
  }
});
