import { describe, expect, test } from "bun:test";
import type { InboxEntry } from "../../src/features/inbox/domain/inbox.ts";
import { requestLink } from "../../src/features/inbox/domain/request-link.ts";
import { InboxSlice } from "../../src/features/inbox/index.ts";
import { DEFAULT_NOTIFY_PREFS, type NotifyPrefs } from "../../src/features/notifications/index.ts";

/**
 * A notification center over stand-ins: what the system showed, the badges the taskbar was told,
 * the keys of what waits, the hosts that are up, and the storage the entries are kept in.
 */
function inbox(
  over: {
    prefs?: Partial<NotifyPrefs>;
    shown?: boolean;
    /** The platform's notify rejects (the permission plugin failed). */
    showFails?: boolean;
    saved?: string;
    badgeFails?: boolean;
    /** The storage refuses a write (full, or a private window). */
    saveFails?: boolean;
  } = {},
) {
  let entries: InboxEntry[] = [];
  let waiting: string[] = [];
  const online = new Set<string>(["h"]);
  const shown: string[] = [];
  const badges: number[] = [];
  const kept = new Map<string, string>(over.saved ? [["flightdeck.inbox", over.saved]] : []);
  let refusing = over.saveFails ?? false;
  const slice = new InboxSlice({
    storage: {
      getItem: (key) => kept.get(key) ?? null,
      setItem: (key, value) => {
        if (refusing) throw new Error("QuotaExceededError");
        kept.set(key, value);
      },
    },
    entries: () => entries,
    setEntries: (next) => {
      entries = next;
    },
    prefs: () => ({ ...DEFAULT_NOTIFY_PREFS, ...over.prefs }),
    soundFile: () => null,
    waiting: () => waiting,
    hostOnline: (id) => online.has(id),
    now: () => Date.parse("2026-11-11T12:00:00Z"),
    show: async (n) => {
      shown.push(n.title);
      if (over.showFails) throw new Error("the permission plugin failed");
      return over.shown ?? true;
    },
    setBadge: async (count) => {
      badges.push(count);
      if (over.badgeFails) throw new Error("the taskbar refused");
    },
    t: () => ((key: string) => key) as never,
  });
  let plays = 0;
  slice.soundPlayer = () => void plays++;
  return {
    slice,
    entries: () => entries,
    shown,
    badges,
    plays: () => plays,
    kept,
    /** The storage refuses writes from now on (or keeps them again). */
    refuse: (on: boolean) => {
      refusing = on;
    },
    wait: (keys: string[]) => {
      waiting = keys;
      slice.rememberWaiting();
    },
    hostDown: () => online.delete("h"),
  };
}

