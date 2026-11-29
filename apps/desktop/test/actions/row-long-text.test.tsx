import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ActionsPage } = await import("../../src/features/actions/page.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

/**
 * #4988: a long unbroken name, description, secret list, parameter list or ssh destination ran past
 * the row at 360 px. happy-dom has no layout, so the test reads the classes and the stylesheet.
 */
const long = (word: string) => `${word}-${"x".repeat(80)}`;
const action = {
  name: long("name"),
  description: long("description"),
  source: "app",
  projectId: "p1",
  host: null,
  ssh: long("ssh"),
  run: ["./go.sh"],
  cwd: null,
  env: {},
  params: { [long("param")]: { pattern: ".*" } },
  timeoutS: 60,
  approval: "ask",
  tags: [],
  secrets: { values: [long("secret")], files: [] },
  trusted: true,
  changed: [long("changed")],
  hash: "h",
};
const WRAPS = /\b(?:action-text|break-words|wrap-anywhere|break-all)\b/;
const css = (() => {
  try {
    return readFileSync(join(import.meta.dir, "../../src/styles/actions.css"), "utf8");
  } catch {
    return ""; // the stylesheet is not written yet: the test below fails by assertion
  }
})();

describe.each(["en", "pt-BR"] as const)("a long action row (%s)", (language) => {
  test("every line of the row breaks inside it", async () => {
    const host = await fakeHostStore(
      { "actions.list": () => ({ actions: [action], errors: [] }) },
      { hostId: "h1", language, fallback: {} },
    );
    host.store.i18n.start();
    render(<ActionsPage store={host.store} hostId="h1" projectId="p1" projectName="api" />);
    await settleMaybe(() => screen.queryByText(action.name) !== null, 3000);
    const classOf = (text: string) => screen.queryByText(new RegExp(text))?.className ?? "";
    expect({
      name: WRAPS.test(classOf(action.name)),
      description: WRAPS.test(classOf(action.description)),
      secrets: WRAPS.test(classOf("secret-x")),
      params: WRAPS.test(classOf("param-x")),
      changed: WRAPS.test(classOf("changed-x")),
      ssh: /\baction-badge\b/.test(classOf("ssh-x")),
    }).toEqual({
      name: true,
      description: true,
      secrets: true,
      params: true,
      changed: true,
      ssh: true,
    });
  });

  test("the stylesheet breaks a word anywhere for the text and the destination badge", () => {
    expect({
      text: /@utility action-text \{[^}]*overflow-wrap:\s*anywhere/.test(css),
      // The Badge's own `whitespace-nowrap` has the same specificity as a bare utility and comes later.
      badge:
        /@utility action-badge \{[\s\S]*&\[data-slot="badge"\]\s*\{[^}]*white-space:\s*normal[^}]*overflow-wrap:\s*anywhere/.test(
          css,
        ),
    }).toEqual({ text: true, badge: true });
  });
});
