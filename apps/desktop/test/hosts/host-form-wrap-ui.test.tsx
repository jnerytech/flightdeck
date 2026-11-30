import { afterEach, describe, expect, test } from "bun:test";
import { en } from "../../src/i18n/en.ts";
import { translator } from "../../src/i18n/index.ts";
import { ptBR } from "../../src/i18n/pt-BR.ts";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { HostForm } = await import("../../src/features/hosts/host-form.tsx");
const { FirstRun } = await import("../../src/features/hosts/first-run.tsx");

afterEach(cleanup);

/** One long word no break rule can split, as a host name or an address a person typed. */
const LONG = "workstation-in-the-basement-of-building-seven-on-the-north-campus".repeat(2);

/** happy-dom has no layout: the break rules are read from the class names (#4680). */
function breaks(element: Element | null | undefined): boolean {
  return (element?.className ?? "").split(" ").includes("wrap-anywhere");
}

for (const [lang, t] of [
  ["en", en],
  ["pt-BR", ptBR],
] as const) {
  const field = (label: string) => screen.queryByLabelText(label) as HTMLInputElement | null;
  const fill = async (label: string, value: string) => {
    await act(async () => {
      fireEvent.change(field(label) as HTMLElement, { target: { value } });
    });
  };
  const press = async (label: string) => {
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: label }) as HTMLElement);
    });
  };

  describe(`host-form-wrap-ui (${lang}): the first-run page and the add-host form at 360 px`, () => {
    test("a long name another host has is said inside the field, breaking where it must (#4755)", async () => {
      const submitted: unknown[] = [];
      render(
        <TContext.Provider value={translator(lang)}>
          <HostForm
            hosts={[{ name: LONG, url: "ws://100.64.0.1:7420/v1/ws" }]}
            onSubmit={(draft) => submitted.push(draft)}
          />
        </TContext.Provider>,
      );
      await fill(t.hostForm.name, LONG);
      await fill(t.hostForm.address, "100.64.0.9");
      await fill(t.hostForm.token, "abc");
      await press(t.hostForm.submit);
      const said = screen.queryAllByRole("alert").find((el) => el.textContent?.includes(LONG));
      expect({ shown: said !== undefined, breaks: breaks(said), sent: submitted.length }).toEqual({
        shown: true,
        breaks: true,
        sent: 0,
      });
    });

    test("the connection test's own error is one line that breaks inside the form (#4755)", () => {
      render(
        <TContext.Provider value={translator(lang)}>
          <HostForm error={`Host ${LONG} said no.`} onSubmit={() => undefined} />
        </TContext.Provider>,
      );
      const said = screen.queryAllByRole("alert").find((el) => el.textContent?.includes(LONG));
      expect({ shown: said !== undefined, breaks: breaks(said) }).toEqual({
        shown: true,
        breaks: true,
      });
    });

    test("the copy row of a command wraps its button under the command instead of past the page (#4756)", () => {
      render(
        <TContext.Provider value={translator(lang)}>
          <FirstRun onCopy={() => undefined} onOpenReleases={() => undefined} />
        </TContext.Provider>,
      );
      const copy = screen.queryByRole("button", {
        name: t.welcome.copy.replace("{command}", "flightdeckd doctor"),
      });
      const row = copy?.parentElement;
      expect({
        shown: copy !== null,
        wraps: row?.className.split(" ").includes("flex-wrap"),
      }).toEqual({ shown: true, wraps: true });
    });
  });
}
