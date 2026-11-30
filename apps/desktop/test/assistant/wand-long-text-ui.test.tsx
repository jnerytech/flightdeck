import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { ANSWER, click, make, restoreGlobals, screen, type, within } from "./wand-setup.tsx";

setDefaultTimeout(30_000);
afterEach(restoreGlobals);

/**
 * A path or a URL has no space to break at: on a 360 px window a paragraph that only breaks at
 * spaces runs past the panel. happy-dom has no layout, so the tests read the classes (#5121).
 */
const TOKEN = `https://example.com/${"very-long-path-segment-".repeat(5)}end`;
const BREAKS = /(?:^|\s)(?:wrap-anywhere|break-words|break-all)(?:\s|$)/;
const breaks = (el: Element | null | undefined) => BREAKS.test(el?.getAttribute("class") ?? "");

describe.each(["en", "pt-BR"] as const)("wand-long-text-ui (%s)", (language) => {
  const names = { en: "AI suggestion", "pt-BR": "Sugestão da IA" }[language];
  const improve = { en: "Improve with AI", "pt-BR": "Melhorar com IA" }[language];

  test("Before and After break a long unbroken word", async () => {
    await make({ run: () => ({ ...ANSWER, text: `Open ${TOKEN} now` }) }, { language });
    type(`open ${TOKEN}`);
    await click(improve);
    const dialog = await screen.findByRole("dialog", { name: names });
    const paragraphs = Array.from(dialog.querySelectorAll("p")).filter((p) =>
      p.textContent?.includes(TOKEN),
    );
    expect({ found: paragraphs.length, breaking: paragraphs.filter(breaks).length }).toEqual({
      found: 2,
      breaking: 2,
    });
  });

  test("the changes view of several lines breaks a long unbroken word", async () => {
    await make({ run: () => ({ ...ANSWER, text: `Open ${TOKEN}\nnow` }) }, { language });
    type(`open ${TOKEN}\nnow`);
    await click(improve);
    const dialog = await screen.findByRole("dialog", { name: names });
    const changes = within(dialog).queryByRole("group");
    expect(changes).not.toBeNull();
    expect(breaks(changes)).toBe(true);
  });
});
