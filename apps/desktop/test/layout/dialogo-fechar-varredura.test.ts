import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

/** The app's own screens and components; the vendored shadcn ones in components/ui are not ours. */
const SRC = join(import.meta.dir, "../..", "src");

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return path.endsWith(join("components", "ui")) ? [] : tsxFiles(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

/** The opening tag of a vendored dialog or sheet body: props up to the first `>` that is not an arrow. */
const OPENING_TAG = /<(DialogContent|SheetContent)\b((?:[^>]|=>)*)>/g;

// Issue #4866: the vendored DialogContent and SheetContent draw a × named "Close" in English whatever
// the app language is, so a pt-BR person hears "Close". AppDialogContent names it from the dictionary;
// a sheet that draws its own close button turns the vendored one off.
describe("dialogo-fechar-varredura: no dialog or sheet keeps the English ×", () => {
  test("every vendored content tag outside components/ui turns the vendored × off", () => {
    const found = tsxFiles(SRC).flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return [...text.matchAll(OPENING_TAG)]
        .filter((tag) => !(tag[2] ?? "").includes("showCloseButton={false}"))
        .map((tag) => {
          const line = text.slice(0, tag.index).split("\n").length;
          return `${relative(SRC, file).replaceAll("\\", "/")}:${line} <${tag[1]}>`;
        });
    });
    expect(found).toEqual([]);
  });
});
