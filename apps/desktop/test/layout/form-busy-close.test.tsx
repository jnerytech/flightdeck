import { afterEach, describe, expect, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { InstantClock } from "../in-flight-clock.tsx";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { Dialog, DialogTitle } = await import("../../src/components/ui/dialog.tsx");
const { AppDialogContent } = await import("../../src/shared/feedback/index.ts");
const { Form, FormActions } = await import("../../src/shared/layout/form.tsx");

afterEach(cleanup);

type Lang = "en" | "pt-BR";

/** #4939: while a form's save is in flight, nothing closes the form, or the save lands after the person thought they cancelled. */
const WORDS = {
  en: {
    cancel: "Cancel",
    close: "Close",
    save: "Save",
    reason: "Wait for the answer before cancelling.",
  },
  "pt-BR": {
    cancel: "Cancelar",
    close: "Fechar",
    save: "Salvar",
    reason: "Espere a resposta antes de cancelar.",
  },
} as const;

/** A form in a dialog; `closed` records every request to close it. */
function form(lang: Lang, busy: boolean, closed: boolean[], inDialog = true) {
  const w = WORDS[lang];
  const actions = (
    <Form onSubmit={() => {}}>
      <FormActions
        submit={w.save}
        cancel={w.cancel}
        busy={busy}
        onCancel={() => closed.push(false)}
      />
    </Form>
  );
  return (
    <TContext.Provider value={translator(lang)}>
      <InstantClock>
        {inDialog ? (
          <Dialog open onOpenChange={(open) => closed.push(open)}>
            <AppDialogContent aria-describedby={undefined}>
              <DialogTitle>Form</DialogTitle>
              {actions}
            </AppDialogContent>
          </Dialog>
        ) : (
          actions
        )}
      </InstantClock>
    </TContext.Provider>
  );
}

describe.each(["en", "pt-BR"] as const)("a form whose save is in flight (%s)", (lang) => {
  const w = WORDS[lang];
  const cancel = () => screen.queryByRole("button", { name: w.cancel }) as HTMLButtonElement;

  test("Cancel is off and says why while the save is out", () => {
    render(form(lang, true, [], false));
    const reason = document.getElementById(cancel().getAttribute("aria-describedby") ?? "");
    expect({ off: cancel().disabled, reason: reason?.textContent }).toEqual({
      off: true,
      reason: w.reason,
    });
  });

  test("Cancel works and says nothing when no save is out", () => {
    render(form(lang, false, [], false));
    expect({
      off: cancel().disabled,
      described: cancel().getAttribute("aria-describedby"),
    }).toEqual({
      off: false,
      described: null,
    });
  });

  test("Esc does not close a dialog form while the save is out", () => {
    const closed: boolean[] = [];
    render(form(lang, true, closed));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(closed, "Esc asked to close the dialog while its save was in flight").toEqual([]);
  });

  test("the × is off while the save is out", () => {
    render(form(lang, true, []));
    expect((screen.queryByRole("button", { name: w.close }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  test("Esc and the × work again once the answer is in", async () => {
    const closed: boolean[] = [];
    const view = render(form(lang, true, closed));
    view.rerender(form(lang, false, closed));
    await act(async () => {});
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    const x = screen.queryByRole("button", { name: w.close }) as HTMLButtonElement;
    expect({ closed, off: x.disabled }).toEqual({ closed: [false], off: false });
  });
});
