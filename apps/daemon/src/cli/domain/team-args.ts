/**
 * Issue #3455: what `flightdeckd team new` takes and needs, checked before anything is sent. The
 * parser in `args.ts` adds the usage text to the problem this names; `readTeam` and `TEAM_FLAGS` below read the verb and its flags. The member specs themselves
 * (`persona[:model[:effort[:mode]]]`) are checked by the command, which owns their format.
 */

import { operand, subAction } from "./arg-reader.ts";
import { type Handler, setFlag, setValue } from "./flag-handlers.ts";
import { USAGE } from "./usage.ts";

/** The parsed arguments this check reads: `CliArgs` fits it. */
export interface TeamArgs {
  command: string;
  action?: string;
  teamGoal?: string;
  teamWorkers?: number;
  teamWorkerSpecs?: string[];
  teamCoordinator?: string;
  teamChecks?: string[];
  teamGoalFlag?: string;
  teamText?: string;
  teamMember?: string;
  teamSpec?: string;
  teamPersona?: string;
  teamClearChecks?: boolean;
  personaName?: string;
  confirm?: boolean;
}

const MAX_WORKERS = 8;

/** The flags of `team`, each with the verbs that take it (`--name` and `--confirm` are other commands' too). */
function teamFlags(args: TeamArgs): Array<[string, unknown, readonly string[]]> {
  return [
    ["--workers", args.teamWorkers, ["new"]],
    ["--worker", args.teamWorkerSpecs, ["new"]],
    ["--coordinator", args.teamCoordinator, ["new"]],
    ["--check", args.teamChecks, ["new", "update"]],
    ["--clear-checks", args.teamClearChecks, ["update"]],
    ["--persona", args.teamPersona, ["update"]],
    ["--goal", args.teamGoalFlag, ["update"]],
    ...(args.command === "team"
      ? ([
          ["--name", args.personaName, ["new"]],
          ["--confirm", args.confirm, ["new", "delete", "add-member", "remove-member", "close"]],
        ] as Array<[string, unknown, readonly string[]]>)
      : []),
  ];
}

/** What `team new` cannot do without: its goal and the workers, one way or the other. */
function teamNewProblem(args: TeamArgs): string | undefined {
  if (args.teamGoal === undefined || args.teamGoal.trim() === "") return "missing the goal";
  const { teamWorkers: workers, teamWorkerSpecs: specs } = args;
  if (workers !== undefined && specs !== undefined) return "--workers or --worker, not both";
  if (workers === undefined && specs === undefined) return "missing --workers or --worker";
  if (
    workers !== undefined &&
    !(Number.isInteger(workers) && workers >= 1 && workers <= MAX_WORKERS)
  )
    return `--workers: a whole number from 1 to ${MAX_WORKERS}`;
  if (specs !== undefined && specs.length > MAX_WORKERS)
    return `--worker: a team has 1 to ${MAX_WORKERS} workers`;
  return undefined;
}

/** What is wrong with the `team` flags: a flag of another verb, or one `team new` cannot do without. */
export function teamProblem(args: TeamArgs): string | undefined {
  for (const [flag, value, verbs] of teamFlags(args)) {
    if (value === undefined) continue;
    if (args.command !== "team" || !verbs.includes(args.action as string))
      return `${flag}: this flag only applies to flightdeckd team ${verbs.join(", ")}`;
  }
  if (args.command !== "team" || args.action !== "new") return undefined;
  return teamNewProblem(args);
}

/** `team <verb>` and the operands its verb needs. */
export const readTeam: Handler = (args, reader) => {
  args.command = "team";
  const action = subAction(
    reader,
    [
      "list",
      "show",
      "new",
      "update",
      "delete",
      "add-member",
      "remove-member",
      "pause",
      "resume",
      "close",
      "message",
    ],
    "invalid team action",
  );
  args.action = action;
  if (action !== "list" && action !== "new") args.teamId = operand(reader, "the team");
  if (action === "new") args.teamGoal = operand(reader, "the goal");
  if (action === "remove-member") args.teamMember = operand(reader, "the member");
  if (action === "message") args.teamText = operand(reader, "the text");
  if (action === "add-member") {
    const next = reader.peek();
    if (next && !next.startsWith("--")) args.teamSpec = reader.next();
  }
};

/** The flags `team` takes, for the parser's table of flags; `--check`, `--persona` and `--clear-checks` serve `watch`, `terminal`, `session` and `bg` too. */
export const TEAM_FLAGS: Record<string, Handler> = {
  "--workers": setValue((args, v) => {
    // Digits only: `Number` would take `0x2`, `2e0` and a padded " 2 ".
    args.teamWorkers = /^\d+$/.test(v) ? Number(v) : Number.NaN;
  }),
  "--worker": setValue((args, v) => {
    args.teamWorkerSpecs = [...(args.teamWorkerSpecs ?? []), v];
  }),
  "--coordinator": setValue((args, v) => {
    args.teamCoordinator = v;
  }),
  "--check": setValue((args, v) => {
    args.teamChecks = [...(args.teamChecks ?? []), v];
  }),
  "--goal": setValue((args, v) => {
    if (args.teamGoalFlag !== undefined) throw new Error(`--goal: once\n${USAGE}`);
    args.teamGoalFlag = v;
  }),
  "--persona": setValue((args, v) => {
    if (args.teamPersona !== undefined) throw new Error(`--persona: once\n${USAGE}`);
    args.teamPersona = v;
  }),
  "--clear-checks": setFlag((args) => {
    args.teamClearChecks = true;
  }),
};
