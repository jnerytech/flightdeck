import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";

registerDom();
const { cleanup, render } = await import("@testing-library/react");
const { Page } = await import("../../src/shared/layout/page.tsx");

afterEach(cleanup);

const LONG = `host · main · /work/${"very-long-folder-name-".repeat(6)}api`;

// Issue #5203: a subtitle names a path, an address or a branch, one unbroken word that ran past the header
// at 360 px (the host page, #4764, and the project page both hit it). happy-dom has no layout: the rule
// is the `wrap-anywhere` class on the subtitle line, which every screen shares.
describe("page subtitle: a long unbroken word breaks inside the header", () => {
  test("the subtitle line carries the wrap rule", () => {
    const { container } = render(
      <Page title="api" subtitle={LONG}>
        corpo
      </Page>,
    );
    const line = [...container.querySelectorAll("[data-slot=page-header] p")].find(
      (p) => p.textContent === LONG,
    );
    expect(line?.classList.contains("wrap-anywhere") ?? false).toBe(true);
  });
});
