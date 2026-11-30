import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { WatchSettingsSection } = await import(
  "../../src/features/watch/watch-settings-section.tsx"
);
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

import type { AppStore } from "../../src/lib/app-store.ts";

afterEach(cleanup);

const SETTINGS = {
  enabled: false,
  maxRounds: 3,
  budgetUsd: null,
  dailyUsd: null,
  checkTimeoutMin: 10,
  checks: [],
};

/** A watch-settings read the test answers by hand: null is a refusal, as the app's command gives it. */
function open(lang: "en" | "pt-BR") {
  const reads: Array<(settings: unknown) => void> = [];
  const store = {
    projectList: { load: async () => {} },
    prWatch: {
      settings: () => new Promise((resolve) => reads.push(resolve)),
    },
    success: () => {},
  } as unknown as AppStore;
  render(
    <TContext.Provider value={translator(lang)}>
      <WatchSettingsSection
        store={store}
        hostId="h"
        hostName="alpha"
        projects={[{ id: "p1", name: "api" } as never]}
      />
    </TContext.Provider>,
  );
  return { reads };
}

const TEXTS = {
  en: {
    loading: "Loading the watch settings",
    failed: "Could not read this project's watch settings.",
    retry: "Try again",
  },
  "pt-BR": {
    loading: "Carregando as configurações de vigília",
    failed: "Não foi possível ler as configurações de vigília deste projeto.",
    retry: "Tentar de novo",
  },
} as const;

describe.each(["en", "pt-BR"] as const)(
  "a project's watch settings while they are read (%s)",
  (lang) => {
    const text = TEXTS[lang];

    test("a read in flight says it is loading (#5302)", () => {
      open(lang);
      expect(screen.queryByText(text.loading)).not.toBeNull();
    });

    test("a refused read says so and Try again reads once more (#5302)", async () => {
      const { reads } = open(lang);
      await act(async () => reads[0]?.(null));
      await settle(() => screen.queryByText(text.failed) !== null);
      expect(screen.queryByText(text.failed)).not.toBeNull();
      expect(screen.queryByText(text.loading)).toBeNull();
      await act(async () => {
        const retry = screen.queryByRole("button", { name: text.retry });
        expect(retry).not.toBeNull();
        if (retry) fireEvent.click(retry);
      });
      expect(reads).toHaveLength(2);
      await act(async () => reads[1]?.(SETTINGS));
      await settle(() => screen.queryByText(text.failed) === null);
      expect(screen.queryByRole("checkbox")).not.toBeNull();
    });
  },
);
