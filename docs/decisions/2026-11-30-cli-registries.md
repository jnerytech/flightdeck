# The CLI's append points: sorted registries first, verb modules later (issue #5374)

## Context

A new `flightdeckd` verb adds 1 to 8 lines to the same places in `apps/daemon/src/cli/`: the `COMMANDS` table of
`commands.ts`, the `command` and `action` unions and the optional fields of `CliArgs` (`domain/cli-args.ts`),
`HANDLERS` in `domain/args.ts`, `domain/usage.ts` and `domain/command-sets.ts`. Of the 40 PRs merged in 21 days that
touched `commands.ts`, `cli-args.ts` or `args.ts`, 25 carry a merge of `main` into the branch. The files are under the
size signal (718, 676 and 625 lines), so the cost is conflicts, not size. `board.ts` (#1523), closed with no further
move, had 1 commit in the same 14 days; these files have 79 and 86.

#3759 fixed one of the places: `command-sets.ts` is one name per line, sorted, with a test. #5255 moved the flag
adapters of persona, card and rules to their `*-args.ts` files.

## Decision

Give each remaining append point the treatment of #3759, one registry per move, each with its test:

1. the `command` and `action` unions of `CliArgs` (order carries no behavior in a type): this move;
2. `COMMANDS` and `HANDLERS`, only where no spread overrides a key and `VALUE_FLAGS` (derived from the order of
   `HANDLERS`) does not depend on it: checked per registry before it moves;
3. the optional fields of `CliArgs`, as one slice per verb beside its `*-args.ts`, once a probe shows whether
   `import type` edges are seen by the `no-cycle` rule (`.dependency-cruiser.cjs` sets no `tsPreCompilationDeps`).

A group comment inside a union (`// \`project\` (#3515)`) does not survive sorting: it moved to each member as a
trailing comment.

## Discarded

- Verb modules that register themselves (name, parser, run and usage in one file). It is the only way a new verb touches
  one file, but it rewrites `args.ts`, `commands.ts` and `usage.ts`, and each verb must still load its modules only
  when it runs (`apps/daemon/test/core/cli-startup.test.ts`). Not a structure-only move; decide after the three above.
- Moving the inline bodies of `COMMANDS` to `*-run.ts` files. It shortens `commands.ts` (under the size signal) and
  leaves the append point as it is.

## Consequences

A new verb still edits one line in each sorted registry, its own `<verb>-args.ts` and run file, and the verb-risk files
of `permissions/`. Two PRs that add different verbs stop colliding on the same line. A single file per verb is not
reached by these moves.
