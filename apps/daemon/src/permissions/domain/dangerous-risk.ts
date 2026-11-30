/**
 * The catalog of dangerous commands: what makes a command high risk by its program and arguments,
 * `rm -r`, `chmod -R`, `eval` and the `flightdeckd` verbs that are the person's call. Each entry says when
 * it applies and what to call it; every entry that applies is a candidate. The order is behavior: the first
 * high reason wins a tie (#3593), so a new entry goes where its reason should come first.
 */
import { FLIGHTDECK_VERB_RULES } from "./flightdeck-verb-risk.ts";
import { isCliProgram } from "./invocation.ts";
import {
  flightdeckWords,
  RUNNERS,
  runsCliVerb,
  runsFlightdeckWords,
  startsCli,
} from "./shell-call.ts";
import { EXPANDS, shellReadings, unquoted } from "./shell-words.ts";
import { enablesTerminals, opensATerminal } from "./terminal-risk.ts";
import { changesAWatch } from "./watch-risk.ts";

/** Short flags (`-fr`) containing `letter`, or one of the long ones. */
export const hasFlag = (args: string[], letter: string, long: string[]) =>
  args.some(
    (a) =>
      long.includes(a.toLowerCase()) ||
      (/^-[a-z]+$/i.test(a) && a.slice(1).toLowerCase().includes(letter)),
  );

/** Whether the command runs `fd`/`flightdeckd` with one of `verbs` (a noun, or `noun verb`), directly or through a runtime or a shell given the text. */
function runsFlightdeckVerb(prog: string, args: string[], verbs: readonly string[]): boolean {
  const words = args.flatMap((a) => unquoted(a).split(/\s+/)).filter(Boolean);
  if (isCliProgram(prog))
    return shellReadings(args).some((own) => {
      const [noun = "", verb = ""] = flightdeckWords(own);
      return verbs.includes(noun) || verbs.includes(`${noun} ${verb}`);
    });
  if (!RUNNERS.includes(prog)) return false;
  const runsCli = words.some((_, i) => startsCli(words, i));
  return runsCli && words.some((w) => verbs.includes(w));
}

/**
 * The person's answer to a permission request is theirs: a session that runs `fd approve --hold` from
 * its own shell, directly or through a runtime or a shell, would answer for them (#3425). This is a
 * heuristic over the command text: the daemon cannot tell who holds the shell. `vault deny` refuses a
 * person's request for a secret the same way (#3753).
 */
const answersARequest = (prog: string, args: string[]) =>
  runsFlightdeckVerb(prog, args, ["approve", "deny", "vault deny"]);

/** `approvers enroll|reset` decide which devices may approve (#3439): a session must not run them for the person. */
const changesApprovers = (prog: string, args: string[]) =>
  runsFlightdeckVerb(prog, args, ["approvers"]);

const CARD_ENDS = new Set(["discard", "complete", "delete", "merge-local", "choose-variant"]);

/**
 * What the app asks the person to confirm, done from a session's shell (#3454): `card discard`,
 * `complete`, `delete` and `merge-local` end a card (a discard removes its worktree and branch, a
 * merge-local merges it into the base and removes them), `choose-variant` removes the other
 * variants' worktrees, `check-loop <card> on` lets the checks run the card's code unasked, and
 * `card move --force` skips a column's contract. `--confirm` is only a flag the caller types, so it
 * proves nothing.
 */
function endsACard(prog: string, args: string[]): boolean {
  const words = args.flatMap((a) => unquoted(a).split(/\s+/)).filter(Boolean);
  const forcedMove = (all: string[]) => all.includes("move") && all.includes("--force");
  const loopOn = (all: string[]) => all.includes("check-loop") && all.includes("on");
  if (isCliProgram(prog)) {
    return shellReadings(args).some((own) => {
      const [command, action, , switchTo] = flightdeckWords(own);
      return (
        command === "card" &&
        (CARD_ENDS.has(action ?? "") ||
          (action === "move" && own.includes("--force")) ||
          (action === "check-loop" && switchTo === "on"))
      );
    });
  }
  if (!RUNNERS.includes(prog)) return false;
  const runsCli = words.some((_, i) => startsCli(words, i));
  return (
    runsCli &&
    words.includes("card") &&
    (words.some((w) => CARD_ENDS.has(w)) || forcedMove(words) || loopOn(words))
  );
}

