import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../..");

import { type CacheFiles, carriesDiagnostics, seedCache } from "../../lib/typecheck/tsc-cache.ts";
import { realTempDir } from "../temp-dir.ts";

/** A build info whose run found nothing wrong (a file with no entry has no diagnostics). */
const CLEAN = JSON.stringify({ semanticDiagnosticsPerFile: [1, 2] });
/** A build info as tsc writes it after a run that failed: file 3 has a cached TS2307. */
const FAILED = JSON.stringify({
  semanticDiagnosticsPerFile: [1, [3, [{ code: 2307, messageArgs: ["zod"] }]]],
});

/** An in-memory cache: path to its last change in ms, and the text of the files that are not clean. */
function memory(at: Record<string, number>, text: Record<string, string> = {}) {
  const copies: [string, string][] = [];
  const files: CacheFiles = {
    exists: (path) => path in at,
    mtime: (path) => at[path] ?? 0,
    copy: (from, to) => {
      copies.push([from, to]);
    },
    read: (path) => text[path] ?? CLEAN,
  };
  return { files, copies };
}

const C = "node_modules/.cache/tsc";

describe("seedCache", () => {
  test("a build info this checkout lacks comes from the sibling that changed it last", () => {
    const m = memory({
      [`/w/old/${C}/a.tsbuildinfo`]: 100,
      [`/w/new/${C}/a.tsbuildinfo`]: 300,
      [`/w/mid/${C}/a.tsbuildinfo`]: 200,
    });
    const seeded = seedCache({
      root: "/w/me",
      siblings: ["/w/old", "/w/new", "/w/mid"],
      names: ["a.tsbuildinfo"],
      files: m.files,
    });
    expect(seeded).toEqual(["a.tsbuildinfo"]);
    expect(m.copies).toEqual([[`/w/new/${C}/a.tsbuildinfo`, `/w/me/${C}/a.tsbuildinfo`]]);
  });

  test("a build info this checkout already has is never overwritten", () => {
    const m = memory({
      [`/w/me/${C}/a.tsbuildinfo`]: 50,
      [`/w/new/${C}/a.tsbuildinfo`]: 300,
    });
    expect(
      seedCache({ root: "/w/me", siblings: ["/w/new"], names: ["a.tsbuildinfo"], files: m.files }),
    ).toEqual([]);
    expect(m.copies).toEqual([]);
  });

  test("a name no sibling has is left for tsc to build", () => {
    const m = memory({ [`/w/new/${C}/a.tsbuildinfo`]: 300 });
    const seeded = seedCache({
      root: "/w/me",
      siblings: ["/w/new"],
      names: ["a.tsbuildinfo", "b.tsbuildinfo"],
      files: m.files,
    });
    expect(seeded).toEqual(["a.tsbuildinfo"]);
  });
});

describe("a donor that failed (#5277)", () => {
  test("its cached diagnostics are never seeded: the newest clean sibling is used instead", () => {
    const m = memory(
      {
        [`/w/failed/${C}/a.tsbuildinfo`]: 300,
        [`/w/clean/${C}/a.tsbuildinfo`]: 200,
      },
      { [`/w/failed/${C}/a.tsbuildinfo`]: FAILED },
    );
    const seeded = seedCache({
      root: "/w/me",
      siblings: ["/w/failed", "/w/clean"],
      names: ["a.tsbuildinfo"],
      files: m.files,
    });
    expect({ seeded, copies: m.copies }).toEqual({
      seeded: ["a.tsbuildinfo"],
      copies: [[`/w/clean/${C}/a.tsbuildinfo`, `/w/me/${C}/a.tsbuildinfo`]],
    });
  });

  test("with only failed donors nothing is seeded: tsc builds it cold", () => {
    const m = memory(
      { [`/w/failed/${C}/a.tsbuildinfo`]: 300 },
      { [`/w/failed/${C}/a.tsbuildinfo`]: FAILED },
    );
    const seeded = seedCache({
      root: "/w/me",
      siblings: ["/w/failed"],
      names: ["a.tsbuildinfo"],
      files: m.files,
    });
    expect({ seeded, copies: m.copies }).toEqual({ seeded: [], copies: [] });
  });

  test("a build info that cannot be read as one is not seeded", () => {
    expect({ text: carriesDiagnostics("not json"), array: carriesDiagnostics("[]") }).toEqual({
      text: true,
      array: true,
    });
  });

  test("a clean one is, and a cached diagnostic is seen", () => {
    expect({ clean: carriesDiagnostics(CLEAN), failed: carriesDiagnostics(FAILED) }).toEqual({
      clean: false,
      failed: true,
    });
  });

  test("tsc writes the failure where carriesDiagnostics looks for it", () => {
    const dir = realTempDir("tsc-failed-");
    try {
      mkdirSync(join(dir, "src"), { recursive: true });
      writeFileSync(join(dir, "src/a.ts"), 'import "no-such-package-5277";\nexport const a = 1;\n');
      writeFileSync(
        join(dir, "tsconfig.json"),
        JSON.stringify({ compilerOptions: { strict: true, noEmit: true }, include: ["src"] }),
      );
      const run = spawnSync(
        process.execPath,
        [
          join(ROOT, "node_modules/typescript/bin/tsc"),
          "-p",
          "tsconfig.json",
          "--incremental",
          "--tsBuildInfoFile",
          "cache/p.tsbuildinfo",
        ],
        { cwd: dir, encoding: "utf8" },
      );
      expect({
        status: run.status === 0,
        carries: carriesDiagnostics(readFileSync(join(dir, "cache/p.tsbuildinfo"), "utf8")),
      }).toEqual({ status: false, carries: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("a seeded build info is safe", () => {
  test("tsc still reports a type error that the donor's sources did not have", () => {
    const base = realTempDir("tsc-seed-");
    const project = (dir: string, source: string) => {
      mkdirSync(join(dir, "src"), { recursive: true });
      writeFileSync(join(dir, "src/a.ts"), source);
      writeFileSync(
        join(dir, "tsconfig.json"),
        JSON.stringify({ compilerOptions: { strict: true, noEmit: true }, include: ["src"] }),
      );
    };
    const tsc = (dir: string) =>
      spawnSync(
        process.execPath,
        [
          join(ROOT, "node_modules/typescript/bin/tsc"),
          "-p",
          "tsconfig.json",
          "--incremental",
          "--tsBuildInfoFile",
          "cache/p.tsbuildinfo",
        ],
        { cwd: dir, encoding: "utf8" },
      );
    try {
      const donor = join(base, "donor");
      const worktree = join(base, "worktree");
      project(donor, "export const a: number = 1;\n");
      expect(tsc(donor).status).toBe(0);
      // What a clean run writes is not read as a failure, or no donor would ever seed.
      expect(carriesDiagnostics(readFileSync(join(donor, "cache/p.tsbuildinfo"), "utf8"))).toBe(
        false,
      );
      project(worktree, 'export const a: number = "one";\n');
      mkdirSync(join(worktree, "cache"), { recursive: true });
      copyFileSync(join(donor, "cache/p.tsbuildinfo"), join(worktree, "cache/p.tsbuildinfo"));
      const run = tsc(worktree);
      expect(run.status).not.toBe(0);
      expect(run.stdout).toContain("src/a.ts");
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
