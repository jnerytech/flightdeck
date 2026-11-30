import { join } from "node:path";

/** Where each project's incremental build info lives, under the ignored node_modules/.cache. */
export const TSC_CACHE = "node_modules/.cache/tsc";

/** The files `seedCache` reads and writes; the real ones are wired in `scripts/typecheck.ts`. */
export interface CacheFiles {
  exists(path: string): boolean;
  /** The last change of the file, in ms. */
  mtime(path: string): number;
  copy(from: string, to: string): void;
  /** The text of the file. */
  read(path: string): string;
}

/**
 * Whether a build info's text holds diagnostics a run cached, or cannot be read as a build info.
 * tsc keeps each file's diagnostics in `semanticDiagnosticsPerFile` (`[fileId, [diagnostic...]]`, a
 * bare id for a file with none) and replays them for a file whose hash did not change, so a run
 * that failed in the donor, such as a TS2307 for a package its `node_modules` lacked (#5277), fails
 * the same way in a worktree where a cold run passes.
 */
export function carriesDiagnostics(text: string): boolean {
  try {
    const info: unknown = JSON.parse(text);
    if (typeof info !== "object" || info === null || Array.isArray(info)) return true;
    const perFile = (info as { semanticDiagnosticsPerFile?: unknown }).semanticDiagnosticsPerFile;
    return (
      Array.isArray(perFile) &&
      perFile.some(
        (entry) => Array.isArray(entry) && Array.isArray(entry[1]) && entry[1].length > 0,
      )
    );
  } catch {
    return true;
  }
}

export interface SeedInput {
  /** This checkout's root. */
  root: string;
  /** The roots of the other worktrees of the repository. */
  siblings: string[];
  /** The build info file names the projects use. */
  names: string[];
  files: CacheFiles;
}

/**
 * A new worktree has no build info, so its first typecheck checks every file (about 45 s here
 * against 8 s warm). tsc keeps the hash of each source file in the build info and re-checks only
 * the ones that differ, so a copy from another worktree is safe: it starts the run near the
 * sources instead of at zero. Copies, for each name this checkout lacks, the newest one a sibling
 * has that holds no cached diagnostics (`carriesDiagnostics`), and returns the names it copied. A
 * name whose donors all failed is left for tsc to build cold.
 */
export function seedCache(input: SeedInput): string[] {
  const { root, siblings, names, files } = input;
  const seeded: string[] = [];
  for (const name of names) {
    const own = join(root, TSC_CACHE, name);
    if (files.exists(own)) continue;
    const donors = siblings
      .map((sibling) => join(sibling, TSC_CACHE, name))
      .filter((path) => files.exists(path))
      .map((path) => ({ path, at: files.mtime(path) }))
      .sort((a, b) => b.at - a.at);
    // Newest first, so a text is read only until one is clean (a build info is some MB).
    const best = donors.find((donor) => !readsAsFailed(files, donor.path));
    if (!best) continue;
    files.copy(best.path, own);
    seeded.push(name);
  }
  return seeded;
}

/** A donor that cannot be read is no donor. */
function readsAsFailed(files: CacheFiles, path: string): boolean {
  try {
    return carriesDiagnostics(files.read(path));
  } catch {
    return true;
  }
}
