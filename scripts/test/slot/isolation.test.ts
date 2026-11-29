import { describe, expect, test } from "bun:test";
import { registerDom } from "../../../apps/desktop/test/dom.ts";
import { captureGlobals, reportLeak, restoreGlobals, type Scope } from "../isolation.ts";

registerDom();

/** A stand-in for `globalThis`: the members the isolation looks at, and an environment. */
function fakeScope(): Scope {
  return {
    process: { env: { KEPT: "1", CHANGED: "before" } },
    setTimeout: () => "real setTimeout",
    clearTimeout: () => undefined,
    setInterval: () => "real setInterval",
    clearInterval: () => undefined,
    Date: class RealDate {},
    fetch: () => "real fetch",
  };
}

describe("isolation: what a file leaves in the globals is put back before the next file", () => {
  test("a file that left no change leaves nothing to restore", () => {
    const scope = fakeScope();
    const snapshot = captureGlobals(scope);
    expect(restoreGlobals(snapshot, scope)).toEqual([]);
  });

  test("a timer a file replaced and never put back is the real one again, and is named", () => {
    const scope = fakeScope();
    const real = scope.setTimeout;
    const snapshot = captureGlobals(scope);
    scope.setTimeout = () => "fake setTimeout";
    scope.setInterval = () => "fake setInterval";
    expect(restoreGlobals(snapshot, scope).sort()).toEqual(["setInterval", "setTimeout"]);
    expect(scope.setTimeout).toBe(real);
    expect(scope.setInterval()).toBe("real setInterval");
  });

  test("a fake Date and a fake fetch come back as the real ones", () => {
    const scope = fakeScope();
    const { Date: RealDate, fetch } = scope;
    const snapshot = captureGlobals(scope);
    scope.Date = class FakeDate {};
    scope.fetch = () => "mock";
    expect(restoreGlobals(snapshot, scope).sort()).toEqual(["Date", "fetch"]);
    expect(scope.Date).toBe(RealDate);
    expect(scope.fetch).toBe(fetch);
  });

  test("an environment variable a file added, changed or removed is back as it was", () => {
    const scope = fakeScope();
    const snapshot = captureGlobals(scope);
    scope.process.env.ADDED = "x";
    scope.process.env.CHANGED = "after";
    delete scope.process.env.KEPT;
    expect(restoreGlobals(snapshot, scope).sort()).toEqual([
      "env.ADDED",
      "env.CHANGED",
      "env.KEPT",
    ]);
    expect(scope.process.env).toEqual({ KEPT: "1", CHANGED: "before" });
  });

  test("a variable the Bun runtime adds on Windows when it spawns is left alone and not named (#301)", () => {
    // Nothing in the repository sets NoDefaultCurrentDirectoryInExePath: Bun does, at its first spawn.
    const scope = fakeScope();
    const snapshot = captureGlobals(scope);
    scope.process.env.NoDefaultCurrentDirectoryInExePath = "1";
    scope.process.env.ADDED = "x";
    expect(restoreGlobals(snapshot, scope)).toEqual(["env.ADDED"]);
    expect(scope.process.env.NoDefaultCurrentDirectoryInExePath).toBe("1");
  });

  test("a snapshot is a copy: the environment changed after it does not change it", () => {
    const scope = fakeScope();
    const snapshot = captureGlobals(scope);
    scope.process.env.CHANGED = "after";
    expect(snapshot.env.CHANGED).toBe("before");
  });

  test("a window size a file assigned stops freezing the viewport, and is named", () => {
    const happy = (window as unknown as { happyDOM: { setViewport(v: object): void } }).happyDOM;
    const snapshot = captureGlobals();
    (window as unknown as { innerWidth: number }).innerWidth = 1000;
    expect(restoreGlobals(snapshot)).toContain("innerWidth");
    happy.setViewport({ width: 800, height: 600 });
    expect(window.innerWidth).toBe(800);
    expect(window.matchMedia("(max-width: 959px)").matches).toBe(true);
    happy.setViewport({ width: 1024, height: 768 });
  });

  test("the browser storage and the page body a file filled are empty again, and named", () => {
    const snapshot = captureGlobals();
    localStorage.setItem("flightdeck.hubView", "cards");
    sessionStorage.setItem("flightdeck.tab", "x");
    document.body.innerHTML = "<p>left behind</p>";
    expect(restoreGlobals(snapshot).sort()).toEqual([
      "document.body",
      "localStorage",
      "sessionStorage",
    ]);
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
    expect(document.body.innerHTML).toBe("");
  });
});

describe("isolation: a DOM method a file patched is put back before the next file, and named (#4864)", () => {
  const PROTO_NAMES = (names: string[]) => names.filter((name) => name.includes(".prototype."));

  test("a file that patched no DOM method leaves no prototype name", () => {
    expect(PROTO_NAMES(restoreGlobals(captureGlobals()))).toEqual([]);
  });

  test("a method assigned on HTMLElement.prototype, which Element owns, is named and no longer shadows Element's", () => {
    const snapshot = captureGlobals();
    HTMLElement.prototype.getBoundingClientRect = () => ({ width: 7 }) as DOMRect;
    let named: string[] = [];
    try {
      named = restoreGlobals(snapshot);
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, "getBoundingClientRect");
    }
    expect(named).toContain("HTMLElement.prototype.getBoundingClientRect");
    expect(Object.hasOwn(HTMLElement.prototype, "getBoundingClientRect")).toBe(false);
  });

  test("a member named like an Object.prototype one (toString) that a file added is named and removed", () => {
    const snapshot = captureGlobals();
    HTMLElement.prototype.toString = () => "patched";
    let named: string[] = [];
    try {
      named = restoreGlobals(snapshot);
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, "toString");
    }
    expect(named).toContain("HTMLElement.prototype.toString");
    expect(Object.hasOwn(HTMLElement.prototype, "toString")).toBe(false);
  });

  test("a getter replaced on Element.prototype is the original getter again, and is named", () => {
    const before = Object.getOwnPropertyDescriptor(Element.prototype, "scrollWidth");
    const snapshot = captureGlobals();
    Object.defineProperty(Element.prototype, "scrollWidth", { configurable: true, get: () => 5 });
    let named: string[] = [];
    try {
      named = restoreGlobals(snapshot);
    } finally {
      if (before) Object.defineProperty(Element.prototype, "scrollWidth", before);
    }
    expect(named).toContain("Element.prototype.scrollWidth");
    expect(Object.getOwnPropertyDescriptor(Element.prototype, "scrollWidth")?.get).toBe(
      before?.get,
    );
  });
});

describe("isolation: a leak fails the run unless the mode is warn (#301)", () => {
  test("it throws the line, and in warn mode only prints it", () => {
    const before = process.env.FLIGHTDECK_ISOLATION;
    const printed: unknown[] = [];
    const realError = console.error;
    try {
      delete process.env.FLIGHTDECK_ISOLATION;
      expect(() => reportLeak("isolation: a.test.ts left env.X changed")).toThrow(
        "isolation: a.test.ts left env.X changed",
      );
      process.env.FLIGHTDECK_ISOLATION = "warn";
      console.error = (line: unknown) => void printed.push(line);
      reportLeak("isolation: b.test.ts left env.Y changed");
    } finally {
      console.error = realError;
      if (before === undefined) delete process.env.FLIGHTDECK_ISOLATION;
      else process.env.FLIGHTDECK_ISOLATION = before;
    }
    expect(printed).toEqual(["isolation: b.test.ts left env.Y changed"]);
  });
});