const HOSTKEY_WRITES = new Set(["confirm", "forget"]);

/**
 * Which server keys a host trusts is the person's call (#3537): `ssh hostkey confirm` pins a key, and
 * `ssh hostkey forget` unpins one so the next confirm can pin another. The reads (`ssh hostkey check`,
 * `ssh test`, `ssh list`) stay ordinary commands. The three words are matched together, so a word in an
 * argument (`fd send fd-qa "ssh hostkey confirm"`, `echo ssh hostkey forget`) is no verb.
 */
function changesTrustedHostKeys(prog: string, args: string[]): boolean {
  return runsFlightdeckWords(prog, args, ([command, action, verb]) => {
    return command === "ssh" && action === "hostkey" && HOSTKEY_WRITES.has(verb ?? "");
  });
}

/**
 * Which destinations a host keeps is the person's call (#3537): `ssh add` and `ssh edit` set one (its
 * address, its jump, its key path, ForwardAgent), `ssh remove` deletes one, and `ssh import apply` turns
 * `~/.ssh/config` hosts, key-file paths included, into destinations a later connect uses. The
 * reads (`ssh list`, `ssh import preview`) stay ordinary commands.
 */
function changesSshDestinations(prog: string, args: string[]): boolean {
  return runsFlightdeckWords(prog, args, ([command, action, verb]) => {
    return (
      command === "ssh" &&
      (action === "add" ||
        action === "edit" ||
        action === "remove" ||
        (action === "import" && verb === "apply"))
    );
  });
}

/**
 * A resume that skips what the app asks a person (#3461): `history resume --force` starts the session
 * although the transcript may be running elsewhere, and `--permission-mode` picks the mode the new
 * session runs in (`bypassPermissions` included). A plain resume takes the host's defaults.
 */
