import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "../../src/cli/domain/args.ts";
import { CONFIRM_OWNERS, HOST_COMMANDS, JSON_COMMANDS } from "../../src/cli/domain/command-sets.ts";

const alphabetical = (list: readonly string[]) =>
  [...list].sort((a, b) => (a < b ? -1 : Number(a > b)));

describe("the command lists of the parser (#3759)", () => {
  test("each is in alphabetical order with no name twice, so two PRs that add a command do not edit the same place", () => {
    for (const list of [JSON_COMMANDS, HOST_COMMANDS, CONFIRM_OWNERS]) {
      expect(list).toEqual(alphabetical(list));
      expect(new Set(list).size).toBe(list.length);
    }
  });

  test("the command and action unions of CliArgs are sorted with no word twice, so two verbs do not edit the same line (#5374)", () => {
    const source = readFileSync(
      join(import.meta.dir, "../../src/cli/domain/cli-args.ts"),
      "utf8",
    );
    const wordsOf = (field: string): string[] => {
      const block = source.split(new RegExp(`^  ${field}:$`, "m"))[1]?.split(";")[0] ?? "";
      return [...block.matchAll(/^ {4}\| "([^"]+)"/gm)].map((match) => match[1] as string);
    };
    for (const field of ["command", "action\\?"]) {
      const words = wordsOf(field);
      expect(words.length).toBeGreaterThan(50);
      expect(words).toEqual(alphabetical(words));
      expect(new Set(words).size).toBe(words.length);
    }
  });

  test("a flag on a command outside its list is refused with the whole list, in that order", () => {
    const names = (list: readonly string[]) => `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
    expect(() => parseArgs(["doctor", "--host", "server"])).toThrow(
      `--host: this flag only applies to flightdeckd ${names(HOST_COMMANDS)}`,
    );
    expect(() => parseArgs(["restore", "backup.db", "--json"])).toThrow(
      `--json: this flag only applies to flightdeckd ${names(JSON_COMMANDS)}`,
    );
  });
});
