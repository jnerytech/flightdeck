import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { PrComments } = await import("../../src/features/review/pr-comments.tsx");
const { RequestError } = await import("../../src/features/hosts/host-connection.ts");

setDefaultTimeout(30_000);
afterEach(cleanup);

// Issue #4807: Try again removes the button that was pressed, and the read ends with the list, an empty
// list or a new error. The keyboard focus fell to the page body; it goes to the panel's first enabled
// button, to the new Try again, or to the panel itself when it holds no button.
const WORDS = {
  en: { retry: "Try again", send: "Send to the agent (1)", empty: "No comments on the PR." },
  "pt-BR": {
    retry: "Tentar de novo",
    send: "Enviar ao agente (1)",
    empty: "Nenhum comentário no PR.",
  },
} as const;

const COMMENT = {
  id: "k1",
  path: "src/a.ts",
  line: 3,
  author: "ana",
  authorAssociation: "MEMBER",
  authorIdentity: null,
  body: "rename this",
  resolved: false,
  kind: "inline",
};

/** The panel whose `pr.comments` answers as `answers` says, in order. */
async function opened(lang: "en" | "pt-BR", answers: Array<"fail" | "list" | "empty">) {
  const queue = [...answers];
  const { store } = await fakeHostStore(
    {
      "pr.comments": () => {
        const next = queue.shift();
        if (next === "fail") throw new RequestError("internal", "host is down");
        return { comments: next === "list" ? [COMMENT] : [] };
      },
    },
    { language: lang },
  );
  render(
    <TContext.Provider value={translator(lang)}>
      <PrComments store={store} hostId="h" cardId="c1" moment="m" />
    </TContext.Provider>,
  );
  expect(
    await settleMaybe(() => screen.queryByRole("button", { name: WORDS[lang].retry }) !== null),
  ).toBe(true);
}

/** What holds the focus: the button's name, or the element's tag when it is no button. */
const focused = () => {
  const el = document.activeElement;
  return el instanceof HTMLButtonElement ? (el.textContent ?? "") : (el?.tagName ?? "none");
};

describe("after Try again on the PR comments the focus lands in the panel (#4807)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const w = WORDS[lang];

    test(`${lang}: the comments arrive and the focus goes to the first button`, async () => {
      await opened(lang, ["fail", "list"]);
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: w.retry })));
      expect(await settleMaybe(() => screen.queryByText("rename this") !== null)).toBe(true);
      expect(focused()).toBe(w.send);
    });

    test(`${lang}: the read fails again and the focus goes to the new Try again`, async () => {
      await opened(lang, ["fail", "fail"]);
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: w.retry })));
      expect(await settleMaybe(() => focused() === w.retry)).toBe(true);
    });

    test(`${lang}: the PR has no comments and the focus goes to the panel`, async () => {
      await opened(lang, ["fail", "empty"]);
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: w.retry })));
      expect(await settleMaybe(() => screen.queryByText(w.empty) !== null)).toBe(true);
      expect(focused()).toBe("DIV");
    });
  }
});
