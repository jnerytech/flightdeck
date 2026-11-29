import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
const { act, cleanup, fireEvent, render, waitFor, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { SessionView } = await import("../../src/features/sessions/session-view.tsx");
const { emptySession } = await import("../../src/features/sessions/domain/session-state.ts");

afterEach(cleanup);

/**
 * Issue #3813: the Send button (and Stop, when a turn ends) leaves the page while it holds the
 * focus. The focus goes back to the message box, so a keyboard person does not start over from
 * the top of the page; focus that was anywhere else stays where it was.
 */
function setup() {
  const actions = {
    send: async () => {},
    interrupt: async () => {},
    close: async () => {},
    resume: async () => {},
    respond: async () => {},
  };
  const view = (status: "running" | "idle") => (
    <>
      <button type="button">fora</button>
      <SessionView title="s" session={{ ...emptySession(), status }} actions={actions} />
    </>
  );
  const utils = render(view("idle"));
  const box = () => screen.queryByRole("textbox", { name: "Mensagem" }) as HTMLTextAreaElement;
  const button = (name: string) => screen.queryByRole("button", { name }) as HTMLElement;
  const turn = async (status: "running" | "idle") => {
    await act(async () => {
      utils.rerender(view(status));
    });
  };
  return { box, button, turn };
}

const focusedIs = (element: Element | null) => document.activeElement === element;

describe("composer focus when its buttons go away (#3813)", () => {
  test("after Send is pressed, the message box has the focus", async () => {
    const { box, button } = setup();
    fireEvent.change(box(), { target: { value: "oi" } });
    const send = button("Enviar");
    expect(send).not.toBeNull();
    await act(async () => {
      send.focus();
      fireEvent.click(send);
    });
    expect(button("Enviar") === null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    expect(focusedIs(box())).toBe(true);
  });

  test("when a turn ends while Stop has the focus, the message box has it", async () => {
    const { box, button, turn } = setup();
    await turn("running");
    const stop = button("Parar o turno");
    expect(stop).not.toBeNull();
    await act(async () => {
      stop.focus();
    });
    await turn("idle");
    expect(button("Parar o turno") === null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    expect(focusedIs(box())).toBe(true);
  });

  test("focus that left Stop on its own is not pulled back when the turn ends", async () => {
    const { box, button, turn } = setup();
    await turn("running");
    const stop = button("Parar o turno");
    await act(async () => {
      stop.focus();
      stop.blur();
    });
    await turn("idle");
    expect(focusedIs(box())).toBe(false);
  });

  test("when a turn ends while Queue has the focus, the message box has it", async () => {
    const { box, button, turn } = setup();
    await turn("running");
    const queue = button("Enfileirar");
    await act(async () => {
      queue.focus();
    });
    await turn("idle");
    expect(button("Enfileirar") === null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    expect(focusedIs(box())).toBe(true);
  });

  test("focus that was on another control stays there when the turn ends", async () => {
    const { box, button, turn } = setup();
    await turn("running");
    const other = button("fora");
    await act(async () => {
      other.focus();
    });
    await turn("idle");
    expect(focusedIs(other)).toBe(true);
    expect(focusedIs(box())).toBe(false);
  });
});

/**
 * Issues #4701 and #4702: a thumbnail and a queued message leave the page with their Remove button.
 * When the button held the focus, the focus goes to the message box instead of the page body.
 */
describe("composer focus when a removed item took its button along (#4701, #4702)", () => {
  const PNG = [0x89, 0x50, 0x4e, 0x47];
  const image = () => new File([new Uint8Array(PNG)], "x", { type: "image/png" });

  function setupItems(status: "idle" | "running") {
    const actions = {
      send: async () => {},
      interrupt: async () => {},
      close: async () => {},
      resume: async () => {},
      respond: async () => {},
    };
    render(
      <>
        <button type="button">fora</button>
        <SessionView title="s" session={{ ...emptySession(), status }} actions={actions} images />
      </>,
    );
    const box = () => screen.queryByRole("textbox", { name: "Mensagem" }) as HTMLTextAreaElement;
    return { box };
  }

  const remove = async (name: string, focus = true) => {
    const button = screen.queryByRole("button", { name }) as HTMLElement;
    expect(button).not.toBeNull();
    await act(async () => {
      if (focus) button.focus();
      fireEvent.click(button);
    });
  };

  const attachOne = async (box: HTMLElement) => {
    await act(async () => {
      fireEvent.paste(box, { clipboardData: { files: [image()], items: [], getData: () => "" } });
    });
    await waitFor(() =>
      expect(screen.queryByRole("img", { name: "Imagem anexada 1" })).not.toBeNull(),
    );
  };

  test("removing the only attached image leaves the focus in the message box", async () => {
    const { box } = setupItems("idle");
    await attachOne(box());
    await remove("Remover imagem 1");
    expect(screen.queryByRole("img", { name: "Imagem anexada 1" }) === null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    expect(focusedIs(box())).toBe(true);
  });

  test("removing an image with the focus elsewhere does not pull it into the box", async () => {
    const { box } = setupItems("idle");
    await attachOne(box());
    const other = screen.queryByRole("button", { name: "fora" }) as HTMLElement;
    await act(async () => {
      other.focus();
    });
    await remove("Remover imagem 1", false);
    expect(focusedIs(other)).toBe(true);
  });

  test("removing a queued message leaves the focus in the message box", async () => {
    const { box } = setupItems("running");
    fireEvent.change(box(), { target: { value: "depois" } });
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: "Enfileirar" }) as HTMLElement);
    });
    await remove("Remover da fila: depois");
    expect(screen.queryByRole("button", { name: "Remover da fila: depois" }) === null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    expect(focusedIs(box())).toBe(true);
  });
});
