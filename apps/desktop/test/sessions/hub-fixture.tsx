import { memoryPlatform } from "../fixtures.ts";

const { AppStore } = await import("../../src/lib/app-store.ts");
const { SessionsHub } = await import("../../src/features/sessions/sessions-hub.tsx");
const { TooltipProvider } = await import("../../src/components/ui/tooltip.tsx");

export type Store = InstanceType<typeof AppStore>;

const host = {
  id: "h1",
  name: "alfa",
  url: "ws://x",
  token: "",
  status: "online",
  info: null,
  hostInfo: null,
  latencyMs: null,
  incompatibility: null,
  daemonUpdate: null,
  sessions: [],
};

/** An external (terminal) session of the host `h1`, in the folder `cwd`. */
export const external = (id: string, cwd: string) => ({
  claudeSessionId: id,
  cwd,
  status: "running",
  lastEventAt: "2026-11-02T10:00:00Z",
  controllable: false,
  projectKey: `host:alfa:${cwd}`,
});

/** The Sessions hub over one online host; `patch` replaces parts of the state (`hub`, `externals`, ...). */
export function hubOver(language: string, patch: Record<string, unknown> = {}) {
  const store: Store = new AppStore(memoryPlatform(false, language).platform, {
    baseDelayMs: 600_000,
  });
  store.i18n.start();
  const stateWith = (more: Record<string, unknown>) =>
    ({
      ...store.getState(),
      hosts: [host],
      hub: { h1: { managed: [], history: [] } },
      externals: {},
      ...patch,
      ...more,
    }) as never as ReturnType<Store["getState"]>;
  const view = (state = stateWith({})) => (
    <TooltipProvider>
      <SessionsHub
        store={store}
        state={state}
        onOpen={() => {}}
        isOpen={() => false}
        density="comfortable"
      />
    </TooltipProvider>
  );
  return { store, view, stateWith };
}
