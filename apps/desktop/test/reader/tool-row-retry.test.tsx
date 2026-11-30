import { afterEach, describe, expect, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { ToolRow } = await import("../../src/features/sessions/ui.ts");

afterEach(cleanup);

const DETAIL = {
  name: "Bash",
  input: { command: "ls" },
  result: { content: "the-result-line", isError: false },
  truncated: false,
};

/** A stored tool row whose reads answer in turn: a call, or `null` for a read the host could not answer. */
function row(lang: "en" | "pt-BR", answers: Array<typeof DETAIL | null>) {
  const calls = { count: 0 };
  render(
    <TContext.Provider value={translator(lang)}>
      <ToolRow
        name="Bash"
        input="ls"
        label="Bash"
        load={async () => {
          calls.count += 1;
          return answers.length > 1 ? (answers.shift() ?? null) : (answers[0] ?? null);
        }}
      />
    </TContext.Provider>,
  );
  return calls;
}

const toggle = () => screen.queryByRole("button", { name: /^Bash\b/ }) as HTMLElement | null;
const press = async (el: HTMLElement | null) => {
  expect(el).not.toBeNull();
  await act(async () => {
    el?.focus();
    fireEvent.click(el as HTMLElement);
  });
};
const shown = (text: string) => (document.body.textContent ?? "").includes(text);

// #5128: a call that could not be read was kept as the answer for good, with no way to ask again.
describe("a stored tool row whose call could not be read can be read again (#5128)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const t = translator(lang);
    test(`${lang}: Try again reads the call once more and shows it`, async () => {
      const calls = row(lang, [null, DETAIL]);
      await press(toggle());
      expect(await settleMaybe(() => shown(t("reader.toolMissing")))).toBe(true);
      const again = screen.queryByRole("button", { name: t("reader.retry") });
      expect(again).not.toBeNull();
      await press(again);
      expect(await settleMaybe(() => shown("the-result-line"))).toBe(true);
      expect(calls.count).toBe(2);
    });
    test(`${lang}: closing the row and opening it again asks the host again`, async () => {
      const calls = row(lang, [null, DETAIL]);
      await press(toggle());
      await settleMaybe(() => shown(t("reader.toolMissing")));
      await press(toggle());
      await press(toggle());
      expect(await settleMaybe(() => shown("the-result-line"))).toBe(true);
      expect(calls.count).toBe(2);
    });
    test(`${lang}: a read that fails again keeps the sentence and Try again, with the focus inside the row`, async () => {
      row(lang, [null]);
      await press(toggle());
      await settleMaybe(() => shown(t("reader.toolMissing")));
      await press(screen.queryByRole("button", { name: t("reader.retry") }));
      await settleMaybe(() => shown(t("reader.toolMissing")));
      expect(screen.queryByRole("button", { name: t("reader.retry") })).not.toBeNull();
      const figure = screen.queryByRole("figure", { name: "Bash" });
      expect(
        figure?.contains(document.activeElement) ?? false,
        `the focus is on ${document.activeElement?.tagName}`,
      ).toBe(true);
    });
  }
});
