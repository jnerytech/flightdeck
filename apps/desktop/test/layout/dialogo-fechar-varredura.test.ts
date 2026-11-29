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
const OPENING_TAG = /<(DialogContent|SheetContent)\b((?:=>|[^>])*)>/g;

/** The vendored content tags in `text` that do not turn the vendored × off, as `<Tag> at line`. */
function keepsEnglishClose(text: string): string[] {
  return [...text.matchAll(OPENING_TAG)]
    .filter((tag) => !(tag[2] ?? "").includes("showCloseButton={false}"))
    .map((tag) => `<${tag[1]}> at line ${text.slice(0, tag.index).split("\n").length}`);
}

// Issue #4866: the vendored DialogContent and SheetContent draw a × named "Close" in English whatever
// the app language is, so a pt-BR person hears "Close". AppDialogContent names it from the dictionary;
// a sheet that draws its own close button turns the vendored one off.
describe("dialogo-fechar-varredura: no dialog or sheet keeps the English ×", () => {
  test("every vendored content tag outside components/ui turns the vendored × off", () => {
    const found = tsxFiles(SRC).flatMap((file) =>
      keepsEnglishClose(readFileSync(file, "utf8")).map(
        (tag) => `${relative(SRC, file).replaceAll("\\", "/")}: ${tag}`,
      ),
    );
    expect(found).toEqual([]);
  });

  test("the scan reads a tag whose props hold an arrow function", () => {
    const optedOut = "<DialogContent onOpenAutoFocus={(e) => e.x()} showCloseButton={false}>";
    const kept = '\n<SheetContent onCloseAutoFocus={(e) => e.x()} className="w-80">';
    expect(keepsEnglishClose(optedOut)).toEqual([]);
    expect(keepsEnglishClose(kept)).toEqual(["<SheetContent> at line 2"]);
  });
});
