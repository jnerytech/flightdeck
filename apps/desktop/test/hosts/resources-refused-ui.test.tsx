import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { RequestError } = await import("../../src/features/hosts/host-connection.ts");
const { panelOver, snapshot } = await import("./resources-fixture.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: {
    unreadable: "This host's resources could not be read. They show when the host answers.",
    retry: "Try again",
  },
  "pt-BR": {
    unreadable: "Não deu para ler os recursos deste host. Eles aparecem quando o host responder.",
    retry: "Tentar de novo",
  },
} as const;

const NEVER = 600_000;

describe("a refused first read of the Resources panel is announced and can be tried again (#4586)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the refusal is an alert with a retry button that reads at once and clears the alert`, async () => {
      const words = WORDS[lang];
      let reads = 0;
      const { view, store } = panelOver(
        lang,
        async () => {
          reads += 1;
          if (reads === 1) throw new RequestError("unavailable", "the host is busy");
          return snapshot;
        },
        "online",
        NEVER,
      );
      render(view());
      expect(
        await settleMaybe(() =>
          (screen.queryByRole("alert")?.textContent ?? "").includes(words.unreadable),
        ),
      ).toBe(true);
      expect(store.getState().notices.length).toBe(0);
      expect(screen.queryByRole("button", { name: words.retry }) !== null).toBe(true);

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: words.retry }));
      });
      expect(
        await settleMaybe(() => document.querySelector("[data-slot='resources-memory']") !== null),
      ).toBe(true);
      expect(reads).toBe(2);
      expect(screen.queryByRole("alert") === null).toBe(true);
    });
  }
});

// #4795: the pressed Try again leaves the page once the host answers, so the focus must not fall to the body.
describe("after Try again reads the numbers, the focus stays in the panel (#4795)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the focus is on the panel's first button, not the body`, async () => {
      let reads = 0;
      const { view } = panelOver(
        lang,
        async () => {
          reads += 1;
          if (reads === 1) throw new RequestError("unavailable", "the host is busy");
          return snapshot;
        },
        "online",
        NEVER,
      );
      render(view());
      expect(
        await settleMaybe(() => screen.queryByRole("button", { name: WORDS[lang].retry }) !== null),
      ).toBe(true);
      const retry = screen.getByRole("button", { name: WORDS[lang].retry }) as HTMLElement;
      await act(async () => {
        retry.focus();
        fireEvent.click(retry);
      });
      expect(
        await settleMaybe(() => document.querySelector("[data-slot='resources-memory']") !== null),
      ).toBe(true);
      const first = document.querySelector("[data-slot='host-resources'] button");
      expect(first).not.toBeNull();
      expect(await settleMaybe(() => document.activeElement === first, 1000)).toBe(true);
    });
  }

  test("a snapshot with no button in it leaves the focus on the panel's body, not the page body", async () => {
    let reads = 0;
    const { view } = panelOver(
      "en",
      async () => {
        reads += 1;
        if (reads === 1) throw new RequestError("unavailable", "the host is busy");
        return { ...snapshot, orphans: [] };
      },
      "online",
      NEVER,
    );
    render(view());
    expect(
      await settleMaybe(() => screen.queryByRole("button", { name: WORDS.en.retry }) !== null),
    ).toBe(true);
    const retry = screen.getByRole("button", { name: WORDS.en.retry }) as HTMLElement;
    await act(async () => {
      retry.focus();
      fireEvent.click(retry);
    });
    expect(
      await settleMaybe(() => document.querySelector("[data-slot='resources-memory']") !== null),
    ).toBe(true);
    expect(
      await settleMaybe(
        () =>
          // A browser focuses a plain div only with a tabindex; happy-dom focuses any element.
          document.activeElement?.getAttribute("tabindex") === "-1" &&
          document.activeElement?.querySelector("[data-slot='resources-memory']") != null,
        1000,
      ),
    ).toBe(true);
  });
});
