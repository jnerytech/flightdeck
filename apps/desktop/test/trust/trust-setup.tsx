import type { ProjectLoad, ProjectTrustState } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const testingLibrary = await import("@testing-library/react");
const { render } = testingLibrary;
export const { act, cleanup, fireEvent, within } = testingLibrary;
export const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { ProjectPage } = await import("../../src/features/projects/project.tsx");

const LOAD: ProjectLoad = {
  path: "/work/api",
  hooks: [{ event: "SessionStart", file: ".claude/settings.json", commands: ["./setup.sh"] }],
  mcpServers: [],
  envKeys: [],
  allowRules: [],
  defaultMode: null,
  agents: [],
  skills: [],
  commands: [],
  claudeMd: false,
  executables: [],
  redirects: [],
  plugins: [],
  otherKeys: [],
  extras: [],
  unreadable: [],
  omitted: { hooks: 0, mcpServers: 0, allowRules: 0, envKeys: 0 },
};

export const WORDS = {
  en: { trust: "Trust this project", revoke: "Revoke trust" },
  "pt-BR": { trust: "Confiar neste projeto", revoke: "Revogar a confiança" },
} as const;

/** The project page of `/work/api` on a host that announces projectTrust; `hold` delays the host's answer to `project.trust.set`. */
export function mountProject(options: {
  language: "en" | "pt-BR";
  state?: ProjectTrustState;
  hold?: Promise<void>;
}) {
  const store = new AppStore(memoryPlatform(false, options.language).platform, {
    baseDelayMs: 600_000,
  });
  store.i18n.start();
  store.projectList.load = (async () => []) as never;
  store.sessionLists.refresh = (async () => {}) as never;
  let state: ProjectTrustState = options.state ?? { path: "/work/api", trusted: false, via: null };
  store.hostCommand = (async (_host: string, type: string, payload: unknown) => {
    if (type === "project.trust.state") return { items: [state] };
    if (type === "project.trust.inspect") return LOAD;
    if (type === "project.trust.set") {
      await options.hold;
      const { trusted, path } = payload as { trusted: boolean; path: string };
      state = trusted ? { path, trusted: true, via: path } : { path, trusted: false, via: null };
      return state;
    }
    return null;
  }) as never;
  const appState = {
    ...store.getState(),
    hosts: [
      {
        id: "h1",
        name: "alfa",
        status: "online",
        hostInfo: { daemonVersion: "x", features: ["projectTrust"] },
        sessions: [],
      },
    ],
    projects: { h1: [{ id: "p1", name: "api", path: "/work/api", baseBranch: "main" }] },
  } as never as ReturnType<typeof store.getState>;
  render(<ProjectPage store={store} state={appState} hostId="h1" projectId="p1" go={() => {}} />);
  return store;
}

export const ready = (name: string) =>
  settle(() => screen.queryByRole("button", { name }) !== null, 5000, `the "${name}" button`);