function resumesWithPower(prog: string, args: string[]): boolean {
  // A word the shell expands may be the flag (`F=--force; fd history resume s $F`), and a runner's words have
  // lost their quotes, so there a `$`, a glob or a brace is the sign (#3570).
  const raised = (all: string[]) =>
    all.some(
      (w) =>
        w === "--force" ||
        w === "--permission-mode" ||
        w.startsWith("--permission-mode=") ||
        w.includes(EXPANDS),
    );
  if (isCliProgram(prog)) {
    return shellReadings(args).some((own) => {
      const [command, action] = flightdeckWords(own);
      return command === "history" && action === "resume" && raised(own);
    });
  }
  if (!RUNNERS.includes(prog)) return false;
  const words = args.flatMap((a) => unquoted(a).split(/\s+/)).filter(Boolean);
  const runsCli = words.some((_, i) => startsCli(words, i));
  const resumes = words.some((w, i) => w === "history" && words[i + 1] === "resume");
  return runsCli && resumes && (raised(words) || words.some((w) => /[$`*?[{]/.test(w)));
}

const PERSONA_CHANGES = ["save", "remove", "reset", "trust", "publish-agent"];
const TEAM_CHANGES = [
  "new",
  "update",
  "delete",
  "add-member",
  "remove-member",
  "pause",
  "resume",
  "close",
  "message",
];

/**
 * What the app asks the person to confirm, done from a session's shell (#3456): `persona save` and
 * `remove` rewrite or drop a persona (a saved one is a system prompt with its own permission mode),
 * `reset` throws an edit away, `trust` lets a project's versioned persona into every session, and
 * `publish-agent` writes a file into the project. `--confirm` is only a flag the caller types.
 */
const changesAPersona = (prog: string, args: string[]) =>
  runsCliVerb(prog, args, "persona", PERSONA_CHANGES);

/**
 * `team new` starts a coordinator and up to eight workers, each with its own permission mode (one may be
 * `bypassPermissions`) and each spending quota; `add-member` starts one more; `remove-member` and `delete`
 * stop a session or drop a team's record; `update` rewrites the goal and checks the coordinator is told as a
 * system notice and swaps a live member's persona (#3455). The app asks the person to fill and confirm a form.
 */
const startsATeam = (prog: string, args: string[]) => runsCliVerb(prog, args, "team", TEAM_CHANGES);

/**
 * `quota pause-at` moves or turns off the guard that holds new cards when the plan quota runs low (#3460):
 * with the guard gone, queued cards and team members start at once and spend the plan, and the setting is
 * kept in the config file. Every value is rated, since the text cannot tell a raise from a lowering.
 */
const movesTheQuotaGuard = (prog: string, args: string[]) =>
  runsCliVerb(prog, args, "quota", ["pause-at"]);

/**
 * A spend limit changed or dropped from a session's shell (#3460): `budget set` and `set-quota` raise or
 * make a limit that holds new cards back, `budget remove` drops one. A session that raises its own
 * limit spends past what the person set. Every value is rated, since the text cannot tell a raise from a lowering.
 */
const changesASpendLimit = (prog: string, args: string[]) =>
  runsCliVerb(prog, args, "budget", ["set", "set-quota", "remove"]);

/**
 * `costs reprice` rewrites the recorded cost of every message from the price table of the config (#3460),
 * so the budgets and the quota guard read other spending than was measured. `--confirm` is only a flag the caller types.
 */
const repricesTheCosts = (prog: string, args: string[]) =>
  runsCliVerb(prog, args, "costs", ["reprice"]);

/**
 * `session close` ends a session of the daemon (#3514): the app asks a person to confirm it, it drops
 * the queued messages and the open permission requests, and a team coordinator is closed with none of
 * the guards `team remove-member` has. The other session verbs undo or repeat with one more command.
 */
const endsASession = (prog: string, args: string[]) =>
  runsCliVerb(prog, args, "session", ["close"]);

/**
 * `session create` and `fork` start a session with a folder, a prompt, a model and a permission mode of
 * their own (up to `bypassPermissions`), spending the plan; `set-mode` and `apply-persona` change what a
 * live session may do without asking (a persona carries its own permission mode and instructions). The app
 * has the person fill a form or press a button; from a shell, any session could widen its own reach.
 */
const startsOrReshapesASession = (prog: string, args: string[]) =>
  runsCliVerb(prog, args, "session", ["create", "fork", "set-mode", "apply-persona"]);

/**
 * What guards a project's sessions, changed from a session's shell (#3457): `rules remove` drops a
 * permission rule the person saved, `autoapprove resume` turns the automatic approver back on for a
 * session that got third-party content. `--confirm` is only a flag the caller types.
 */
const changesWhatGuards = (prog: string, args: string[]) =>
  runsCliVerb(prog, args, "rules", ["remove"]) ||
  runsCliVerb(prog, args, "autoapprove", ["resume"]);

/**
 * What a plugin brings into the sessions, changed from a session's shell (#3516): install and update bring
 * code that runs in sessions, uninstall and the marketplace verbs take away or add what the person set up.
 * `pin`, `unpin`, `marketplace-update` and the reads stay ordinary. `--confirm-hash` is only a word the caller types.
 */
const changesPlugins = (prog: string, args: string[]) =>
  runsCliVerb(prog, args, "plugins", [
    "install",
    "update",
    "uninstall",
    "marketplace-add",
    "marketplace-remove",
  ]);

/** A dangerous command: when it applies to a program and its arguments, and what to call it. */
export const DANGEROUS: Array<{
  when: (prog: string, args: string[]) => boolean;
  reason: (prog: string) => string;
}> = [
  {
    when: (prog, args) => prog === "rm" && hasFlag(args, "r", ["--recursive", "-recurse"]),
    reason: () => "rm recursivo",
  },
  {
    when: (prog, args) => prog === "chmod" && hasFlag(args, "r", ["--recursive"]),
    reason: () => "chmod -R",
  },
  {
    when: (prog, args) =>
      ["del", "erase", "rd", "rmdir"].includes(prog) && args.some((a) => /^\/s$/i.test(a)),
    reason: (prog) => `${prog} /s`,
  },
  {
    when: (prog, args) => prog === "format" && /^[a-z]:/i.test(args[0] ?? ""),
    reason: () => "format de disco",
  },
  {
    when: (prog, args) =>
      ["remove-item", "ri"].includes(prog) && args.some((a) => /^-r(ec\w*)?$/i.test(a)),
    reason: () => "Remove-Item -Recurse",
  },
  {
    when: answersARequest,
    reason: () => "answers a permission request (flightdeckd approve or deny)",
  },
  {
    when: changesApprovers,
    reason: () => "changes the devices that may approve (flightdeckd approvers)",
  },
  {
    when: endsACard,
    reason: () =>
      "does what the app asks a person to confirm (flightdeckd card discard, complete, delete, merge-local, choose-variant, check-loop on or move --force)",
  },
  {
    when: changesTrustedHostKeys,
    reason: () =>
      "changes which server keys a host trusts, without the person confirming it in the app (flightdeckd ssh hostkey confirm or forget)",
  },
  {
    when: changesSshDestinations,
    reason: () =>
      "adds, changes or removes an ssh destination, or turns ~/.ssh/config hosts into destinations, without the person choosing it in the app (flightdeckd ssh add, edit, remove or import apply)",
  },
  {
    when: opensATerminal,
    reason: () =>
      "opens a terminal on the host, a shell that runs what is typed into it, without the person opening it in the app (flightdeckd terminal open or open-session)",
  },
  {
    when: enablesTerminals,
    reason: () =>
      "turns the host's terminals on, a full shell for whoever reaches the daemon, without the person choosing it in the app (flightdeckd terminal settings --enable)",
  },
  {
    when: changesAWatch,
    reason: () =>
      "changes what a card's PR watch does on its own, which sessions it wakes and what it spends, without the person choosing it in the app (flightdeckd watch set, extend, resolve-held or settings with a flag)",
  },
  {
    when: changesWhatGuards,
    reason: () => "changes what guards the sessions (flightdeckd rules remove, autoapprove resume)",
  },
  {
    when: changesAPersona,
    reason: () =>
      "changes what the app asks a person to confirm (flightdeckd persona save, remove, reset, trust or publish-agent)",
  },
  {
    when: resumesWithPower,
    reason: () =>
      "does what the app asks a person to confirm (flightdeckd history resume --force, or with a permission mode)",
  },
  {
    when: startsATeam,
    reason: () =>
      "starts or drops sessions the person has not approved one by one, some perhaps without permission prompts (flightdeckd team new, update, delete, add-member, remove-member, pause, resume, close or message)",
  },
  {
    when: endsASession,
    reason: () =>
      "ends a session the person did not end, drops its queued messages and its open permission requests, and skips the team's guard on a coordinator (flightdeckd session close)",
  },
  ...FLIGHTDECK_VERB_RULES,
  {
    when: startsOrReshapesASession,
    reason: () =>
      "starts a session, or changes what a live one may do or the persona it follows, without the person confirming it in the app (flightdeckd session create, set-mode, fork or apply-persona)",
  },
  {
    when: movesTheQuotaGuard,
    reason: () =>
      "moves or turns off the plan-quota guard that holds new cards back, so sessions can spend past the plan the person set (flightdeckd quota pause-at)",
  },
  {
    when: changesASpendLimit,
    reason: () =>
      "raises, moves or drops a cost limit that holds new cards back, so sessions can spend past what the person set (flightdeckd budget set, set-quota or remove)",
  },
  {
    when: repricesTheCosts,
    reason: () =>
      "rewrites the recorded cost of every message, so the budgets and the quota guard read other spending than was measured (flightdeckd costs reprice)",
  },
  {
    when: changesPlugins,
    reason: () =>
      "brings code that runs in sessions, or takes away what the person set up (flightdeckd plugins install, update, uninstall, marketplace-add or marketplace-remove)",
  },
  { when: (prog) => ["eval", "iex", "invoke-expression"].includes(prog), reason: (prog) => prog },
  {
    when: (prog, args) =>
      ["pwsh", "powershell"].includes(prog) && args.some((a) => /^-(e|ec|en\w*)$/i.test(a)),
    reason: () => "-EncodedCommand",
  },
];
