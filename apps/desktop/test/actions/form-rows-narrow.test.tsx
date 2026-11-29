import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ActionsPage } = await import("../../src/features/actions/page.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

/**
 * #4993: the variable and parameter rows of the form are one line each, so at 360 px a parameter's
 * three fields are about 70 px wide. The rows wrap their fields instead. happy-dom has no layout:
 * the test reads the class of a row and the stylesheet.
 */
const WORDS = {
  en: {
    create: "New action",
    addVar: "Add variable",
    addParam: "Add parameter",
    varName: "Variable name 1",
    paramName: "Parameter name 1",
  },
  "pt-BR": {
    create: "Nova ação",
    addVar: "Adicionar variável",
    addParam: "Adicionar parâmetro",
    varName: "Nome da variável 1",
    paramName: "Nome do parâmetro 1",
  },
} as const;
const css = (() => {
  try {
    return readFileSync(join(import.meta.dir, "../../src/styles/actions.css"), "utf8");
  } catch {
    return ""; // the rule is not written yet: the test below fails by assertion
  }
})();

describe.each(["en", "pt-BR"] as const)("the action form rows at 360 px (%s)", (language) => {
  const w = WORDS[language];
  test("a variable row and a parameter row wrap their fields", async () => {
    const host = await fakeHostStore(
      { "actions.list": () => ({ actions: [], errors: [] }) },
      { hostId: "h1", language, fallback: {} },
    );
    host.store.i18n.start();
    render(<ActionsPage store={host.store} hostId="h1" projectId="p1" projectName="api" />);
    const press = (name: string) =>
      act(async () => {
        const button = screen.queryByRole("button", { name });
        expect(button).not.toBeNull();
        fireEvent.click(button as HTMLElement);
      });
    await settleMaybe(() => screen.queryByRole("button", { name: w.create }) !== null, 3000);
    await press(w.create);
    await press(w.addVar);
    await press(w.addParam);
    const rowOf = (label: string) => screen.queryByLabelText(label)?.parentElement?.className ?? "";
    expect({
      variable: /\baction-form-row\b/.test(rowOf(w.varName)),
      parameter: /\baction-form-row\b/.test(rowOf(w.paramName)),
    }).toEqual({ variable: true, parameter: true });
  });
});

test("the stylesheet lets a row wrap and gives its fields a width to wrap at", () => {
  expect({
    wraps: /@utility action-form-row \{[^}]*flex-wrap:\s*wrap/.test(css),
    basis: /flex:\s*1 1 \d+(?:\.\d+)?rem/.test(css),
  }).toEqual({ wraps: true, basis: true });
});
