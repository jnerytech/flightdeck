import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settle, settleMaybe, stays } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { AutomationsPage } = await import("../../src/features/automations/page.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

type Lang = "en" | "pt-BR";

/** The keyboard focus of the Automations page when a control is off while its request runs, and a long firing. */
const WORDS = {
  en: {
    row: (n: string) => `Automation ${n}`,
    history: (n: string) => `History of ${n}`,
    hideHistory: (n: string) => `Hide history of ${n}`,
    runs: (n: string) => `Firings of ${n}`,
    turnOn: "Turn on",
    newOne: "New automation",
    first: "Create the first automation",
    next: "Next",
    save: "Save",
    cancel: "Cancel",
    name: "Automation name",
    remove: (n: string) => `Delete ${n}`,
    confirmRemove: "Delete",
    saved: (n: string) => `Saved ${n}. It is off until you turn it on.`,
    removed: (n: string) => `Removed ${n}`,
  },
  "pt-BR": {
    row: (n: string) => `Automação ${n}`,
    history: (n: string) => `Histórico de ${n}`,
    hideHistory: (n: string) => `Esconder histórico de ${n}`,
    runs: (n: string) => `Disparos de ${n}`,
    turnOn: "Ligar",
    newOne: "Nova automação",
    first: "Criar a primeira automação",
    next: "Próximo",
    save: "Salvar",
    cancel: "Cancelar",
    name: "Nome da automação",
    remove: (n: string) => `Excluir ${n}`,
    confirmRemove: "Excluir",
    saved: (n: string) => `${n} salva. Fica desligada até você ligar.`,
    removed: (n: string) => `${n} excluída`,
  },
} as const;

const AUTOMATION = {
  id: "a1",
  projectId: "p1",
  name: "nightly",
  enabled: true,
  trigger: { type: "cron", expr: "0 9 * * 1-5", tz: "UTC" },
  action: { type: "start_workflow", workflow: "feature" },
  maxRunsPerDay: 10,
  allowExternalAuthors: false,
  createdAt: "2026-11-21T10:00:00.000Z",
};
const WORKFLOW = { name: "feature", hash: "h", trusted: true, checks: [], errors: [], inputs: [] };

/** An answer that arrives when `release` is called: a request still in flight until then. */
function pending<T>() {
  let release: (value: T) => void = () => {};
  const answer = new Promise<T>((resolve) => {
    release = resolve;
  });
  return { answer, release };
}

/** The page on a store whose commands answer as `answer` says; `automation.save` saves what it is sent. */
async function page(lang: Lang, answer: (type: string) => unknown) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  seedHosts(store, [{ id: "h1", name: "pc", online: true, features: ["automations"] }]);
  store.hostCommand = (async (_host: string, type: string) => answer(type)) as never;
  store.hostRequest = (async (_host: string, _type: string, payload: Record<string, unknown>) => ({
    ok: true,
    data: { ...AUTOMATION, ...payload, enabled: false },
  })) as never;
  render(<AutomationsPage store={store} hostId="h1" projectId="p1" projectName="app" />);
  await act(async () => {});
}

