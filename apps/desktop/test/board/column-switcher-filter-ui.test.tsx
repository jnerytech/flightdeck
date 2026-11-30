import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { cleanup } from "@testing-library/react";
import { settle, settleMaybe } from "../wait.ts";
import { act, fireEvent, screen, setup, within } from "./multi-setup.tsx";

setDefaultTimeout(30_000);
/** Puts the real ResizeObserver back, even when a row failed before it did. */
let restoreObserver: (() => void) | null = null;
afterEach(() => {
  cleanup();
  restoreObserver?.();
  restoreObserver = null;
});

/** A ResizeObserver whose callbacks the test fires with the width it wants (as fit-ui.test.tsx does). */
function fakeResizeObserver() {
  const saved = globalThis.ResizeObserver;
  const observers: Array<(width: number) => void> = [];
  globalThis.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) {
      observers.push((width) =>
        callback([{ contentRect: { width } } as ResizeObserverEntry], this as ResizeObserver),
      );
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  restoreObserver = () => {
    globalThis.ResizeObserver = saved;
  };
  return {
    resize: (width: number) =>
      act(async () => {
        for (const fire of observers) fire(width);
      }),
  };
}

/** What the switcher's buttons say: the count on screen and the name a screen reader hears. */
function switcher(label: string) {
  const group = screen.queryByRole("group", { name: label });
  const buttons = group ? [...within(group).queryAllByRole("button")] : [];
  return {
    counts: buttons.map((button) => button.querySelector("span")?.textContent ?? ""),
    names: buttons.map((button) => button.getAttribute("aria-label") ?? ""),
  };
}

/** The board is up when its columns are there; the heading's text is one language only. */
const ready = () => settle(() => document.querySelector("[data-slot='board-columns']") !== null);

const typeFilter = async (label: string, value: string) => {
  await settle(() => screen.queryByLabelText(label) !== null);
  const field = screen.queryByLabelText(label) as HTMLInputElement | null;
  expect(field).not.toBeNull();
  await act(async () => {
    fireEvent.change(field as HTMLInputElement, { target: { value } });
  });
};

// The default cards: three in Backlog, one in In progress, one in Done; Needs you and In review hold none.
interface Said {
  counts: string[];
  names: string[];
}

const LANGS: Array<{
  language: "en" | "pt-BR";
  columns: string;
  filter: string;
  filtered: Said;
  plain: Said;
}> = [
  {
    language: "en",
    columns: "Columns",
    filter: "Filter cards",
    filtered: {
      counts: ["0/3", "0/1", "0", "0", "0/1"],
      names: [
        "Backlog, 0 of 3 cards",
        "In progress, 0 of 1 cards",
        "Needs you, 0 cards",
        "In review, 0 cards",
        "Done, 0 of 1 cards",
      ],
    },
    plain: {
      counts: ["3", "1", "0", "0", "1"],
      names: [
        "Backlog, 3 cards",
        "In progress, 1 card",
        "Needs you, 0 cards",
        "In review, 0 cards",
        "Done, 1 card",
      ],
    },
  },
  {
    language: "pt-BR",
    columns: "Colunas",
    filter: "Filtrar cards",
    filtered: {
      counts: ["0/3", "0/1", "0", "0", "0/1"],
      names: [
        "Backlog, 0 de 3 cards",
        "Em andamento, 0 de 1 cards",
        "Precisa de você, 0 cards",
        "Em revisão, 0 cards",
        "Concluído, 0 de 1 cards",
      ],
    },
    plain: {
      counts: ["3", "1", "0", "0", "1"],
      names: [
        "Backlog, 3 cards",
        "Em andamento, 1 card",
        "Precisa de você, 0 cards",
        "Em revisão, 0 cards",
        "Concluído, 1 card",
      ],
    },
  },
];

describe("board-switcher-filter-ui: the narrow board's column buttons say what a filter hides (#5270)", () => {
  for (const { language, columns, filter, filtered, plain } of LANGS) {
    test(`a filter that hides cards shows shown/total on each button, and a column with no card stays 0 (${language})`, async () => {
      const ro = fakeResizeObserver();
      setup({ language });
      await ready();
      await ro.resize(360);
      await settleMaybe(() => switcher(columns).names.length === 5);
      await typeFilter(filter, "zzz");
      await settleMaybe(() => switcher(columns).counts[0] === "0/3");
      expect(switcher(columns)).toEqual(filtered);
    });

    test(`with no filter the buttons count the cards as before (${language})`, async () => {
      const ro = fakeResizeObserver();
      setup({ language });
      await ready();
      await ro.resize(360);
      await settleMaybe(() => switcher(columns).names.length === 5);
      expect(switcher(columns)).toEqual(plain);
    });

    test(`clearing the filter takes the buttons back to the plain count (${language})`, async () => {
      const ro = fakeResizeObserver();
      setup({ language });
      await ready();
      await ro.resize(360);
      await settleMaybe(() => switcher(columns).names.length === 5);
      await typeFilter(filter, "zzz");
      await settleMaybe(() => switcher(columns).counts[0] === "0/3");
      await typeFilter(filter, "");
      await settleMaybe(() => switcher(columns).counts[0] === "3");
      expect(switcher(columns)).toEqual(plain);
    });
  }
});
