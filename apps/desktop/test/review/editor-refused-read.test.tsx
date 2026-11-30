import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore, onWire } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { RequestError } = await import("../../src/features/hosts/host-connection.ts");
const { FileEditor } = await import("../../src/features/review/file-editor.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

type Lang = "en" | "pt-BR";
const WORDS = {
  en: { field: "Text of src/a.ts", retry: "Try again", close: "Close" },
  "pt-BR": { field: "Texto de src/a.ts", retry: "Tentar de novo", close: "Fechar" },
} as const;

/** The editor over a host whose reads answer, in order, with `answers`: a refusal is an Error. */
async function opened(lang: Lang, answers: Array<"refuse" | "text">) {
  let reads = 0;
  const { store } = await fakeHostStore(
    {
      "file.read": onWire(async () => {
        const answer = answers[Math.min(reads, answers.length - 1)];
        reads += 1;
        return answer === "refuse"
          ? new RequestError("unavailable", "disk gone")
          : { text: "const total = a + b;\n", hash: "h1" };
      }),
    },
    { language: lang },
  );
  render(
    <TContext.Provider value={translator(lang)}>
      <FileEditor
        store={store}
        hostId="h"
        target="session:c1"
        path="src/a.ts"
        onSaved={() => {}}
        onClose={() => {}}
      />
    </TContext.Provider>,
  );
  const words = WORDS[lang];
  const retry = () => screen.queryByRole("button", { name: words.retry });
  const field = () => screen.queryByRole("textbox", { name: words.field });
  expect(await settleMaybe(() => screen.queryByRole("alert") !== null)).toBe(true);
  return { words, retry, field, reads: () => reads };
}

for (const lang of ["en", "pt-BR"] as const) {
  describe(`file editor, a refused first read, ${lang} (#5156)`, () => {
    test("the refusal comes with Try again", async () => {
      const { retry } = await opened(lang, ["refuse"]);
      expect(retry() !== null, "Try again is on the page").toBe(true);
    });

    test("Try again reads the file again and the focus goes into the text", async () => {
      const { retry, field, reads } = await opened(lang, ["refuse", "text"]);
      expect(retry() !== null, "Try again is on the page").toBe(true);
      await act(async () => {
        const button = retry();
        button?.focus();
        if (button) fireEvent.click(button);
      });
      expect(await settleMaybe(() => field() !== null)).toBe(true);
      expect(reads()).toBe(2);
      expect(await settleMaybe(() => document.activeElement === field(), 1000)).toBe(true);
      expect(screen.queryByRole("alert")).toBeNull();
    });

    test("a second refusal keeps Try again, and the focus stays on it", async () => {
      const { retry, reads } = await opened(lang, ["refuse"]);
      expect(retry() !== null, "Try again is on the page").toBe(true);
      await act(async () => {
        const button = retry();
        button?.focus();
        if (button) fireEvent.click(button);
      });
      expect(await settleMaybe(() => reads() === 2)).toBe(true);
      expect(await settleMaybe(() => retry() !== null && document.activeElement === retry())).toBe(
        true,
      );
    });

    // A live region announces what is new: a refusal worded like the last one has to arrive as a new
    // alert, or a screen reader says nothing to a person who just pressed the button.
    test("a second refusal with the same words is a new alert", async () => {
      const { retry, reads } = await opened(lang, ["refuse"]);
      const first = screen.queryByRole("alert");
      expect(first !== null, "the first refusal is an alert").toBe(true);
      await act(async () => {
        const button = retry();
        if (button) fireEvent.click(button);
      });
      expect(await settleMaybe(() => reads() === 2)).toBe(true);
      const second = screen.queryByRole("alert");
      expect(second !== null && second !== first, "the second refusal is a new alert").toBe(true);
    });
  });
}
