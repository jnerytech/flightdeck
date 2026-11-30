/**
 * What a run's layout findings mean for the build (issue #5299): the baseline of findings and of
 * counts that only goes down, and the verdict on one screen. Findings come from `layoutFindings`
 * in `layout-guards.ts`.
 */
import type { Finding, Rule } from "./layout-guards.ts";

export interface Baseline {
  [key: string]: true;
}

/** The key of a finding in the baseline: the rule, the screen and the culprit's path. No text, no pixels. */
export function findingKey(screen: string, finding: Finding): string {
  return `${finding.rule}|${screen}|${finding.path}`;
}

/** What is new against the baseline, and what the baseline holds that is gone. */
export function compareToBaseline(
  screen: string,
  findings: Finding[],
  baseline: Baseline,
): { fresh: Finding[]; fixed: string[] } {
  const now = new Set(findings.map((finding) => findingKey(screen, finding)));
  const here = `|${screen}|`;
  return {
    fresh: findings.filter((finding) => !(findingKey(screen, finding) in baseline)),
    fixed: Object.keys(baseline).filter((key) => key.includes(here) && !now.has(key)),
  };
}

/** What fails with no baseline: the contract. The heuristic rules wait for a baseline file. */
const CONTRACT: ReadonlySet<Rule> = new Set([
  "region-small",
  "region-missing",
  "scroll-split",
  "gap",
  "small-target",
]);

/**
 * What a screen's findings mean for the build. A key region that is small or missing always fails;
 * the heuristic rules fail only when they are new against the baseline, and with no baseline file
 * yet (`null`) they fail nothing and are only reported (the first run writes them down).
 */
export function judge(
  screen: string,
  findings: Finding[],
  baseline: Baseline | null,
): { failures: string[]; fixed: string[] } {
  const say = (f: Finding) => `${screen}: ${f.rule} ${f.path} (${f.detail})`;
  const contract = findings.filter((f) => CONTRACT.has(f.rule)).map(say);
  if (!baseline) return { failures: contract, fixed: [] };
  const { fresh, fixed } = compareToBaseline(
    screen,
    findings.filter((f) => !CONTRACT.has(f.rule)),
    baseline,
  );
  return { failures: [...contract, ...fresh.map(say)], fixed };
}

/** A key's entry in a count baseline (#637): how many findings, and the worst px past the limit. */
export type CountEntry = number | { count: number; worst?: number };

/** A baseline of counts and what one run did with it (#641). */
export interface Ratchet {
  baseline: Record<string, CountEntry> | null;
  /** Findings per key (rule, screen, path with no numbers), with the worst excess: the baseline's format. */
  seen: Record<string, { count: number; worst?: number }>;
  /** Each finding by its numbered path, with its detail, for a person. */
  occurrences: Record<string, string>;
  /** Baseline keys this run saw fewer of, with what to do. */
  gone: string[];
}

/** How many px worse than its baseline a key may get before it fails: rendering differs a little. */
const WORSE_TOLERANCE = 2;

/** Whether a baseline entry is a count, or a count with its worst excess (#637). */
function isCountEntry(value: unknown): value is CountEntry {
  const isCount = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;
  if (isCount(value)) return true;
  if (typeof value !== "object" || value === null) return false;
  const { count, worst } = value as { count?: unknown; worst?: unknown };
  // #724: a worst is a finite number of px, never below the limit.
  const isWorst = typeof worst === "number" && Number.isFinite(worst) && worst >= 0;
  return isCount(count) && (worst === undefined || isWorst);
}

