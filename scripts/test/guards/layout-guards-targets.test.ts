import { describe, expect, test } from "bun:test";
import { layoutFindings } from "../../lib/styles/layout-guards.ts";
import { judge } from "../../lib/styles/layout-ratchet.ts";
import { installLayoutStubs, page, rules } from "./layout-guards-setup.ts";

installLayoutStubs();

/** The target-size guard (#5411 to #5414): no checkbox, radio or switch renders under 24 px. */
describe("layout-guards: a checkbox, a radio and a switch are targets of at least 24 px", () => {
  test("a 13 px checkbox, a 13 px radio and an 18 px switch are each found", () => {
    page(`
      <div data-slot="panel" data-rect="0,0,400,200">
        <input type="checkbox" data-slot="box" data-rect="0,0,13,13" />
        <input type="radio" data-slot="pick" data-rect="0,30,13,43" />
        <button role="switch" data-slot="switch" data-rect="0,60,32,78"></button>
      </div>`);
    expect(rules().filter((rule) => rule.startsWith("small-target"))).toEqual([
      "small-target: panel > box",
      "small-target: panel > pick",
      "small-target: panel > switch",
    ]);
  });

  test("the finding says how big the control is and what it needs", () => {
    page(`<input type="checkbox" data-slot="box" data-rect="0,0,13,13" />`);
    const found = layoutFindings().filter((finding) => finding.rule === "small-target");
    expect(found.map((finding) => finding.detail)).toEqual(["13 x 13 px, at least 24 x 24"]);
  });

  test("a control that is 24 px or more each way passes, whatever its kind", () => {
    page(`
      <div data-slot="panel" data-rect="0,0,400,200">
        <input type="checkbox" data-slot="box" data-rect="0,0,24,24" />
        <input type="radio" data-slot="pick" data-rect="0,30,30,60" />
        <button role="switch" data-slot="switch" data-rect="0,60,32,84"></button>
      </div>`);
    expect(rules().filter((rule) => rule.startsWith("small-target"))).toEqual([]);
  });

  test("one side under 24 px is enough: a wide but short control is found", () => {
    page(`<button role="switch" data-slot="switch" data-rect="0,0,60,20"></button>`);
    expect(rules()).toEqual(["small-target: switch"]);
  });

  test("a control the person cannot see or reach is not judged: hidden, aria-hidden, screen-reader only", () => {
    page(`
      <div data-slot="panel" data-rect="0,0,400,200">
        <input type="checkbox" data-slot="gone" style="display:none" data-rect="0,0,13,13" />
        <input type="checkbox" data-slot="bubble" aria-hidden="true" data-rect="0,30,13,43" />
        <input type="checkbox" data-slot="sr" style="position:absolute;width:1px;height:1px;clip-path:inset(50%)" data-rect="0,60,1,61" />
      </div>`);
    expect(rules().filter((rule) => rule.startsWith("small-target"))).toEqual([]);
  });

  test("a native control that is not a checkbox or a radio is not judged", () => {
    page(
      `<input type="text" data-slot="name" data-rect="0,0,120,20" /><button data-slot="b" data-rect="0,30,20,50">x</button>`,
    );
    expect(rules().filter((rule) => rule.startsWith("small-target"))).toEqual([]);
  });

  test("it is the contract: it fails a screen with no baseline, as a missing region does", () => {
    const small = {
      rule: "small-target" as const,
      path: "panel > box",
      detail: "13 x 13 px, at least 24 x 24",
    };
    expect(judge("dark en projeto", [small], null).failures).toEqual([
      "dark en projeto: small-target panel > box (13 x 13 px, at least 24 x 24)",
    ]);
  });
});
