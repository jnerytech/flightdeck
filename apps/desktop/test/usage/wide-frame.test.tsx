import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";

registerDom();
const { cleanup, render, waitFor } = await import("@testing-library/react");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");
const { UsagePanel } = await import("../../src/features/costs/usage-panel.tsx");

import type { AppStore } from "../../src/lib/app-store.ts";

afterEach(cleanup);

const MANAGED = {
  rows: [
    {
      day: "2026-11-28",
      projectKey: "host:h:/home/ana/app",
      costUsd: 12.34,
      inputTokens: 1_234_567,
      outputTokens: 987_654,
      turns: 12,
    },
  ],
};
const COSTS = {
  byDay: [{ day: "2026-11-28", projectKey: "host:h:/home/ana/app", costUsd: 12.34, tokens: 5 }],
};

const store = (answer: unknown) =>
  ({
    today: () => "2026-11-29",
    hostCommand: () => Promise.resolve(answer),
  }) as unknown as AppStore;

async function panel(lang: "en" | "pt-BR", costs: boolean, answer: unknown) {
  const t = translator(lang);
  const view = render(
    <TContext.Provider value={t}>
      <UsagePanel store={store(answer)} hostId="h" online costs={costs} />
    </TContext.Provider>,
  );
  await waitFor(() => expect(view.container.querySelector("table")).not.toBeNull());
  return { view, t };
}

/** The sideways frame around the table, as a keyboard and a screen reader meet it (#5017). */
function frameOf(view: { container: HTMLElement }) {
  const frame = view.container.querySelector<HTMLElement>('[data-slot="table-wide"]');
  return {
    holdsTable: frame?.querySelector("table") != null,
    focusable: frame?.tabIndex === 0,
    name: frame?.getAttribute("aria-label") ?? null,
  };
}

describe("usage-wide-frame: the host's usage table scrolls sideways inside its own frame (#5017)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`a managed-only host's four columns sit in a focusable frame named in ${lang}`, async () => {
      const { view, t } = await panel(lang, false, MANAGED);
      expect(frameOf(view)).toEqual({
        holdsTable: true,
        focusable: true,
        name: t("common.scrollsSideways", { name: t("usageUi.title") }),
      });
    });

    test(`a host with transcript costs gets the same frame in ${lang}`, async () => {
      const { view, t } = await panel(lang, true, COSTS);
      expect(frameOf(view)).toEqual({
        holdsTable: true,
        focusable: true,
        name: t("common.scrollsSideways", { name: t("usageUi.title") }),
      });
    });
  }

  test("an empty answer shows no frame", async () => {
    const t = translator("en");
    const view = render(
      <TContext.Provider value={t}>
        <UsagePanel store={store({ rows: [] })} hostId="h" online costs={false} />
      </TContext.Provider>,
    );
    await waitFor(() => expect(view.container.textContent).toContain(t("usageUi.empty")));
    expect(view.container.querySelector('[data-slot="table-wide"]')).toBeNull();
  });
});
