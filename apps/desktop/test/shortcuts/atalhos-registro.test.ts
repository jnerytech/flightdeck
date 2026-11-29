import { describe, expect, test } from "bun:test";
import { boardKey } from "../../src/features/board/domain/board-keys.ts";
import {
  CHORD_TIMEOUT_MS,
  type ChordState,
  chordStep,
  isMac,
  type KeyLike,
  keysLabel,
  NO_CHORD,
  SHORTCUTS,
  type ShortcutAction,
  shortcutOf,
} from "../../src/features/shortcuts/domain/shortcuts.ts";
import { tabIntent } from "../../src/features/tabs/index.ts";
import { translator } from "../../src/i18n/index.ts";

const key = (k: string, extra: Partial<KeyLike> = {}): KeyLike => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  typing: false,
  ...extra,
});

const ACTIONS: ShortcutAction[] = [
  "palette",
  "help",
  "back",
  "forward",
  "next-client",
  "go-sessions",
  "go-needs-you",
  "go-projects",
  "go-costs",
  "go-activity",
  "go-settings",
];

describe("atalhos-registro: the registry", () => {
  test("every id is unique, every action has one shortcut, and every shortcut has keys", () => {
    const ids = SHORTCUTS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const action of ACTIONS) {
      expect(SHORTCUTS.filter((s) => s.action === action)).toHaveLength(1);
    }
    expect(SHORTCUTS.every((s) => s.keys.length > 0)).toBe(true);
  });

  test("the go-to chords are a letter then a letter", () => {
    const chords = ACTIONS.filter((a) => a.startsWith("go-")).map((a) => shortcutOf(a));
    expect(chords.map((c) => c?.keys)).toEqual([
      ["g", "s"],
      ["g", "n"],
      ["g", "p"],
      ["g", "c"],
      ["g", "a"],
      ["g", ","],
    ]);
    expect(chords.every((c) => c?.chord === true)).toBe(true);
  });

  test("the labels read for the platform: Ctrl or ⌘, + between keys, a space in a chord", () => {
    const palette = shortcutOf("palette");
    expect(palette && keysLabel(palette, false)).toBe("Ctrl+K");
    expect(palette && keysLabel(palette, true)).toBe("⌘K");
    const next = shortcutOf("next-client");
    expect(next && keysLabel(next, false)).toBe("Alt+Shift+C");
    const projects = shortcutOf("go-projects");
    expect(projects && keysLabel(projects, false)).toBe("g p");
    const help = shortcutOf("help");
    expect(help && keysLabel(help, false)).toBe("?");
  });

  test("the shortcuts the screens handle themselves are listed too, without an action", () => {
    const own = SHORTCUTS.filter((s) => s.action === undefined).map((s) => s.id);
    expect(own).toEqual(expect.arrayContaining(["list-next", "list-previous", "approve", "deny"]));
  });

  test("Alt+1 to Alt+7 pick the views of a session page, in a group of their own, handled by the page (issue #107)", () => {
    const views = SHORTCUTS.find((s) => s.id === "view-number");
    expect(views?.keys).toEqual(["Alt", "1…7"]);
    expect(views?.group).toBe("views");
    expect(views?.action).toBeUndefined();
    expect(views?.label).toBe("shortcuts.viewNumber");
    expect(views && keysLabel(views, false)).toBe("Alt+1…7");
    // Ctrl+` switches between the Terminal and the Conversation of the page.
    const terminal = SHORTCUTS.find((s) => s.id === "view-terminal");
    expect(terminal?.keys).toEqual(["Ctrl", "`"]);
    expect(terminal?.group).toBe("views");
    expect(terminal?.action).toBeUndefined();
    expect(terminal?.label).toBe("shortcuts.viewTerminal");
    expect(terminal && keysLabel(terminal, true)).toBe("Ctrl+`");
    // Ctrl+1 to 9 stay with the app's tabs: the views took the Alt keys.
    expect(SHORTCUTS.find((s) => s.id === "tab-number")?.keys).toEqual(["Mod", "1…9"]);
  });

  test("the wand's Ctrl or ⌘+I is on the sheet, handled by the field and not by an action", () => {
    const wand = SHORTCUTS.find((s) => s.id === "assist-field");
    expect(wand?.keys).toEqual(["Mod", "I"]);
    expect(wand?.group).toBe("general");
    expect(wand?.action).toBeUndefined();
    expect(wand?.label).toBe("shortcuts.assistField");
    expect(wand && keysLabel(wand, false)).toBe("Ctrl+I");
    expect(wand && keysLabel(wand, true)).toBe("⌘I");
  });
});

