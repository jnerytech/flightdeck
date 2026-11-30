import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { AlertPicker } = await import("../../src/features/workflows/alert-picker.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

// Issues #4971 and #4972: the dialog has its own Try again, so a refused read has no banner retry
// (it would read again and drop the answer); and a long location breaks inside its row at 360 px.
type Lang = "en" | "pt-BR";
const OPEN = { en: "Choose an alert", "pt-BR": "Escolher um alerta" } as const;

const PATH = `apps/desktop/src/${"some-very-long-directory-name/".repeat(3)}another-long-name.tsx:41`;
const ALERT = {
  id: "code-scanning:12",
  kind: "code-scanning",
  number: 12,
  severity: "high",
  title: "Database query built from user-controlled sources",
  location: PATH,
  url: "https://github.com/o/r/security/code-scanning/12",
  text: "Code scanning alert #12",
};
/** happy-dom has no layout: the test reads the classes that let the text break. */
const BREAKS = /\b(?:break-words|wrap-anywhere|break-all)\b|overflow-wrap:anywhere/;

/**
 * The picker over a host that offers alerts; `answer` is what `alert.list` comes to. A list is the answer
 * of each read in turn (the last one repeats), and a promise in it is awaited: a read that is still out.
 */
async function open(lang: Lang, answer: unknown) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  (store as unknown as { update(p: object): void }).update({
    hosts: [
      {
        id: "h1",
        name: "alfa",
        url: "ws://x",
        token: "",
        status: "online",
        info: null,
        hostInfo: { daemonVersion: "x", features: ["alerts"] },
        incompatibility: null,
        daemonUpdate: null,
        sessions: [],
      },
    ],
  });
  const options: string[] = [];
  const queue = Array.isArray(answer) ? [...answer] : answer;
  store.hostCommand = (async (_host: string, _type: string, _payload: unknown, opts?: unknown) => {
    options.push(JSON.stringify(opts ?? null));
    return Array.isArray(queue) ? (queue.length > 1 ? queue.shift() : queue[0]) : queue;
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <AlertPicker store={store} hostId="h1" projectId="p1" onPick={() => {}} />
    </TContext.Provider>,
  );
  const opener = screen.queryByRole("button", { name: OPEN[lang] });
  expect(opener).not.toBeNull();
  await act(async () => void fireEvent.click(opener as HTMLElement));
  return options;
}

describe.each(["en", "pt-BR"] as const)("the alert picker (%s)", (lang) => {
  test("the read is sent without the banner's retry (#4971)", async () => {
    const options = await open(lang, null);
    await settleMaybe(() => options.length > 0, 1000);
    expect(options).toEqual(['{"retry":false}']);
  });

  test("a long location breaks inside its row (#4972)", async () => {
    await open(lang, { alerts: [ALERT], unavailable: [] });
    await settleMaybe(() => screen.queryByText(PATH) !== null, 3000);
    const location = screen.queryByText(PATH);
    expect({
      shown: location !== null,
      breaks: BREAKS.test(location?.getAttribute("class") ?? ""),
    }).toEqual({ shown: true, breaks: true });
  });

  // Issue #5152: Try again removes its own button, and the focus fell to the dialog's frame or the page body.
  describe("after Try again", () => {
    const RETRY = { en: "Try again", "pt-BR": "Tentar de novo" } as const;
    const USE = {
      en: `Use alert ${ALERT.title}`,
      "pt-BR": `Usar o alerta ${ALERT.title}`,
    } as const;
    const FOUND = { alerts: [ALERT], unavailable: [] };

    const retry = () => screen.queryByRole("button", { name: RETRY[lang] });
    const use = () => screen.queryByRole("button", { name: USE[lang] });
    const dialog = () => screen.queryByRole("dialog");
    /** Opens the picker, waits for its failed read and presses Try again with the focus on it. */
    async function pressRetry(answers: unknown[]) {
      await open(lang, answers);
      await settleMaybe(() => retry() !== null, 3000);
      const button = retry();
      expect(button).not.toBeNull();
      await act(async () => {
        (button as HTMLElement).focus();
        fireEvent.click(button as HTMLElement);
      });
    }

    test("an answer with alerts puts the focus on the first Use button", async () => {
      await pressRetry([null, FOUND]);
      await settleMaybe(() => use() !== null && document.activeElement === use(), 3000);
      expect({ shown: use() !== null, focused: document.activeElement === use() }).toEqual({
        shown: true,
        focused: true,
      });
    });

    test("a second refusal puts the focus on the new Try again", async () => {
      await pressRetry([null, null]);
      await settleMaybe(() => retry() !== null && document.activeElement === retry(), 3000);
      expect({ shown: retry() !== null, focused: document.activeElement === retry() }).toEqual({
        shown: true,
        focused: true,
      });
    });

    test("an answer with no alerts puts the focus on the content that says so, not the frame or Close", async () => {
      await pressRetry([null, { alerts: [], unavailable: [] }]);
      const EMPTY = { en: "No open alerts.", "pt-BR": "Nenhum alerta aberto." } as const;
      // The focus sits on the content that now shows the answer: it holds the "no alerts" line.
      const onAnswer = () => {
        const at = document.activeElement;
        const frame = dialog();
        return (
          frame !== null &&
          at !== frame &&
          at !== null &&
          frame.contains(at) &&
          (at.textContent ?? "").includes(EMPTY[lang])
        );
      };
      await settleMaybe(onAnswer, 3000);
      expect(onAnswer()).toBe(true);
    });

    test("a focus the person moved to Close while the read ran stays there", async () => {
      let answer: (value: unknown) => void = () => {};
      await pressRetry([null, new Promise((resolve) => (answer = resolve))]);
      const close = dialog()?.querySelector<HTMLElement>("[data-slot=dialog-close]") ?? null;
      expect(close).not.toBeNull();
      await act(async () => close?.focus());
      await act(async () => answer(FOUND));
      await settleMaybe(() => use() !== null, 3000);
      expect({ shown: use() !== null, onClose: document.activeElement === close }).toEqual({
        shown: true,
        onClose: true,
      });
    });
  });
});