describe("inbox slice", () => {
  test("a notification reaches the bell, the system and the sound by what the person chose", () => {
    const on = inbox({ prefs: { sound: { mode: "system", volume: 0.5, fileName: null } } });
    on.slice.notify({ title: "a", body: "b", about: { subject: "s", host: "alfa", ask: "q" } });
    expect(on.entries().map((e) => [e.title, e.subject, e.host, e.ask, e.read])).toEqual([
      ["a", "s", "alfa", "q", false],
    ]);
    expect([on.shown, on.plays()]).toEqual([["a"], 1]);

    const off = inbox({ prefs: { enabled: false } });
    off.slice.notify({ title: "a", body: "b" });
    expect(off.entries()).toHaveLength(1);
    expect([off.shown, off.plays()]).toEqual([[], 0]);
  });

  test("a muted source is told to no one, and a switched-off event neither", () => {
    const muted = inbox({ prefs: { mutedHosts: ["h"] } });
    muted.slice.notify({ title: "a", body: "" }, undefined, undefined, {
      event: "other",
      hostId: "h",
    });
    const switched = inbox({
      prefs: { events: { ...DEFAULT_NOTIFY_PREFS.events, "turn-finished": false } },
    });
    switched.slice.notify({ title: "a", body: "", event: "turn-finished" });
    expect([muted.entries(), muted.shown, switched.entries(), switched.shown]).toEqual([
      [],
      [],
      [],
      [],
    ]);
  });

  test("an entry keeps its route and fallback, the newest first, and is saved", () => {
    const w = inbox();
    w.slice.notify({ title: "first", body: "" });
    w.slice.notify(
      { title: "second", body: "" },
      { name: "settings", section: "backup" },
      "https://pr",
    );
    expect(w.entries().map((e) => e.title)).toEqual(["second", "first"]);
    expect(w.entries()[0]?.route).toEqual({ name: "settings", section: "backup" });
    expect(w.entries()[0]?.fallbackUrl).toBe("https://pr");
    w.slice.markAllRead();
    expect(
      JSON.parse(w.kept.get("flightdeck.inbox") ?? "[]").every((e: InboxEntry) => e.read),
    ).toBe(true);
  });

  test("load brings back what a previous run kept", () => {
    const saved = JSON.stringify([
      { id: "e1", at: "2026-11-10T10:00:00.000Z", title: "old", body: "", read: false },
    ]);
    const w = inbox({ saved });
    w.slice.load();
    expect(w.entries().map((e) => e.title)).toEqual(["old"]);
  });

  test("read, unread, dismiss and clear change the entries and the badge", async () => {
    const w = inbox();
    w.slice.notify({ title: "a", body: "", about: { subject: "s1", host: "h", group: "g1" } });
    w.slice.notify({ title: "b", body: "", about: { subject: "s2", host: "h", group: "g2" } });
    const [b, a] = w.entries().map((e) => e.id) as [string, string];
    expect(w.badges.at(-1)).toBe(2);
    w.slice.markRead(a);
    expect(w.badges.at(-1)).toBe(1);
    w.slice.markUnread([a]);
    expect(w.badges.at(-1)).toBe(2);
    w.slice.dismiss([b]);
    expect(w.entries().map((e) => e.id)).toEqual([a]);
    w.slice.clear();
    expect([w.entries(), w.badges.at(-1)]).toEqual([[], 0]);
  });

  test("the badge is told only when the count changes, and again on request", () => {
    const w = inbox();
    w.slice.syncBadge();
    w.slice.resendBadge();
    expect(w.badges).toEqual([]);
    w.slice.notify({ title: "a", body: "" });
    w.slice.syncBadge();
    w.slice.resendBadge();
    expect(w.badges).toEqual([1, 1]);
  });

  test("a taskbar that refuses the badge does not stop the notification", async () => {
    const w = inbox({ badgeFails: true });
    w.slice.notify({ title: "a", body: "" });
    w.slice.resendBadge();
    // The refusals are caught in microtasks: let them run before the checks.
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect([w.entries().length, w.badges]).toEqual([1, [1, 1]]);
  });

  test("a request answered since it was sent leaves the bell, one never seen waiting does not", () => {
    const w = inbox();
    const link = requestLink("h", "r1");
    w.slice.notify({ title: "ask", body: "", link, about: { subject: "s", host: "h" } });
    w.slice.notify({
      title: "ask2",
      body: "",
      link: requestLink("h", "r2"),
      about: { subject: "s", host: "h" },
    });
    expect(w.slice.visible()).toHaveLength(2);
    w.wait(["h/r1"]);
    expect(w.slice.requestAnswered("h", "r1")).toBe(false);
    w.wait([]);
    expect(w.slice.requestAnswered("h", "r1")).toBe(true);
    expect(w.slice.requestAnswered("h", "r2")).toBe(false);
    expect(w.slice.visible().map((e) => e.title)).toEqual(["ask2"]);
    w.hostDown();
    expect(w.slice.requestAnswered("h", "r1")).toBe(false);
  });

  test("the test notification says whether the system showed it, and rings only when it did", async () => {
    const shown = inbox({ shown: true });
    expect(await shown.slice.sendTest()).toBe("delivered");
    expect([shown.shown, shown.plays()]).toEqual([["notify.testTitle"], 1]);
    const blocked = inbox({ shown: false });
    expect(await blocked.slice.sendTest()).toBe("blocked");
    expect(blocked.plays()).toBe(0);
  });

  test("a test notification whose send fails reads as blocked, with no sound (#4665)", async () => {
    const failing = inbox({ showFails: true });
    const answer = await failing.slice.sendTest().catch(() => "rejected");
    expect(answer).toBe("blocked");
    expect(failing.plays()).toBe(0);
  });

  test("a system notification that fails to show leaves no unhandled rejection", async () => {
    const loose: unknown[] = [];
    const catcher = (reason: unknown) => void loose.push(reason);
    process.on("unhandledRejection", catcher);
    try {
      const failing = inbox({ showFails: true });
      failing.slice.notify({ title: "a", body: "" });
      // A rejection is reported once the microtasks are done: let the event loop turn.
      await new Promise((done) => setImmediate(done));
      expect([failing.entries().length, loose.length]).toEqual([1, 0]);
    } finally {
      process.off("unhandledRejection", catcher);
    }
  });

  test("a storage that refuses the save still shows, sounds and keeps the notification in the bell", () => {
    const full = inbox({
      saveFails: true,
      prefs: { sound: { mode: "system", volume: 0.5, fileName: null } },
    });
    expect(() => full.slice.notify({ title: "a", body: "" })).not.toThrow();
    expect([full.entries().map((e) => e.title), full.shown, full.plays()]).toEqual([
      ["a"],
      ["a"],
      1,
    ]);
  });

  test("marking, dismissing and clearing do not throw when the storage refuses the save", () => {
    const full = inbox({ saveFails: true });
    full.slice.notify({ title: "a", body: "" });
    const id = full.entries()[0]?.id ?? "";
    expect(() => full.slice.markRead(id)).not.toThrow();
    expect(full.entries()[0]?.read).toBe(true);
    expect(() => full.slice.dismiss([id])).not.toThrow();
    expect(full.entries()).toHaveLength(0);
  });

  test("the slice says its last write was refused, and says no more once one is kept (#5352)", () => {
    const w = inbox();
    w.slice.notify({ title: "a", body: "" });
    const id = w.entries()[0]?.id ?? "";
    expect(w.slice.unsaved).toBe(false);
    w.refuse(true);
    w.slice.markRead(id);
    expect(w.slice.unsaved).toBe(true);
    w.slice.markUnread(id);
    expect(w.slice.unsaved).toBe(true);
    w.refuse(false);
    w.slice.markRead(id);
    expect(w.slice.unsaved).toBe(false);
  });

  test("a refused notification, dismissal and clear each leave the slice unsaved (#5352)", () => {
    const full = inbox({ saveFails: true });
    full.slice.notify({ title: "a", body: "" });
    expect(full.slice.unsaved).toBe(true);
    full.refuse(false);
    full.slice.markAllRead();
    expect(full.slice.unsaved).toBe(false);
    full.refuse(true);
    full.slice.clear();
    expect(full.slice.unsaved).toBe(true);
  });
});