describe("atalhos-registro: the chords", () => {
  test("g then a letter runs the go-to; the first key is consumed, the second too", () => {
    const first = chordStep(NO_CHORD, key("g"), 1000);
    expect(first).toEqual({ state: { pending: "g", at: 1000 }, action: null, consumed: true });
    const second = chordStep(first.state, key("s"), 1200);
    expect(second).toEqual({ state: NO_CHORD, action: "go-sessions", consumed: true });
    expect(chordStep({ pending: "g", at: 0 }, key("n"), 10).action).toBe("go-needs-you");
    expect(chordStep({ pending: "g", at: 0 }, key("c"), 10).action).toBe("go-costs");
    expect(chordStep({ pending: "g", at: 0 }, key("a"), 10).action).toBe("go-activity");
    expect(chordStep({ pending: "g", at: 0 }, key(","), 10).action).toBe("go-settings");
  });

  test("an unknown second key cancels the chord and is left to the page", () => {
    expect(chordStep({ pending: "g", at: 0 }, key("x"), 10)).toEqual({
      state: NO_CHORD,
      action: null,
      consumed: false,
    });
  });

  test("a second key after the timeout is not a chord", () => {
    const late = chordStep({ pending: "g", at: 0 }, key("s"), CHORD_TIMEOUT_MS + 1);
    expect(late).toEqual({ state: NO_CHORD, action: null, consumed: false });
    const inTime = chordStep({ pending: "g", at: 0 }, key("s"), CHORD_TIMEOUT_MS);
    expect(inTime.action).toBe("go-sessions");
  });

  test("g again starts over, Shift alone keeps the chord, Escape drops it", () => {
    const again = chordStep({ pending: "g", at: 0 }, key("g"), 500);
    expect(again.state).toEqual({ pending: "g", at: 500 });
    const shift = chordStep({ pending: "g", at: 0 }, key("Shift"), 500);
    expect(shift).toEqual({ state: { pending: "g", at: 0 }, action: null, consumed: false });
    expect(chordStep({ pending: "g", at: 0 }, key("Escape"), 500).state).toEqual(NO_CHORD);
  });

  test("? opens the sheet; nothing fires while typing or with Ctrl, ⌘ or Alt held", () => {
    expect(chordStep(NO_CHORD, key("?"), 0)).toEqual({
      state: NO_CHORD,
      action: "help",
      consumed: true,
    });
    const typing: ChordState = { pending: "g", at: 0 };
    expect(chordStep(typing, key("s", { typing: true }), 1)).toEqual({
      state: NO_CHORD,
      action: null,
      consumed: false,
    });
    expect(chordStep(NO_CHORD, key("?", { typing: true }), 0).action).toBeNull();
    expect(chordStep(NO_CHORD, key("g", { ctrlKey: true }), 0).consumed).toBe(false);
    expect(chordStep(NO_CHORD, key("g", { metaKey: true }), 0).state).toEqual(NO_CHORD);
    expect(chordStep(NO_CHORD, key("g", { altKey: true }), 0).state).toEqual(NO_CHORD);
  });
});

describe("atalhos-registro: the platform", () => {
  test("a Mac is told by its platform name; anything else, or nothing, is not", () => {
    expect(isMac({ platform: "MacIntel" })).toBe(true);
    expect(isMac({ platform: "Win32" })).toBe(false);
    expect(isMac({})).toBe(false);
    expect(isMac(undefined)).toBe(false);
  });
});

