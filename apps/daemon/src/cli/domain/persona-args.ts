/**
 * Issue #3456: what the `persona` verbs of the CLI take and need, checked before anything is sent. The
 * parser in `args.ts` adds the usage text to the problem this names. `personaCliArgs` hands the parsed
 * arguments to the persona CLI.
 */
import type { PersonaCliArgs } from "../../personas/index.ts";
import { operand, subAction } from "./arg-reader.ts";
import type { CliArgs } from "./cli-args.ts";
import type { Handler } from "./flag-handlers.ts";

/** The persona verb of the command line as the persona CLI takes it: each flag given, nothing else. */
export function personaCliArgs(args: CliArgs): PersonaCliArgs {
  const typed: Record<string, unknown> = {
    id: args.personaId,
    name: args.personaName,
    description: args.description,
    body: args.body,
    bodyFile: args.bodyFile,
    model: args.model,
    effort: args.effort,
    tools: args.tools,
    permissionMode: args.permissionMode,
    icon: args.icon,
    hash: args.hash,
    confirm: args.confirm || undefined,
    scope: args.scope,
    projectPath: args.projectPath,
    language: args.language,
    json: args.json || undefined,
  };
  const present = Object.entries(typed).filter(([, value]) => value !== undefined);
  return { action: args.action, ...Object.fromEntries(present) } as PersonaCliArgs;
}

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
export const PERMISSION_MODES = [
  "default",
  "acceptEdits",
  "bypassPermissions",
  "plan",
  "dontAsk",
  "auto",
];

/** The parsed arguments this check reads: `CliArgs` fits it. */
export interface PersonaArgs {
  command: string;
  action?: string;
  scope?: string;
  personaName?: string;
  description?: string;
  body?: string;
  bodyFile?: string;
  model?: string;
  effort?: string;
  tools?: string[];
  permissionMode?: string;
  icon?: string;
  hash?: string;
  confirm?: boolean;
  projectPath?: string;
}

/** The flags of `persona`, each with the verbs that take it (`--language` is checked by the daemon). */
function personaFlags(args: PersonaArgs): Array<[string, unknown, readonly string[]]> {
  return [
    ["--scope", args.scope, ["list", "save", "remove"]],
    // `--name` and `--permission-mode` are also `history resume`'s: only `persona` is checked here.
    ...(args.command === "history"
      ? []
      : ([["--name", args.personaName, ["save"]]] as Array<[string, unknown, readonly string[]]>)),
    ["--body", args.body, ["save"]],
    ["--body-file", args.bodyFile, ["save"]],
    ["--model", args.model, ["save"]],
    ["--effort", args.effort, ["save"]],
    ["--tools", args.tools, ["save"]],
    ...(args.command === "history"
      ? []
      : ([["--permission-mode", args.permissionMode, ["save"]]] as Array<
          [string, unknown, readonly string[]]
        >)),
    ["--icon", args.icon, ["save"]],
    ["--hash", args.hash, ["trust"]],
    // `--description` and `--confirm` are the card's too: only `persona` is checked here.
    ...(args.command === "persona"
      ? ([
          ["--description", args.description, ["save"]],
          ["--confirm", args.confirm, ["publish-agent"]],
        ] as Array<[string, unknown, readonly string[]]>)
      : []),
  ];
}

/** A flag name another command takes too, with the commands whose own `...Problem` checks it. */
const CHECKED_ELSEWHERE = new Map<string, readonly string[]>([
  // `team new --name` is the team's name, checked by `teamProblem`; `project add|update --name` is the project's, by `projectProblem`.
  // `automation save --name` is the automation's, checked by `automationProblem`; `template start --name` is the task's, by `templatesProblem`.
  ["--name", ["team", "project", "automation", "template"]],
  // `budget set` takes the scope too: `budgetProblem` checks it.
  ["--scope", ["budget"]],
  // `review add|update --body` is the comment's: `reviewProblem` checks it.
  ["--body", ["review"]],
  // `costs summary|export --model` filters by model; `roi` refuses it: both checked by `costsProblem`.
  ["--model", ["costs", "roi"]],
  // `runenv trust --hash` is the run.yaml's hash, checked by `runenvProblem`; `snippet trust --hash` is the project file's, checked by `snippetProblem`; `workflow trust --hash` is the workflow's, by `workflowProblem`.
  ["--hash", ["runenv", "snippet", "action", "knowledge", "workflow"]],
  // `knowledge create --body-file` is the document's text: `knowledgeProblem` checks it.
  ["--body-file", ["knowledge"]],
]);

/** A flag of another verb; the commands that share a flag name check their own. */
function personaStrayFlag(args: PersonaArgs): string | undefined {
  for (const [flag, value, verbs] of personaFlags(args)) {
    if (value === undefined) continue;
    if (CHECKED_ELSEWHERE.get(flag)?.includes(args.command)) continue;
    if (args.command !== "persona" || !verbs.includes(args.action as string))
      return `${flag}: this flag only applies to flightdeckd persona ${verbs.join(", ")}`;
  }
  return undefined;
}

/** What `persona save` cannot do without: a scope is checked by the caller; here the name, text and body. */
function personaSaveMissing(args: PersonaArgs): string | undefined {
  if (args.personaName === undefined) return "missing --name";
  if (args.description === undefined) return "missing --description";
  if (args.body === undefined && args.bodyFile === undefined)
    return "missing --body or --body-file";
  if (args.body !== undefined && args.bodyFile !== undefined)
    return "--body or --body-file, not both";
  return undefined;
}

/** What is wrong with the `persona` flags: a flag of another verb, or one the verb cannot do without. */
export function personaProblem(args: PersonaArgs): string | undefined {
  const stray = personaStrayFlag(args);
  if (stray !== undefined) return stray;
  if (args.command !== "persona") return undefined;
  if (args.action === "save" || args.action === "remove") {
    if (args.scope === undefined) return "missing --scope";
    if (args.scope === "all") return "--scope: host or project";
  }
  if (args.action === "save") {
    const missing = personaSaveMissing(args);
    if (missing !== undefined) return missing;
  }
  if (
    (args.action === "publish-agent" || args.action === "trust") &&
    args.projectPath === undefined
  )
    return "missing --project-path";
  if (args.action === "trust" && args.hash === undefined) return "missing --hash";
  return undefined;
}

/** `persona <verb>`; every verb but `list` and `subagents` names the persona. */
export const readPersona: Handler = (args, reader) => {
  args.command = "persona";
  const action = subAction(
    reader,
    ["list", "show", "subagents", "save", "remove", "reset", "publish-agent", "trust"],
    "invalid persona action",
  );
  args.action = action;
  if (action !== "list" && action !== "subagents") args.personaId = operand(reader, "the persona");
};
