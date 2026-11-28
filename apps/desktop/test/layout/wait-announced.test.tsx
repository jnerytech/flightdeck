import { afterEach, describe, expect, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { InFlightTimers, useInFlight } from "../../src/shared/hooks/use-in-flight.ts";
import { registerDom } from "../dom.ts";

registerDom();
const { act, cleanup, render } = await import("@testing-library/react");
const { ActionButton } = await import("../../src/shared/feedback/index.ts");
const { Form, FormActions } = await import("../../src/shared/layout/form.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

/** A clock the test drives: timers fire when `advance` passes their time. */
function clock() {
  let t = 0;
  const pending: Array<{ at: number; fn: () => void; live: boolean }> = [];
  const timers = {
    now: () => t,
    setTimeout: (fn: () => void, ms: number) => {
      pending.push({ at: t + ms, fn, live: true });
      return pending.length - 1;
    },
    clearTimeout: (handle: unknown) => {
      const entry = pending[handle as number];
      if (entry) entry.live = false;
    },
  };
  const advance = async (ms: number) => {
    t += ms;
    await act(async () => {
      for (const entry of pending) {
        if (entry.live && entry.at <= t) {
          entry.live = false;
          entry.fn();
        }
      }
    });
  };
  return { timers, advance };
}

const SAID = {
  en: { working: "Working…", still: "Still working…" },
  "pt-BR": { working: "Trabalhando…", still: "Ainda trabalhando…" },
};

/** What the page's polite live region says now: `"<none>"` when there is no such region. */
const announced = (container: HTMLElement) => {
  const region = container.querySelector("[data-slot='wait-announcement']");
  return region === null ? "<none>" : (region.textContent ?? "");
};

const forms = {
  FormActions: (busy: boolean) => (
    <Form onSubmit={() => {}}>
      <FormActions submit="Go" busy={busy} />
    </Form>
  ),
  ActionButton: (busy: boolean) => <ActionButton pending={busy}>Go</ActionButton>,
};

for (const lang of ["en", "pt-BR"] as const) {
  for (const [name, view] of Object.entries(forms)) {
    describe(`a wait is announced to a screen reader: ${name}, ${lang} (#4556)`, () => {
      const mount = (busy: boolean) => {
        const clk = clock();
        const ui = (on: boolean) => (
          <TContext.Provider value={translator(lang)}>
            <InFlightTimers.Provider value={clk.timers}>{view(on)}</InFlightTimers.Provider>
          </TContext.Provider>
        );
        const shown = render(ui(busy));
        return {
          ...clk,
          container: shown.container,
          rerender: (on: boolean) => shown.rerender(ui(on)),
        };
      };

      test("not busy: the live region is there and says nothing", () => {
        const page = mount(false);
        expect(announced(page.container)).toBe("");
      });

      test("silent under 1 s, then 'Working…', then 'Still working…' from 3 s", async () => {
        const page = mount(true);
        await page.advance(900);
        const early = announced(page.container);
        await page.advance(100);
        const spinner = announced(page.container);
        await page.advance(1900);
        const stillSpinner = announced(page.container);
        await page.advance(100);
        const slow = announced(page.container);
        expect([early, spinner, stillSpinner, slow]).toEqual([
          "",
          SAID[lang].working,
          SAID[lang].working,
          SAID[lang].still,
        ]);
      });

      test("the region is fixed to the window, so deep in a long page it never makes the page scroll", () => {
        const page = mount(false);
        const region = page.container.querySelector("[data-slot='wait-announcement']");
        expect((region as HTMLElement | null)?.style.position).toBe("fixed");
      });

      test("when the work ends the region is empty again", async () => {
        const page = mount(true);
        await page.advance(3000);
        await act(async () => page.rerender(false));
        expect(announced(page.container)).toBe("");
      });
    });
  }
}

/** Records the stage of every render. */
function Probe(props: Readonly<{ active: boolean; seen: string[] }>) {
  const stage = useInFlight(props.active);
  props.seen.push(`${props.active ? "on" : "off"}:${stage}`);
  return null;
}

describe("a second wait starts silent (#4556)", () => {
  test("after a slow first wait, no render of the second says 'slow' before it has lasted 3 s", async () => {
    const clk = clock();
    const seen: string[] = [];
    const ui = (active: boolean) => (
      <InFlightTimers.Provider value={clk.timers}>
        <Probe active={active} seen={seen} />
      </InFlightTimers.Provider>
    );
    const shown = render(ui(true));
    await clk.advance(3000);
    await act(async () => shown.rerender(ui(false)));
    seen.length = 0;
    await act(async () => shown.rerender(ui(true)));
    expect(seen.filter((entry) => entry.startsWith("on:")).includes("on:slow")).toBe(false);
  });
});