/** A baseline of counts, or `null` when there is none yet; refuses one that is not counts, by name (#677). */
export function loadCounts(
  read: () => string | null,
  file: string,
): Record<string, CountEntry> | null {
  const text = read();
  if (text === null) return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(`${file} is not valid JSON`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${file} is not an object of counts`);
  }
  const wrong = Object.entries(parsed).find(([, value]) => !isCountEntry(value));
  if (wrong) throw new Error(`${file}: ${wrong[0]} is not a count of findings`);
  return parsed as Record<string, CountEntry>;
}

/** A baseline entry as a count and an optional worst excess. */
function entryOf(value: CountEntry | undefined): { count: number; worst?: number } {
  if (value === undefined) return { count: 0 };
  return typeof value === "number" ? { count: value } : value;
}

/** The worst finding of a list by its excess px: the first of equals; none when no finding has one. */
function worstOf(list: Finding[]): Finding | undefined {
  const all = list.flatMap((finding) => (finding.excess === undefined ? [] : [finding]));
  return all.reduce<Finding | undefined>(
    (top, next) => (top && (top.excess ?? 0) >= (next.excess ?? 0) ? top : next),
    undefined,
  );
}

/** The findings of one screen that are not a contract, by key (rule, screen, path with no numbers). */
function countedFindings(screen: string, findings: Finding[]): Map<string, Finding[]> {
  const counted = new Map<string, Finding[]>();
  for (const finding of findings.filter((f) => !CONTRACT.has(f.rule))) {
    const key = `${finding.rule}|${screen}|${finding.group ?? finding.path}`;
    counted.set(key, [...(counted.get(key) ?? []), finding]);
  }
  return counted;
}

/** The failures of the keys that grew past their baseline count, or got worse past its worst excess. */
function baselineFailures(
  screen: string,
  counted: Map<string, Finding[]>,
  baseline: Record<string, CountEntry>,
): string[] {
  const failures: string[] = [];
  for (const [key, list] of counted) {
    const allowed = entryOf(baseline[key]);
    const [rule, , group] = key.split("|");
    if (list.length > allowed.count) {
      const each = list.map((finding) => `${finding.path} (${finding.detail})`).join("; ");
      failures.push(
        `${screen}: ${rule} ${group}, ${list.length} where the baseline has ${allowed.count}: ${each}`,
      );
      continue;
    }
    const worst = worstOf(list);
    if (
      allowed.worst !== undefined &&
      worst &&
      (worst.excess ?? 0) > allowed.worst + WORSE_TOLERANCE
    ) {
      failures.push(
        `${screen}: ${rule} ${group}, worst ${worst.excess} px past its limit where the baseline has ${allowed.worst}: ${worst.path} (${worst.detail})`,
      );
    }
  }
  return failures;
}

/** What to do with a baseline entry of this screen that the run saw fewer of, or none when it holds. */
function goneNote(
  key: string,
  value: CountEntry,
  now: number,
  seenWorst: number | undefined,
): string | undefined {
  const { count: allowed, worst: allowedWorst } = entryOf(value);
  if (now < allowed) {
    return `${key}: ${now} where the baseline has ${allowed}: ${now === 0 ? "remove it" : "lower it"}`;
  }
  // #724: a fixed worst occurrence lowers the baseline too, or a regression back to it would pass.
  if (
    allowedWorst !== undefined &&
    seenWorst !== undefined &&
    seenWorst < allowedWorst - WORSE_TOLERANCE
  ) {
    return `${key}: worst ${seenWorst} px where the baseline has ${allowedWorst}: lower it`;
  }
  return undefined;
}

/** Judges one screen against a ratchet: records what it saw and what is gone; returns the failures. */
export function ratchetScreen(screen: string, findings: Finding[], ratchet: Ratchet): string[] {
  const failures = findings
    .filter((finding) => CONTRACT.has(finding.rule))
    .map((finding) => `${screen}: ${finding.rule} ${finding.path} (${finding.detail})`);
  const counted = countedFindings(screen, findings);
  for (const finding of findings.filter((f) => !CONTRACT.has(f.rule))) {
    ratchet.occurrences[findingKey(screen, finding)] = finding.detail;
  }
  for (const [key, list] of counted) {
    const worst = worstOf(list)?.excess;
    ratchet.seen[key] =
      worst === undefined ? { count: list.length } : { count: list.length, worst };
  }
  const baseline = ratchet.baseline;
  if (!baseline) return failures;
  failures.push(...baselineFailures(screen, counted, baseline));
  const here = `|${screen}|`;
  for (const [key, value] of Object.entries(baseline)) {
    if (!key.includes(here)) continue;
    const note = goneNote(key, value, counted.get(key)?.length ?? 0, ratchet.seen[key]?.worst);
    if (note !== undefined) ratchet.gone.push(note);
  }
  return failures;
}

/** The baseline file, or `null` when there is none yet. */
export function loadBaseline(read: () => string | null): Baseline | null {
  const text = read();
  if (text === null) return null;
  const parsed = JSON.parse(text) as Record<string, unknown>;
  return Object.fromEntries(Object.keys(parsed).map((key) => [key, true as const]));
}
