import type { ResourcesSnapshot } from "@flightdeck/protocol";
import { memoryPlatform } from "../fixtures.ts";

const { AppStore } = await import("../../src/lib/app-store.ts");
const { HostResources } = await import("../../src/features/hosts/host-resources.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

const MB = 1024 * 1024;
const GB = 1024 * MB;

/** What a measured host answers: memory, one session and one leftover process. */
export const snapshot: ResourcesSnapshot = {
  at: "2026-11-05T12:00:00.000Z",
  memory: { totalBytes: 8 * GB, freeBytes: 3 * GB },
  disk: { totalBytes: 100 * GB, freeBytes: 40 * GB },
  loadPercent: 35,
  measured: true,
  reason: null,
  rows: [
    {
      kind: "session",
      id: "s1",
      name: "Fix login",
      cwd: "/work/api",
      rssBytes: 300 * MB,
      cpuPercent: 12.5,
      processes: 3,
      names: ["claude", "bash"],
    },
  ],
  orphans: [{ pid: 4242, name: "claude", rssBytes: 120 * MB, ageSec: 7200, startTicks: 777 }],
};

/** What the host does with a `resources.get`: an answer, a refusal (a thrown error) or never. */
type Answer = () => Promise<unknown>;

/** The Resources panel of the online host `h1` (or `status`), reading every `everyMs` through `get`. */
export function panelOver(
  language: "en" | "pt-BR",
  get: Answer,
  status: "online" | "offline" = "online",
  everyMs = 20,
) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  const asked: string[] = [];
  (store as unknown as { dispatch: unknown }).dispatch = (async (_host: string, type: string) => {
    asked.push(type);
    return type === "resources.get" ? get() : {};
  }) as never;
  const host = (state: string) =>
    ({
      id: "h1",
      name: "pc",
      status: state,
      hostInfo: { daemonVersion: "x", features: ["resources"] },
      sessions: [],
    }) as never;
  const view = (state: string = status) => (
    <TContext.Provider value={store.i18n.t}>
      <HostResources store={store} host={host(state)} everyMs={everyMs} />
    </TContext.Provider>
  );
  return { store, asked, view };
}
