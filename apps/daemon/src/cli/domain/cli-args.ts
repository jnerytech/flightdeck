/** The words of the `flightdeckd` command line, parsed (issue #1593): what `parseArgs` returns. */
import type {
  AgentCfgItem,
  BoardColumn,
  MessageStatus,
  VaultOutcome,
  VaultRequester,
} from "@flightdeck/protocol";
import type { RuntimeKind } from "../../config.ts";
import type { ProjectFields } from "../../projects/index.ts";
import type { SessionStartOptions } from "../../sessions/index.ts";
import type { SshSaveFields } from "../../ssh/index.ts";

export type ServiceAction = "install" | "uninstall" | "status" | "stop" | "start";

export interface CliArgs {
  command:
    | "account"
    | "action"
    | "activity"
    | "agentcfg"
    | "alert"
    | "approve"
    | "approvers"
    | "askpass"
    | "autoapprove"
    | "automation"
    | "backup"
    | "bg"
    | "board"
    | "boardsync"
    | "budget"
    | "card"
    | "changes"
    | "channel"
    | "claude"
    | "costs"
    | "daemon"
    | "db"
    | "deny"
    | "doctor"
    | "external"
    | "file"
    | "github"
    | "harness"
    | "help"
    | "history"
    | "hook"
    | "hooks"
    | "host"
    | "issues"
    | "knowledge"
    | "logs"
    | "mcp"
    | "memory"
    | "message"
    | "names"
    | "pair"
    | "persona"
    | "plugins"
    | "project"
    | "quota"
    | "releases"
    | "requests"
    | "resources"
    | "restore"
    | "review"
    | "rewind"
    | "roi"
    | "rules"
    | "runenv"
    | "send"
    | "service"
    | "session"
    | "sessions"
    | "setup"
    | "snapshots"
    | "snippet"
    | "ssh"
    | "start"
    | "statusline"
    | "task"
    | "team"
    | "telemetry"
    | "template"
    | "terminal"
    | "trace"
    | "ui"
    | "update"
    | "usage"
    | "vault"
    | "version"
    | "watch"
    | "workflow"
    | "worktree";
  /** `service <action>`, `hooks <action>`, `history reindex` or `action list|run`. */
  action?:
    | ServiceAction
    | "add"
    | "add-member"
    | "apply"
    | "apply-persona"
    | "arena"
    | "boards"
    | "budget"
    | "by-url"
    | "bypass"
    | "card"
    | "check"
    | "check-loop"
    | "choose-variant"
    | "clear-persona"
    | "clone" // `project` (#3515)
    | "close"
    | "commit"
    | "complete"
    | "config"
    | "create"
    | "create-card"
    | "decisions"
    | "delete"
    | "deny"
    | "describe"
    | "detail"
    | "detect-provider" // `project` (#3515)
    | "diff"
    | "dirs"
    | "disable"
    | "discard"
    | "dismiss-unblocked"
    | "edit"
    | "enable"
    | "end-orphan"
    | "enroll"
    | "export"
    | "extend"
    | "favorite"
    | "feed"
    | "files"
    | "follow"
    | "fork"
    | "get"
    | "harness-apply" // `project` (#3515)
    | "harness-commit" // `project` (#3515)
    | "harness-draft" // `project` (#3515)
    | "harness-export" // `project` (#3515)
    | "harness-preview" // `project` (#3515)
    | "history"
    | "hostkey-check"
    | "hostkey-confirm"
    | "hostkey-forget"
    | "idle"
    | "import-apply"
    | "import-history"
    | "import-preview"
    | "index"
    | "interrupt"
    | "interrupted"
    | "issues" // `project` (#3515)
    | "keep-awake"
    | "link"
    | "list"
    | "log"
    | "login" // `project` (#3515)
    | "logout" // `project` (#3515)
    | "marketplace-add"
    | "marketplace-remove"
    | "marketplace-update"
    | "merge-local"
    | "message"
    | "meta-set"
    | "move"
    | "new"
    | "open"
    | "open-session"
    | "parse"
    | "pause"
    | "pause-at"
    | "pin"
    | "pr"
    | "pr-comments"
    | "pr-comments-send"
    | "pr-create"
    | "preview"
    | "preview-update"
    | "prune"
    | "publish-agent"
    | "read"
    | "refresh" // `project` (#3515)
    | "reindex"
    | "remove"
    | "remove-member"
    | "render"
    | "report"
    | "repos" // `project` (#3515)
    | "reprice"
    | "reset"
    | "resolve-held"
    | "respawn"
    | "results"
    | "resume"
    | "revert"
    | "review"
    | "rules"
    | "rules-set"
    | "run"
    | "runs"
    | "save"
    | "scan" // `project` (#3515)
    | "search"
    | "send"
    | "session"
    | "sessions"
    | "set"
    | "set-effort"
    | "set-feed"
    | "set-map"
    | "set-mode"
    | "set-model"
    | "set-push"
    | "set-quota"
    | "set-status"
    | "settings"
    | "show"
    | "since"
    | "sleep"
    | "spec"
    | "stack" // `project` (#3515)
    | "start-arena"
    | "subagents"
    | "suggest"
    | "summary"
    | "sync-now"
    | "tail"
    | "team"
    | "teleport"
    | "template-add"
    | "templates"
    | "templates-delete"
    | "templates-list"
    | "test"
    | "toggle"
    | "tool"
    | "trace"
    | "trust"
    | "trust-inspect" // `project` (#3515)
    | "trust-state" // `project` (#3515)
    | "undo"
    | "undo-revert"
    | "unlink"
    | "unpin"
    | "update"
    | "update-from-base"
    | "updates"
    | "use"
    | "validate"
    | "validation-template"
    | "watch"
    | "write";
  /** `external message <session> --text <text>`: the Claude session id of a terminal. */
  externalSession?: string;
  /** `message send <to> <text>`. */
  to?: string;
  text?: string;
  /** `message idle|read <session>`, with `--last N` for read; `requests --session`. */
  session?: string;
  /** `--host <name>`: ask the paired host of that name instead of this machine's daemon (#3429). */
  host?: string;
  /** `send <session> <text>`: the session that gets the text, its name or its id. */
  sendTo?: string;
  /** `ssh hostkey check|test <target>`: the destination, its name or its id. */
  sshTarget?: string;
  /** `ssh hostkey confirm <target> --fingerprint <SHA256:...>`: the fingerprint the person read and accepts. */
  sshFingerprint?: string;
  /** `ssh import apply --alias <name>...`: the `~/.ssh/config` names to turn into destinations. */
  sshAliases?: string[];
  /** `terminal open --cwd <folder>`, `open-session --session <name|id>` and `settings --enable --confirm`, kept apart from the flags other commands also read. */
  terminalCwd?: string;
  terminalSession?: string;
  terminalPersona?: string;
  terminalConfirm?: true;
  /** `agentcfg list|read|write <project>` (#3617): the project word, `--kind`, `--path`, `--file`, `--expected-hash` and `--new`; `--origin` and `--confirm` are the shared fields. */
  agentcfgWords?: string[];
  agentcfgKind?: AgentCfgItem["kind"];
  /** `--path`, of `agentcfg read|write` and `review add`. */
  pathFlag?: string;
  agentcfgFile?: string;
  agentcfgHash?: string;
  agentcfgNew?: true;
  /** `mcp list <project>`, `mcp status <session>` or `mcp test <project> <server>` (#3616): the operands; a bare `mcp` is the stdio server and has none. */
  mcpWords?: string[];
  /** `workflow list|templates <project>`, `validate <project> <name>`, `run|resume <run>` (#3628): the operands; `watch` has none. */
  workflowWords?: string[];
  /** `template start <template>` (#3738): the template's id. */
  templateWords?: string[];
  /** `template start --field <id>=<value>`, one per field the template asks for. */
  templateFields?: string[];
  /** `task results <session>` or `task preview <session> <path>` (#3738). */
  taskWords?: string[];
  /** `harness templates delete <template>` (#3738): the harness template's id. */
  harnessWords?: string[];
  /** `knowledge <verb> <project>` (#3623): a project's name or id, or its folder. */
  knowledgeProject?: string;
  /** `knowledge set-status <project> <file> --status <status> --hash <hash>` and `create <project> <kind> <title>`. */
  knowledgeFile?: string;
  knowledgeStatus?: "valid" | "transitional" | "obsolete";
  knowledgeKind?: "adr" | "rfc" | "prd";
  knowledgeTitle?: string;
  /** `knowledge set-feed --on|--off`. */
  knowledgeFeed?: boolean;
  /** `mcp toggle --enable|--disable` (#3616): the direction, moved off the terminal flags it shares. */
  mcpEnabled?: boolean;
  /** `terminal close <terminal>`: the terminal to close, its id. */
  terminalId?: string;
  /** `terminal open|open-session --cols <n> --rows <n>`: the size the terminal opens at. */
  terminalCols?: number;
  terminalRows?: number;
  /** `terminal open ... -- <program> <argument>...`: what runs in the terminal, never through a shell. */
  terminalArgv?: string[];
  /** `terminal open --claude [--resume <id>] [--persona <id>]`: Claude Code in the folder, not a shell. */
  terminalClaude?: true;
  terminalResume?: string;
  /** `terminal close --kill`: end the process, not only detach. */
  terminalKill?: true;
  /** `terminal settings --enable|--disable`: whether the host's terminals are on. */
  terminalEnable?: true;
  terminalDisable?: true;
  /** `ssh add|edit`: the flags that set a destination. */
  sshSave?: SshSaveFields;
  /** `watch get|trace|describe|set|extend|resolve-held|follow <card>`, `watch by-url <link>` or `watch settings <project>`: the operand. */
  watchTarget?: string;
  /** `snapshots list|files`, `rewind preview` and `trace get|export`: the Claude session id. */
  checkpointSession?: string;
  /** `snapshots files <id> <n>` and `rewind preview <id> <turn>`: the turn number. */
  checkpointTurn?: number;
  /** `trace export --include-content`: the prompts and results too, with secrets replaced. */
  includeContent?: true;
  /** `rewind undo <id> --preview` (#4041): list the files an undo would change, and change none. */
  undoPreview?: true;
  /** `memory list|read|budget|suggest <project>`: the project, by name or id. */
  memoryProject?: string;
  /** `memory read <project> <name>`: the file, a plain name inside the memory folder. */
  memoryName?: string;
  /** `worktree list [<project>]` and `worktree remove <project> <path>...`: the project, by name or id. */
  worktreeProject?: string;
  /** `worktree remove <project> <path>...`: the folders to remove. */
  worktreePaths?: string[];
  /** `issues list|get <project>`: the project, by name or id. */
  issuesProject?: string;
  /** `github issues|start <owner/name>` (#3703): the repository. */
  githubWords?: string[];
  /** `github start --mode` (#3703): a card or a Claude session on the clone. */
  githubMode?: "card" | "session";
  /** `github start --issue <n>` (#3703): the issue whose text is the prompt. */
  githubIssue?: string;
  /** `github login --cancel` (#3703): end the sign-in that is running. */
  githubCancel?: boolean;
  /** `issues get <project> <id>` and `issues create-card <project> <ref>`: the issue's id or reference. */
  issuesId?: string;
  /** `logs tail --lines <n>`: how many lines of the daemon log, 1 to 500. */
  logLines?: number;
  /** `alert list <project>`: the project, by name or id. */
  alertProject?: string;
  /** `activity since <time>`: the instant, as UTC ISO text. */
  activitySince?: string;
  /** `changes get|watch <target>` or `changes sessions <file>`: the operand. */
  changesOperand?: string;
  /** `changes revert|undo-revert <target> <file>`: the file. */
  changesPath?: string;
  /** `changes commit`: each `--digest <path>=<digest>` the person saw, in the order typed. */
  changesDigests?: Array<[string, string]>;
  changesBranch?: string;
  changesRemote?: string;
  /** `changes commit --message`, `changes pr --title` and `--body`, `--confirm` of the writes. */
  changesMessage?: string;
  changesTitle?: string;
  changesBody?: string;
  changesConfirm?: true;
  /** `file list|read|search <target>`: `session:<id>`, `card:<id>`, `terminal:<id>` or `project:<id>`. */
  fileTarget?: string;
  /** `file read <target> <path>`, `file dirs [<path>]` and `file files <path>`: the path. */
  filePath?: string;
  /** `file list --dir`: the folder of the repository, "" for its root. */
  fileDir?: string;
  /** `file search --query`, `--mode` and `--limit`. */
  fileQuery?: string;
  fileMode?: "name" | "content";
  /** `ui set --mode` and `--lock` (true) or `--unlock` (false): what to change; what is not given stays as it is. */
  uiMode?: "full" | "simple";
  uiLock?: boolean;
  fileLimit?: number;
  /** `file dirs|files --hidden`. */
  fileHidden?: true;
  /** `file write --file`: the new text's file, or `-` for standard input. */
  fileText?: string;
  /** `file write --hash`: the sha256 `file read` printed, the version the write replaces. */
  fileHash?: string;
  /** `file write --confirm`. */
  fileConfirm?: true;
  /** `review list|add|send <target>`: `session:<id>`, `card:<id>`, `terminal:<id>` or `project:<id>`. */
  reviewTarget?: string;
  /** `review update|remove <comment>`: the comment's id. */
  reviewComment?: string;
  /** `review add --side new|old`: the side of the diff; `new` when absent. */
  reviewSide?: "new" | "old";
  /** `review add --lines <start>[-<end>]`: the lines the comment covers. */
  reviewLines?: { start: number; end: number };
  /** `runenv config <project>` or `runenv get <card>`: the operand. */
  runenvTarget?: string;
  /** `automation list|save <project>` or `automation runs|enable|disable|remove <automation>`: the operand. */
  automationTarget?: string;
  /** `automation save --automation <id>`: the automation to change; `--name` is `personaName`. */
  automationId?: string;
  /** `automation save --max-runs <n>`. */
  maxRuns?: number;
  /** `automation save --external-authors on|off`. */
  externalAuthors?: boolean;
  /** `action save --secret-ids a,b`: the ids of the secrets the vault has, so a reference to another is refused. */
  secretIds?: string[];
  /** `automation save --definition-file <file>`: the JSON of the trigger and the action. */
  definitionFile?: string;
  /** `boardsync status <project>` or `boardsync log <card>`: the operand. */
  boardsyncTarget?: string;
  /** `boardsync link <project> <board>`: the board's id. */
  boardsyncBoard?: string;
  /** `boardsync link|set-map --map <status>=<column>`, each pair once. */
  boardsyncMap?: Record<string, BoardColumn>;
  /** `boardsync set-push --on|--off`. */
  boardsyncPush?: boolean;
  /** `watch resolve-held <card> <round>`: the round. */
  watchRound?: string;
  /** `watch set|settings`: `--enable` is true, `--disable` false and `--default` (set only) null. */
  watchSwitch?: boolean | null;
  /** `watch extend --rounds <n>`: the rounds the card is allowed on top. */
  watchRounds?: number;
  /** `watch resolve-held --push|--drop`. */
  watchResolution?: "push" | "drop";
  /** `watch settings`: the fields the flags set, as the protocol's patch. */
  watchPatch?: Record<string, unknown>;
  /** The flags of the watch verbs that were typed, to refuse one on a verb that does not take it. */
  watchFlags?: string[];
  /** `session summary|files <session>`: the session to read, its name or its id. */
  sessionRef?: string;
  /** `session teleport <session> --to <host> --repo <path>`: the host to move it to and the project there (issue #3704). */
  teleport?: { to?: string; repo?: string };
  /** `session set-model|set-effort <session> <value>`: the model or the effort, or `default`. */
  sessionValue?: string;
  /** `session meta set <session> name=... pinned=... archived=...`: the fields to change. */
  sessionMeta?: { name?: string | null; pinned?: boolean; archived?: boolean };
  /** `session create|fork|apply-persona|clear-persona`: the options of the verb. */
  sessionStart?: SessionStartOptions;
  /** `approve|deny <request>`: the id of the permission request. */
  requestId?: string;
  /** `approve|deny --message`: what the answer tells Claude. */
  answerMessage?: string;
  /** `approve --hold`: accepted for older scripts; it sends nothing, a high-risk allow is made in the app (#3439). */
  hold?: boolean;
  last?: number;
  /** `message team <team>`. */
  team?: string;
  /** `message history` (#3622): `--team`, `--with-host` and `--status`; `--session`, `--days` and `--limit` are the shared fields. */
  messageTeam?: string;
  withHost?: string;
  messageStatus?: MessageStatus;
  policyFile?: string;
  unpause?: string[];
  /** `team show <team>`. */
  teamId?: string;
  /** `team new <goal> --workers N | --worker <spec>... [--coordinator <spec>] [--check <command>...]`; `--name` is `personaName`, `--confirm` is `confirm`. */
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
  /** `quota history <window> [--hours n]`, `quota pause-at <0-1|off>` (null is off), `usage [--days n]` (#3460; `days` is also the `vault` window below). */
  quotaWindow?: string;
  quotaPauseAt?: number | null;
  /** `host sleep <minutes>` and `host keep-awake|pause|updates|bypass <on|off>` (#3699). */
  hostMinutes?: number;
  hostSwitch?: "on" | "off";
  /** `resources pause-at <0-1|off>` (null is off) and `resources end-orphan <pid> <start-ticks>` (#3699). */
  resourcesPauseAt?: number | null;
  orphanPid?: number;
  orphanTicks?: number;
  hours?: number;
  /** `budget set|set-quota` and `budget remove <id>` (#3460); `--scope` and `--project` are the shared flags. */
  budgetId?: string;
  budgetPeriod?: "day" | "month";
  budgetWindow?: "five_hour" | "seven_day";
  limitUsd?: number;
  limitPct?: number;
  budgetAction?: "notify" | "queue";
  /** `costs session|card|run <id>`: the Claude session, card or run id. */
  costsId?: string;
  /** `costs sessions <id>...`: the Claude session ids. */
  costsIds?: string[];
  /** `telemetry session <id>`: the Claude session id. */
  telemetryId?: string;
  /** `action ... --project <id>`, `card ... --project <name or id>`. */
  project?: string;
  /** `card show|start <card>` and `card new <title>`; `card new --description <text>`; `card start --workflow <name>`; `--json`. */
  cardId?: string;
  cardTitle?: string;
  /** `card pr-comments-send <card> <comment-id>...`: the comments to send to the card's session. */
  commentIds?: string[];
  /** `card move <card> <column> [--position n] [--force]`, `card complete|discard|delete --confirm`, `card update --estimate ... --blocked-by ...`. */
  column?: string;
  /** `--title`, until the end of the arguments says whether the action takes it. */
  titleFlag?: string;
  position?: number;
  force?: true;
  confirm?: true;
  /** `plugins install|update --confirm-hash <hash> [--accept-command <sha256>]`, `--plugin-scope user|project|local`, and the source or name `marketplace-add|remove|update` takes (#3516). */
  confirmHash?: string;
  acceptCommand?: string;
  pluginScope?: "user" | "project" | "local";
  marketplace?: string;
  /** `approvers watch --follow`. */
  follow?: true;
  squash?: true;
  /** `card start-arena --variant ...` (repeats); `card choose-variant <card> <variant>`; `card check-loop <card> on|off --rounds n`. */
  variants?: string[];
  variant?: string;
  loop?: "on" | "off";
  rounds?: number;
  /** `board settings --max-parallel-runs`. */
  maxParallelRuns?: number;
  estimate?: string;
  validationNote?: string;
  specPath?: string;
  blockedBy?: string;
  description?: string;
  workflow?: string;
  /** `card review` and `persona list|show|subagents`: the language of the text. */
  language?: "en" | "pt-BR";
  json?: true;
  /** `persona show|save|remove|reset|publish-agent <id>`. */
  personaId?: string;
  /** `persona save`: the persona's fields, as flags. */
  personaName?: string;
  /** `rules remove <rule>`: the rule, as `rules list` printed it. */
  rule?: string;
  body?: string;
  bodyFile?: string;
  model?: string;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  tools?: string[];
  permissionMode?: string;
  icon?: string;
  /** `autoapprove list --limit` and `history list|search|get --limit`: how many to read. */
  limit?: number;
  /** `persona trust --hash`: the start of the hash `persona list` showed. */
  hash?: string;
  /** `persona list --scope <host|project|all>`. */
  scope?: "host" | "project" | "all";
  /** `action run <name>` or `action runs <name>`. */
  actionName?: string;
  /** `action list --plain`: lines for a person, where `--json` is the stable value. */
  plain?: boolean;
  /** `snippet get <name>` (phase 18). */
  snippetName?: string;
  /** `snippet ... --project-path <path>`: the project whose snippets count too. */
  projectPath?: string;
  /** `snippet list --query <text>`. */
  query?: string;
  /** `snippet parse <file>`: the file to read, or `-` for stdin. */
  snippetFile?: string;
  /** `snippet render --value name=value`, repeatable. */
  snippetValues?: Record<string, string>;
  /** `snippet import-history --reveal`: show the commands the secret scan hid. */
  snippetReveal?: boolean;
  /** `snippet save --run <command>`: a command snippet. */
  snippetRun?: string;
  /** `snippet save --text <prompt>`: a prompt snippet. */
  snippetText?: string;
  /** `bg stop|respawn|message <id>`: the id of the background session. */
  bgId?: string;
  /** `bg start|message`'s flags, moved out of the shared fields by `takeBgFlags`; `--card` is theirs alone. */
  bgFlags?: {
    cwd?: string;
    prompt?: string;
    card?: string;
    name?: string;
    persona?: string;
    text?: string;
  };
  /** `snippet import-history --select <id,id,...>`: the candidates to make snippets. */
  snippetSelect?: string[];
  /** `snippet use --terminal <id>`: the terminal the command is typed into. */
  snippetTerminal?: string;
  /** `snippet use --enter`: also press Enter, which runs the command. */
  snippetEnter?: boolean;
  /** `snippet favorite --off`: clear the mark. */
  snippetOff?: boolean;
  /** `action run ... --param k=v`, repeatable. */
  params?: Record<string, string>;
  /** `service ... --dry-run`: print, change nothing. */
  dryRun?: true;
  config?: string;
  runtime?: RuntimeKind;
  /** `pair --rotate`: generate a new token first. */
  rotate?: true;
  /** `setup --yes --folders a,b`: no questions, the folders come from here. */
  yes?: true;
  folders?: string[];
  /** `hook session-start --url <receptor> --token <hooks.token>`, as `hooks install` writes it. */
  url?: string;
  token?: string;
  /** `channel --launch <id>`: the `flightdeckd claude` launch this channel serves. */
  launch?: string;
  /** `backup --out <file>`. */
  out?: string;
  /** `restore <file>`. */
  file?: string;
  /** `update --from <binary> [--allow-downgrade]`; `history list|search --from <time>`. */
  from?: string;
  allowDowngrade?: true;
  /** `history list|search|get|tool`: what to read (issue #3461); `--to` is `until`, `message send` has a `to` of its own. */
  cwd?: string;
  projectKey?: string;
  until?: string;
  origin?: "flightdeck" | "external" | "project" | "user";
  /** `vault decisions|rules|rules preview <secret>`, `vault decisions|report --days`, `vault report --csv`. */
  secretId?: string;
  days?: number;
  csv?: true;
  /** `vault rules preview`: the use to ask about. `--action` is `useAction`, `--tag` repeats, `--at` is milliseconds. */
  requester?: VaultRequester;
  purpose?: "ssh" | "action" | "run_with_secret";
  useAction?: string;
  tags?: string[];
  risk?: "low" | "medium" | "high";
  /** `vault decisions --outcome`: how the use ended (#3497). */
  outcome?: VaultOutcome;
  approval?: "always" | "never" | "first-per-session";
  at?: number;
  /** `plugins detail|preview|preview-update <plugin>`, `plugins preview --dir <folder>` (#3516). */
  plugin?: string;
  pluginDir?: string;
  /** `project <verb> <folder>...`, `project harness-preview|harness-apply --parts a,b [--template id]` (#3515). */
  projectPaths?: string[];
  projectParts?: string[];
  projectTemplate?: string;
  /** `project harness-apply|harness-commit --digests <file> [--reformat]` (#3515). */
  projectDigests?: string;
  projectReformat?: true;
  /** `project scan --depth <1-3>` (#3737). */
  projectDepth?: number;
  /** `project clone <url> --root <folder>`: an allowed folder of the host (#3737). */
  projectRoot?: string;
  /** `project update|detect-provider <name or id>`. */
  projectRef?: string;
  /** Every word of `project <verb>` before the first flag, whichever verb takes it as what. */
  projectWords?: string[];
  /** `project harness-export <folder> <id> <title>`: the id and the title (empty when not typed). */
  projectExport?: { id: string; title: string };
  /** `project add|update`'s fields as flags; `--name` is `personaName`. */
  projectFields?: ProjectFields;
  hideAutomated?: true;
  cursor?: string;
  tail?: true;
  claudeSessionId?: string;
  uuid?: string;
  index?: number;
  /** `claude [args]`: everything after `claude` belongs to the real claude. */
  claudeArgs?: string[];
  /** `askpass <prompt...>`: what ssh is asking for. */
  askpassPrompt?: string;
}
