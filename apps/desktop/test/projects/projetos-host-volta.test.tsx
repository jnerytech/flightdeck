import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { seedHosts } from "../fixtures.ts";
import { settle, settleMaybe, stays } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ProjectsPage } = await import("../../src/features/projects/page.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const api = { id: "p1", name: "api", path: "/work/api", baseBranch: "main", projectKey: "k:api" };
const WORDS = {
  en: {
    failed: "Could not read this host's projects.",
    open: "Open the board of api",
    retry: "Try again",
    limit: "Parallel runs",
  },
  "pt-BR": {
    failed: "Não foi possível ler os projetos deste host.",
    open: "Abrir board de api",
    retry: "Tentar de novo",
    limit: "Execuções em paralelo",
  },
};

/** The Projects page of the host "alfa" in `language`; `answer` says what each read of the list gets. */
async function openPage(language: "en" | "pt-BR", answer: (read: number) => unknown) {
  let reads = 0;
  let link: { getState(): { hosts: Array<{ status: string }> } } | null = null;
  const host = await fakeHostStore(
    {
      // As the host's link does: a request is refused unless the host is online.
      "project.list": () => {
        if (link?.getState().hosts[0]?.status !== "online") return null;
        reads += 1;
        return answer(reads);
      },
    },
    { hostId: "h1", language, fallback: {} },
  );
  link = host.store;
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
  return { store: host.store, reads: () => reads };
}

/** The host drops or comes back: the store says so to every screen, as its link does. */
async function hostIs(
  store: Awaited<ReturnType<typeof openPage>>["store"],
  online: boolean,
  status?: "connecting" | "unauthorized" | "incompatible",
) {
  await act(async () => {
    seedHosts(store, [{ id: "h1", name: "alfa", online }]);
    if (status) (store.getState().hosts[0] as { status: string }).status = status;
    (store as unknown as { update(patch: object): void }).update({ hosts: store.getState().hosts });
  });
}

describe.each(["en", "pt-BR"] as const)(
  "host projects page: the host comes back (%s)",
  (language) => {
    const words = WORDS[language];
    const listed = () => screen.queryByRole("button", { name: words.open }) !== null;
    const failedShown = () => screen.queryByText(words.failed) !== null;

    test("a read that failed while it was offline is made again by itself", async () => {
      const { store, reads } = await openPage(language, (n) =>
        n === 1 ? null : { projects: [api], maxParallelRuns: 3 },
      );
      await settle(failedShown, 3000, "the refused read");
      await hostIs(store, false);
      await hostIs(store, false, "connecting");
      await hostIs(store, true);
      await settleMaybe(() => listed() && !failedShown(), 1500);
      expect(listed()).toBe(true);
      expect(failedShown()).toBe(false);
      expect(reads()).toBe(2);
    });

    test("a list read before the host dropped is read again when it is back", async () => {
      const { store, reads } = await openPage(language, () => ({
        projects: [api],
        maxParallelRuns: 3,
      }));
      await settle(listed, 3000, "the first read");
      await hostIs(store, false);
      await hostIs(store, false, "connecting");
      await hostIs(store, true);
      await settleMaybe(() => listed() && reads() === 2, 1500);
      expect(listed()).toBe(true);
      await stays(() => reads() === 2, 200, "one read, not two, when it is back");
    });

    const limitField = () => screen.getByLabelText(words.limit) as HTMLInputElement;
    const answerLimit = (n: number) => ({ projects: [api], maxParallelRuns: n === 1 ? 3 : 5 });

    test("a limit typed while the host was away is kept when the list is read again", async () => {
      const { store, reads } = await openPage(language, (n) => answerLimit(n));
      await settle(() => listed() && limitField().value === "3", 3000, "the first read");
      await act(async () => {
        fireEvent.change(limitField(), { target: { value: "7" } });
      });
      await hostIs(store, false);
      await hostIs(store, true);
      await settleMaybe(() => reads() === 2, 1500);
      expect(reads()).toBe(2);
      expect(limitField().value).toBe("7");
    });

    test("a limit nobody typed takes the host's new value when the list is read again", async () => {
      const { store, reads } = await openPage(language, (n) => answerLimit(n));
      await settle(() => listed() && limitField().value === "3", 3000, "the first read");
      await hostIs(store, false);
      await hostIs(store, true);
      await settleMaybe(() => reads() === 2 && limitField().value === "5", 1500);
      expect(limitField().value).toBe("5");
    });

    test("the focus on Try again goes to the page title when the read succeeds by itself", async () => {
      const { store } = await openPage(language, (n) =>
        n === 1 ? null : { projects: [api], maxParallelRuns: 3 },
      );
      await settle(
        () => screen.queryByRole("button", { name: words.retry }) !== null,
        3000,
        "the notice",
      );
      screen.getByRole("button", { name: words.retry }).focus();
      await hostIs(store, false);
      await hostIs(store, true);
      await settleMaybe(() => listed() && !failedShown(), 1500);
      const title = document.querySelector("[data-slot=page-title]");
      expect(title).not.toBeNull();
      expect(document.activeElement === title).toBe(true);
    });

    test("a host that was refused (unauthorized) and is online again is read again", async () => {
      const { store, reads } = await openPage(language, () => ({
        projects: [api],
        maxParallelRuns: 3,
      }));
      await settle(listed, 3000, "the first read");
      await hostIs(store, false, "unauthorized");
      await hostIs(store, true);
      await settleMaybe(() => reads() === 2, 1500);
      expect(reads()).toBe(2);
    });

    test("a host that goes connecting and offline again makes no read", async () => {
      const { store, reads } = await openPage(language, () => ({
        projects: [api],
        maxParallelRuns: 3,
      }));
      await settle(listed, 3000, "the first read");
      await hostIs(store, false, "connecting");
      await hostIs(store, false);
      await stays(() => reads() === 1, 300, "no read while it is offline");
    });
  },
);
