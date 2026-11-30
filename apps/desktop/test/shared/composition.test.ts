import { describe, expect, test } from "bun:test";
import { composing } from "../../src/shared/lib/index.ts";

describe("composing: a key that belongs to an IME or dead-key composition (#5269)", () => {
  test.each([
    ["Enter", { isComposing: true, keyCode: 13 }, true],
    ["Escape", { isComposing: true, keyCode: 27 }, true],
    ["Enter", { isComposing: false, keyCode: 229 }, true],
    ["Escape", { isComposing: false, keyCode: 229 }, true],
    ["Enter", { isComposing: true, keyCode: 229 }, true],
    ["Enter", { isComposing: false, keyCode: 13 }, false],
    ["Escape", { isComposing: false, keyCode: 27 }, false],
  ])("%s with %j is %p", (_key, event, expected) => {
    expect(composing(event)).toBe(expected);
  });
});
