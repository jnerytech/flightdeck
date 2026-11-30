import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { SessionView } = await import("../../src/features/sessions/session-view.tsx");
const { emptySession } = await import("../../src/features/sessions/domain/session-state.ts");

setDefaultTimeout(30_000);
afterEach(cleanup);

// Issues #5272 (focus after a mouse pick in the `/` menu), #5273 (the mention button glued to the
// last word) and #5274 (a dropped file that is no image says nothing).
type Lang = "en" | "pt-BR";
const WORDS = {
  en: {
    box: "Message",
    mention: "Mention a file or folder",
    pick: "pick",
    refused: "Only PNG, JPEG, GIF and WebP.",
    thumb: "Attached image 1",
  },
  "pt-BR": {
    box: "Mensagem",
    mention: "Mencionar arquivo ou pasta",
    pick: "pick",
    refused: "Só PNG, JPEG, GIF e WebP.",
    thumb: "Imagem anexada 1",
  },
} as const;

const actions = {
  send: async () => {},
  interrupt: async () => {},
  close: async () => {},
  resume: async () => {},
  respond: async () => {},
};

function open(
  lang: Lang,
  prompts?: { list(): Promise<never[]>; fill(key: string): Promise<string> },
) {
  const words = WORDS[lang];
  render(
    <TContext.Provider value={translator(lang)}>
      <SessionView
        title="s"
        prompts={prompts as never}
        session={{ ...emptySession(), status: "idle", slashCommands: ["compact", "review"] }}
        actions={actions}
        images
        pickPath={(done) => (
          <div role="dialog" aria-label="picker">
            <button type="button" onClick={() => done("/repo/src")}>
              {words.pick}
            </button>
          </div>
        )}
      />
    </TContext.Provider>,
  );
  const box = () => screen.queryByLabelText(words.box) as HTMLTextAreaElement;
  const type = (value: string) =>
    act(async () => void fireEvent.change(box(), { target: { value } }));
  return { words, box, type };
}

describe.each(["en", "pt-BR"] as const)("composer picks and drops (%s)", (lang) => {
  test("a mouse pick in the / menu leaves the focus in the message box", async () => {
    const { box, type } = open(lang);
    await type("/co");
    await act(async () => {});
    const option = screen.queryByRole("option", { name: "/compact" }) as HTMLElement;
    expect(option).not.toBeNull();
    // A mouse press focuses the button it lands on, as the webview does.
    option.focus();
    await act(async () => void fireEvent.click(option));
    expect(box().value).toBe("/compact ");
    await settleMaybe(() => document.activeElement === box(), 300);
    expect(document.activeElement === box()).toBe(true);
  });

  test("a snippet that is still loading does not pull the focus back from where the person went", async () => {
    let release: (text: string) => void = () => {};
    const gate = new Promise<string>((resolve) => {
      release = resolve;
    });
    const prompts = {
      list: async () => [{ key: "host:r", name: "revisar" }] as never[],
      fill: () => gate,
    };
    const { box, type } = open(lang, prompts);
    await type("/rev");
    await act(async () => {});
    const option = screen.queryByRole("option", { name: "revisar" }) as HTMLElement;
    expect(option).not.toBeNull();
    option.focus();
    await act(async () => void fireEvent.click(option));
    // While the host renders the snippet, the person goes to the attach button.
    const attach = screen.queryByRole("button", {
      name: lang === "en" ? "Attach image" : "Anexar imagem",
    });
    expect(attach).not.toBeNull();
    (attach as HTMLElement).focus();
    await act(async () => release("texto do snippet"));
    expect(box().value).toBe("texto do snippet");
    expect(document.activeElement === attach).toBe(true);
  });

  test("a click on plain text while the snippet loads leaves the focus on the page", async () => {
    let release: (text: string) => void = () => {};
    const gate = new Promise<string>((resolve) => {
      release = resolve;
    });
    const prompts = {
      list: async () => [{ key: "host:r", name: "revisar" }] as never[],
      fill: () => gate,
    };
    const { box, type } = open(lang, prompts);
    await type("/rev");
    await act(async () => {});
    const option = screen.queryByRole("option", { name: "revisar" }) as HTMLElement;
    option.focus();
    await act(async () => void fireEvent.click(option));
    // A click on text that cannot take the focus sends it to the page.
    option.blur();
    await act(async () => release("texto do snippet"));
    expect(box().value).toBe("texto do snippet");
    expect(document.activeElement === box()).toBe(false);
  });

  test("the Enter pick keeps the focus in the message box", async () => {
    const { box, type } = open(lang);
    await type("/co");
    await act(async () => {});
    box().focus();
    await act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
    expect(box().value).toBe("/compact ");
    expect(document.activeElement === box()).toBe(true);
  });

  test("a mention after a word gets a space before it, and none after a space or in an empty box", async () => {
    const { words, box, type } = open(lang);
    const mention = async () => {
      await act(
        async () =>
          void fireEvent.click(
            screen.queryByRole("button", { name: words.mention }) as HTMLElement,
          ),
      );
      await act(
        async () =>
          void fireEvent.click(screen.queryByRole("button", { name: words.pick }) as HTMLElement),
      );
    };
    await type("look at");
    await mention();
    expect(box().value).toBe("look at @/repo/src ");
    await type("look at ");
    await mention();
    expect(box().value).toBe("look at @/repo/src ");
    await type("");
    await mention();
    expect(box().value).toBe("@/repo/src ");
    await type("two\n");
    await mention();
    expect(box().value).toBe("two\n@/repo/src ");
  });

  test("a dropped PDF says why it was not taken", async () => {
    const { words, box } = open(lang);
    const pdf = new File(["x"], "notes.pdf", { type: "application/pdf" });
    await act(async () => void fireEvent.drop(box(), { dataTransfer: { files: [pdf] } }));
    await settleMaybe(() => screen.queryByRole("alert") !== null, 300);
    expect(screen.queryByRole("alert")?.textContent).toBe(words.refused);
  });

  test("a drop of a PNG and a PDF takes the PNG and says why the PDF was left", async () => {
    const { words, box } = open(lang);
    const png = new File(["x"], "a.png", { type: "image/png" });
    const pdf = new File(["x"], "notes.pdf", { type: "application/pdf" });
    await act(async () => void fireEvent.drop(box(), { dataTransfer: { files: [png, pdf] } }));
    await settleMaybe(() => screen.queryByAltText(words.thumb) !== null, 1000);
    expect(screen.queryByAltText(words.thumb) !== null).toBe(true);
    expect(screen.queryByRole("alert")?.textContent).toBe(words.refused);
  });
});
