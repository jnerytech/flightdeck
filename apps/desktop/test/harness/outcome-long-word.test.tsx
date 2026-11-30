import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";
import { act, cleanup, FEATURES, fireEvent, render, screen, setup } from "./setup-ui-setup.tsx";

// The set-up helper registers the DOM before the imports below.
const { AppStore } = await import("../../src/lib/app-store.ts");
const { HarnessShare } = await import("../../src/features/harness/harness-share.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

/**
 * #5058: the outcome of Share and of Set up (a template title, the written paths, a refusal that quotes a path) is one
 * line of text with no spaces to break at. At 360 px it keeps its whole width and runs past the panel unless it
 * breaks inside its words. happy-dom has no layout, so the test asserts the class.
 */
const LONG = "a-very-long-template-name-".repeat(3);
const LONG_PATH = `.claude/agents/${"a-very-long-agent-name-".repeat(3)}.md`;
const WORDS = {
  en: {
    share: "Share as template",
    name: "Template name",
    go: "Share",
    set: "Set up Claude Code",
    apply: "Apply the setup",
    draft: "Draft with Claude",
  },
  "pt-BR": {
    share: "Compartilhar como modelo",
    name: "Nome do modelo",
    go: "Compartilhar",
    set: "Configurar o Claude Code",
    apply: "Aplicar a configuração",
    draft: "Rascunhar com o Claude",
  },
} as const;

/** The paragraph inside a live region (status or alert) whose text holds `part`. */
const outcome = (role: "status" | "alert", part: string) =>
  [...document.querySelectorAll(`[role="${role}"] p`)].find((p) => p.textContent?.includes(part)) ??
  null;
const wraps = (el: Element | null) => el?.className.includes("wrap-anywhere") === true;

describe.each(["en", "pt-BR"] as const)(
  "the Harness outcome lines break inside words (%s)",
  (lang) => {
    const w = WORDS[lang];

    async function share(answer: object) {
      const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
      await store.i18n.setLang(lang);
      store.hostRequest = (async () => answer) as never;
      render(<HarnessShare store={store} hostId="h1" path="/work/api" />);
      await act(async () => fireEvent.click(await screen.findByRole("button", { name: w.share })));
      await act(async () =>
        fireEvent.change(await screen.findByLabelText(w.name), { target: { value: "Shop" } }),
      );
      await act(async () => fireEvent.click(await screen.findByRole("button", { name: w.go })));
    }

    test("a shared template's long title", async () => {
      await share({ ok: true, data: { id: "x", title: LONG, files: ["CLAUDE.md"], bytes: 9 } });
      expect(await settleMaybe(() => outcome("status", LONG) !== null)).toBe(true);
      expect(wraps(outcome("status", LONG))).toBe(true);
    });

    test("a refused share that quotes a long path", async () => {
      await share({ ok: false, code: "invalid_state", message: LONG_PATH });
      expect(await settleMaybe(() => outcome("alert", LONG_PATH) !== null)).toBe(true);
      expect(wraps(outcome("alert", LONG_PATH))).toBe(true);
    });

    test("a refused draft that quotes a long path", async () => {
      const { view } = setup({
        language: lang,
        features: [...FEATURES, "harnessDraft"],
        answers: [{ ok: false, code: "invalid_state", message: LONG_PATH }],
      });
      render(view);
      await settleMaybe(() => screen.queryByRole("button", { name: w.set }) !== null);
      await act(async () => fireEvent.click(screen.getByRole("button", { name: w.set })));
      await settleMaybe(() => screen.queryByRole("button", { name: w.draft }) !== null);
      await act(async () => fireEvent.click(screen.getByRole("button", { name: w.draft })));
      const said = () =>
        [...document.querySelectorAll('[role="alertdialog"] p')].find((p) =>
          p.textContent?.includes(LONG_PATH),
        ) ?? null;
      expect(await settleMaybe(() => said() !== null)).toBe(true);
      expect(wraps(said())).toBe(true);
    });

    test("a set-up that wrote a long path", async () => {
      const { view } = setup({
        language: lang,
        trusted: true,
        answers: [{ ok: true, data: { written: [LONG_PATH] } }],
      });
      render(view);
      await settleMaybe(() => screen.queryByRole("button", { name: w.set }) !== null);
      await act(async () => fireEvent.click(screen.getByRole("button", { name: w.set })));
      await settleMaybe(() => screen.queryByRole("button", { name: w.apply }) !== null);
      await act(async () => fireEvent.click(screen.getByRole("button", { name: w.apply })));
      expect(await settleMaybe(() => outcome("status", LONG_PATH) !== null)).toBe(true);
      expect(wraps(outcome("status", LONG_PATH))).toBe(true);
    });
  },
);