// #4117: the sheet tells what Ctrl+Tab does and lists every tab key the app answers.
describe("atalhos-registro: the tab keys", () => {
  /** Every key the tab shortcuts could answer, with and without Shift, as the registry spells it. */
  const CANDIDATES = [
    ..."abcdefghijklmnopqrstuvwxyz0123456789\\/,.;'[]-=`".split(""),
    "Tab",
    "PageUp",
    "PageDown",
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
    "Home",
    "End",
    "Enter",
    "Escape",
  ];

  /** The registry's spelling of a key: a letter in capitals, the digits as the range. */
  const spelled = (k: string) => (/^[1-9]$/.test(k) ? "1…9" : k.length === 1 ? k.toUpperCase() : k);

  // Shift on a key that does the same without it (Ctrl+Shift+W) is no key of its own.
  const answered = CANDIDATES.flatMap((k) =>
    [false, true]
      .filter((shift) => {
        const intent = tabIntent(k, shift);
        return (
          intent !== null &&
          (!shift || JSON.stringify(intent) !== JSON.stringify(tabIntent(k, false)))
        );
      })
      .map((shift) => ({ k, shift })),
  );

  test("the table of candidate keys finds the tab shortcuts the app answers", () => {
    expect(answered.length).toBeGreaterThanOrEqual(15);
  });

  test("every key the tab shortcuts answer has a row of the tabs group", () => {
    const missing = answered
      .map(({ k, shift }) => ["Mod", ...(shift ? ["Shift"] : []), spelled(k)])
      .filter(
        (keys) => !SHORTCUTS.some((s) => s.group === "tabs" && s.keys.join("+") === keys.join("+")),
      )
      .map((keys) => keys.join("+"));
    // The digits are one row for the whole range, however many keys answer.
    expect([...new Set(missing)]).toEqual([]);
  });

  test("Ctrl+Tab is told as the last-used tab or the next tab by the order setting, and Ctrl+Shift+Tab the other way, in both languages", () => {
    const next = SHORTCUTS.find((s) => s.keys.join("+") === "Mod+Tab");
    const previous = SHORTCUTS.find((s) => s.keys.join("+") === "Mod+Shift+Tab");
    const en = translator("en");
    const pt = translator("pt-BR");
    // The default order is most recently used; "Tab order" is the next tab (#4117, code review).
    expect(en(next?.label ?? "shortcuts.title")).toMatch(/last tab you used.*next tab.*Tab order/i);
    expect(pt(next?.label ?? "shortcuts.title")).toMatch(
      /última aba usada.*próxima aba.*Ordem das abas/i,
    );
    expect(en(previous?.label ?? "shortcuts.title")).toMatch(
      /used longest ago.*previous tab.*Tab order/i,
    );
    expect(pt(previous?.label ?? "shortcuts.title")).toMatch(
      /usada há mais tempo.*aba anterior.*Ordem das abas/i,
    );
  });
});

// #4837: the sheet lists every key the board answers, and the tiles' Alt+arrows.
describe("atalhos-registro: the board and tile keys", () => {
  const CARDS = [["a1", "a2", "a3"], ["b1"]];
  const CANDIDATES = [
    ..."abcdefghijklmnopqrstuvwxyz0123456789".split(""),
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
    "Home",
    "End",
    "Escape",
    "Enter",
    "ContextMenu",
    "F10",
    "Delete",
    "Backspace",
    "Tab",
    " ",
    "PageUp",
    "PageDown",
    ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""),
  ];
  /** The registry's spelling of what a key does on a card: one row per kind of key. */
  const rowOf = (k: string, shift: boolean): string => {
    if (k === "ContextMenu" || k === "F10") return "Shift+F10";
    if (k.startsWith("Arrow")) return shift ? "Shift+←↑↓→" : "←↑↓→";
    if (k === "Home" || k === "End") return shift ? "Shift+←↑↓→" : "Home / End";
    return k === "Escape" ? "Esc" : k;
  };
  const answered = CANDIDATES.flatMap((k) =>
    [false, true]
      .filter(
        (shiftKey) =>
          boardKey(
            CARDS,
            "a2",
            { key: k, shiftKey, ctrlKey: false, metaKey: false, altKey: false },
            false,
          ) !== null,
      )
      .map((shiftKey) => rowOf(k, shiftKey)),
  );

  test("the table of candidate keys finds the keys the board answers", () => {
    expect([...new Set(answered)].sort()).toEqual(
      ["Esc", "Home / End", "Shift+F10", "Shift+←↑↓→", "m", "s", "x", "←↑↓→"].sort(),
    );
  });

  test("every key a board card answers has a row of the board group", () => {
    const listed = SHORTCUTS.filter((s) => s.group === "board").map((s) => s.keys.join("+"));
    expect([...new Set(answered)].filter((keys) => !listed.includes(keys)).sort()).toEqual([]);
  });

  test("Alt with the arrows moves between the session tiles, and the sheet says so", () => {
    const tiles = SHORTCUTS.find((s) => s.keys.join("+") === "Alt+←↑↓→");
    expect(tiles?.group).toBe("navigation");
    expect(tiles?.action).toBeUndefined();
  });
});
