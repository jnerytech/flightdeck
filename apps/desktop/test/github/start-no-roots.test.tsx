import { afterEach, describe, expect, test } from "bun:test";
import { en } from "../../src/i18n/en.ts";
import { ptBR } from "../../src/i18n/pt-BR.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { StartFromGithub } = await import("../../src/features/projects/start-from-github.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { memoryPlatform } = await import("../fixtures.ts");
const { AppStore } = await import("../../src/lib/app-store.ts");

afterEach(cleanup);

const REPO = { name: "octocat/app", description: "", private: false, url: "u", updatedAt: "x" };

// #5068: a host that allows no folder says so, in place of an empty list and a wrong reason on Start.
describe("Start from GitHub on a host with no allowed folder (#5068)", () => {
  for (const [lang, d] of [
    ["en", en],
    ["pt-BR", ptBR],
  ] as const) {
    test(`${lang}: the dialog says no folder is allowed, and offers no empty folder list`, async () => {
      const app = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
      app.i18n.start();
      const store = {
        getState: () => ({ hosts: [{ id: "h", info: { allowedRoots: [] } }] }),
        router: { push: () => {} },
        i18n: app.i18n,
        hostRequest: async (_host: string, type: string) =>
          type === "github.repos"
            ? { ok: true, data: { repos: [REPO] } }
            : { ok: true, data: { issues: [] } },
      };
      render(
        <TContext.Provider value={app.i18n.t}>
          <StartFromGithub store={store as never} hostId="h" onStarted={() => {}} />
        </TContext.Provider>,
      );
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: d.githubStart.open }));
      });
      expect(
        await settleMaybe(() => screen.queryByRole("radio", { name: /octocat\/app/ }) !== null),
      ).toBe(true);
      await act(async () => {
        fireEvent.click(screen.getByRole("radio", { name: /octocat\/app/ }));
      });
      expect(screen.queryByText(d.githubStart.noRoots)).not.toBeNull();
      expect(screen.queryByRole("combobox", { name: d.githubStart.folder }) === null).toBe(true);
      const start = screen.queryByRole("button", { name: d.githubStart.start });
      expect(start).not.toBeNull();
      expect((start as HTMLButtonElement).disabled).toBe(true);
      // The button says why it is off to a screen reader too, not only the note next to it.
      const reason = (start?.getAttribute("aria-describedby") ?? "")
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ");
      expect(reason).toContain(d.githubStart.noRoots);
    });
  }
});