describe.each(["en", "pt-BR"] as const)("the Automations page, the keyboard focus (%s)", (lang) => {
  const w = WORDS[lang];
  const lists = (type: string) =>
    type === "automation.list" ? { automations: [AUTOMATION] } : { workflows: [WORKFLOW] };
  const isOn = (el: HTMLElement | null) => el !== null && document.activeElement === el;
  const switchOf = () => screen.queryByRole("switch", { name: w.row("nightly") });
  const buttonOf = (name: string) => screen.queryByRole("button", { name });
  // A browser drops the focus of a control that turns disabled; happy-dom keeps it (and ignores blur() on a disabled one), so the test lifts `disabled` for the blur.
  const dropFocus = (el: HTMLElement) => {
    const control = el as HTMLButtonElement;
    const was = control.disabled;
    control.disabled = false;
    control.blur();
    control.disabled = was;
    if (document.activeElement !== document.body) throw new Error("the focus did not drop");
  };
  const pressFocused = async (el: HTMLElement | null) => {
    (el as HTMLElement).focus();
    await act(async () => {
      fireEvent.click(el as HTMLElement);
    });
    dropFocus(el as HTMLElement);
  };

  test("the switch takes the focus back once its turn off is answered", async () => {
    const gate = pending<unknown>();
    await page(lang, (type) => (type === "automation.toggle" ? gate.answer : lists(type)));
    await settle(() => switchOf() !== null);
    await pressFocused(switchOf());
    await act(async () => {
      gate.release({ ...AUTOMATION, enabled: false });
    });
    await settle(() => switchOf()?.hasAttribute("disabled") === false);
    expect(isOn(switchOf()), "the keyboard focus stayed on the page body after the answer").toBe(
      true,
    );
  });

  test("the switch takes the focus back once its turn on is confirmed and answered", async () => {
    const gate = pending<unknown>();
    await page(lang, (type) => {
      if (type === "automation.toggle") return gate.answer;
      return type === "automation.list"
        ? { automations: [{ ...AUTOMATION, enabled: false }] }
        : lists(type);
    });
    await settle(() => switchOf() !== null);
    (switchOf() as HTMLElement).focus();
    await act(async () => {
      fireEvent.click(switchOf() as HTMLElement);
    });
    await act(async () => {
      fireEvent.click(buttonOf(w.turnOn) as HTMLElement);
    });
    (document.activeElement as HTMLElement | null)?.blur();
    expect(
      document.activeElement === document.body,
      "the focus did not leave the dialog's button",
    ).toBe(true);
    await act(async () => {
      gate.release(AUTOMATION);
    });
    await settle(() => switchOf()?.hasAttribute("disabled") === false);
    expect(isOn(switchOf()), "the keyboard focus stayed on the page body after the answer").toBe(
      true,
    );
  });

  test("History takes the focus back once its firings are answered", async () => {
    const gate = pending<unknown>();
    await page(lang, (type) => (type === "automation.runs" ? gate.answer : lists(type)));
    await settle(() => buttonOf(w.history("nightly")) !== null);
    await pressFocused(buttonOf(w.history("nightly")));
    await act(async () => {
      gate.release({ runs: [] });
    });
    await settle(() => buttonOf(w.hideHistory("nightly")) !== null);
    expect(
      isOn(buttonOf(w.hideHistory("nightly"))),
      "the keyboard focus stayed on the page body after the answer",
    ).toBe(true);
  });

  test("the switch takes the focus back when the host refuses the turn off", async () => {
    const gate = pending<unknown>();
    await page(lang, (type) => (type === "automation.toggle" ? gate.answer : lists(type)));
    await settle(() => switchOf() !== null);
    await pressFocused(switchOf());
    await act(async () => {
      gate.release(null);
    });
    await settle(() => switchOf()?.hasAttribute("disabled") === false);
    expect(isOn(switchOf()), "a refusal left the keyboard focus on the page body").toBe(true);
  });

  test("a person who moved on while the switch was off keeps the focus they chose", async () => {
    const gate = pending<unknown>();
    await page(lang, (type) => (type === "automation.toggle" ? gate.answer : lists(type)));
    await settle(() => switchOf() !== null);
    await pressFocused(switchOf());
    (buttonOf(w.newOne) as HTMLElement).focus();
    await act(async () => {
      gate.release({ ...AUTOMATION, enabled: false });
    });
    await settle(() => switchOf()?.hasAttribute("disabled") === false);
    expect(
      isOn(buttonOf(w.newOne)),
      "the answer pulled the focus away from where the person went",
    ).toBe(true);
  });

  test("a firing with a long word and no space breaks at the edge of the history", async () => {
    const detail = `/srv/flightdeck/${"x".repeat(120)}/failed`;
    await page(lang, (type) =>
      type === "automation.runs"
        ? {
            runs: [
              {
                id: "r1",
                automationId: "a1",
                firedAt: "2026-11-21T09:30:00.000Z",
                cause: "Scheduled",
                status: "failed",
                detail,
              },
            ],
          }
        : lists(type),
    );
    await settle(() => buttonOf(w.history("nightly")) !== null);
    await act(async () => {
      fireEvent.click(buttonOf(w.history("nightly")) as HTMLElement);
    });
    await settle(() => screen.queryByRole("list", { name: w.runs("nightly") }) !== null);
    const item = screen.queryByRole("list", { name: w.runs("nightly") })?.querySelector("li");
    // happy-dom has no layout, so the utility class is the only thing to read.
    expect(
      item?.className.split(/\s+/).includes("wrap-anywhere"),
      "a long word in a firing would keep its whole width and scroll the list sideways",
    ).toBe(true);
  });

  /** Opens the form from the empty list's button and saves a first automation. */
  const saveFirstFrom = async (focusOpener: boolean) => {
    await page(lang, (type) => (type === "automation.list" ? { automations: [] } : lists(type)));
    await settle(() => buttonOf(w.first) !== null);
    // Safari does not focus a button on a mouse click: the form is then opened with the focus on the page body.
    if (focusOpener) (buttonOf(w.first) as HTMLElement).focus();
    await act(async () => {
      fireEvent.click(buttonOf(w.first) as HTMLElement);
    });
    await act(async () => {
      fireEvent.click(buttonOf(w.next) as HTMLElement);
    });
    await act(async () => {
      fireEvent.click(buttonOf(w.next) as HTMLElement);
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText(w.name), { target: { value: "first" } });
    });
    await act(async () => {
      fireEvent.click(buttonOf(w.save) as HTMLElement);
    });
    await settle(() => screen.queryByRole("listitem", { name: w.row("first") }) !== null);
    await settleMaybe(() => isOn(buttonOf(w.newOne)), 1500);
  };

  test("a first automation saved from the empty list leaves the focus on the New button", async () => {
    await saveFirstFrom(true);
    expect(
      isOn(buttonOf(w.newOne)),
      "the empty list's button went away with the form and the focus fell to the page body",
    ).toBe(true);
  });

  test("the same when the click never focused the empty list's button", async () => {
    await saveFirstFrom(false);
    expect(
      isOn(buttonOf(w.newOne)),
      "the form was opened with the focus on the body, which stays on the page, so the focus fell",
    ).toBe(true);
  });

  test("a switch still gets its focus back when another control was pressed meanwhile", async () => {
    const toggle = pending<unknown>();
    const runs = pending<unknown>();
    await page(lang, (type) => {
      if (type === "automation.toggle") return toggle.answer;
      return type === "automation.runs" ? runs.answer : lists(type);
    });
    await settle(() => switchOf() !== null);
    await pressFocused(switchOf());
    await act(async () => {
      fireEvent.click(buttonOf(w.history("nightly")) as HTMLElement);
    });
    await act(async () => {
      toggle.release({ ...AUTOMATION, enabled: false });
    });
    await settle(() => switchOf()?.hasAttribute("disabled") === false);
    expect(
      isOn(switchOf()),
      "a second request in flight made the first one forget to give its focus back",
    ).toBe(true);
    await act(async () => {
      runs.release({ runs: [] });
    });
  });

  // happy-dom's Radix does not return the focus to the opener, so the test only checks that the page does not take it from the opener.
  test("Cancel on the form opened from the empty list does not send the focus to New", async () => {
    await page(lang, (type) => (type === "automation.list" ? { automations: [] } : lists(type)));
    await settle(() => buttonOf(w.first) !== null);
    (buttonOf(w.first) as HTMLElement).focus();
    await act(async () => {
      fireEvent.click(buttonOf(w.first) as HTMLElement);
    });
    await act(async () => {
      fireEvent.click(buttonOf(w.cancel) as HTMLElement);
    });
    await settle(() => buttonOf(w.cancel) === null);
    await stays(
      () => !isOn(buttonOf(w.newOne)),
      300,
      "Cancel took the focus from the button that opened the form",
    );
  });

  /** The polite live region of the page: what a screen reader announces, and what a sighted person reads. */
  const said = (text: string) =>
    [...document.querySelectorAll("[aria-live=polite]")].some((el) => el.textContent === text);

  test("a saved automation is announced, and the message goes when New is pressed (#5228)", async () => {
    await saveFirstFrom(true);
    expect(said(w.saved("first")), "Save closed the form and said nothing").toBe(true);
    await act(async () => {
      fireEvent.click(buttonOf(w.newOne) as HTMLElement);
    });
    expect(said(w.saved("first")), "an old answer stayed beside a new question").toBe(false);
  });

  test("a removed automation is announced, and a refused removal says nothing (#5228)", async () => {
    let removal: unknown = null;
    await page(lang, (type) => (type === "automation.remove" ? removal : lists(type)));
    await settle(() => buttonOf(w.remove("nightly")) !== null);
    const remove = async () => {
      await act(async () => {
        fireEvent.click(buttonOf(w.remove("nightly")) as HTMLElement);
      });
      await act(async () => {
        fireEvent.click(buttonOf(w.confirmRemove) as HTMLElement);
      });
    };
    await remove();
    await settle(() => !(buttonOf(w.remove("nightly")) as HTMLButtonElement).disabled);
    expect(said(w.removed("nightly")), "a refused removal said it went").toBe(false);
    removal = { automations: [] };
    await remove();
    await settleMaybe(() => said(w.removed("nightly")), 1500);
    expect(said(w.removed("nightly")), "a removal went and said nothing").toBe(true);
  });

  test("the next request takes the old message away, so it never describes a switch that changed (#5228)", async () => {
    const other = { ...AUTOMATION, id: "a2", name: "weekly" };
    const runs = pending<unknown>();
    await page(lang, (type) => {
      if (type === "automation.remove") return { automations: [other] };
      if (type === "automation.runs") return runs.answer;
      return type === "automation.list" ? { automations: [AUTOMATION, other] } : lists(type);
    });
    await settle(() => buttonOf(w.remove("nightly")) !== null);
    await act(async () => {
      fireEvent.click(buttonOf(w.remove("nightly")) as HTMLElement);
    });
    await act(async () => {
      fireEvent.click(buttonOf(w.confirmRemove) as HTMLElement);
    });
    await settleMaybe(() => said(w.removed("nightly")), 1500);
    await act(async () => {
      fireEvent.click(buttonOf(w.history("weekly")) as HTMLElement);
    });
    expect(said(w.removed("nightly")), "a request went out and the old answer stayed").toBe(false);
    await act(async () => {
      runs.release({ runs: [] });
    });
  });
});
