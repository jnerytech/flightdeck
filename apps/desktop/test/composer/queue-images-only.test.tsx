import { afterEach, describe, expect, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ComposerQueue } = await import("../../src/features/sessions/composer-queue.tsx");

afterEach(cleanup);

/**
 * Issue #5061: a queued message that holds only images has no text, so its row was empty and its
 * Edit and Remove buttons were named with nothing after the colon (the row itself still showed "Images: 1").
 */
const IMAGE = { mediaType: "image/png", data: "aGk=" } as const;

const NAMES = {
  en: {
    imagesOnly: "Images: 1",
    edit: "Edit queued message: Images: 1",
    editText: "Edit queued message: later",
    removeText: "Remove from queue: later",
    remove: "Remove from queue: Images: 1",
  },
  "pt-BR": {
    imagesOnly: "Imagens: 1",
    edit: "Editar da fila: Imagens: 1",
    editText: "Editar da fila: later",
    removeText: "Remover da fila: later",
    remove: "Remover da fila: Imagens: 1",
  },
} as const;

function queue(lang: "en" | "pt-BR", text: string) {
  return render(
    <ComposerQueue
      t={translator(lang)}
      queued={[{ text, images: [IMAGE] }]}
      onEdit={() => {}}
      onRemove={() => {}}
    />,
  );
}

describe.each(["en", "pt-BR"] as const)("composer-queue images only (%s)", (lang) => {
  const names = NAMES[lang];

  test("the Edit button of a message with only images is named after its images", () => {
    queue(lang, "");
    expect(screen.queryByRole("button", { name: names.edit }) !== null).toBe(true);
  });

  test("the Remove button of a message with only images is named after its images", () => {
    queue(lang, "");
    expect(screen.queryByRole("button", { name: names.remove }) !== null).toBe(true);
  });

  test("a message with text and an image keeps its text in the button names", () => {
    queue(lang, "later");
    const labels = screen.queryAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(labels).toEqual([names.editText, names.removeText]);
  });
});
