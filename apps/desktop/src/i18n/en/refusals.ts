import { actionsRefusal } from "./actions-refusals.ts";
import { agentsRefusal } from "./agents-refusals.ts";
import { automationRefusal } from "./automation-refusals.ts";
import { boardRefusal } from "./board-refusals.ts";
import { reviewRefusal } from "./review-refusals.ts";
import { sshRefusal } from "./ssh-refusals.ts";

/** What a refusal of the daemon, of the assistant and of the snippets says, one entry per code. */
export const refusals = {
  daemonRefusal: {
    account_refresh_too_soon: "The account was read a moment ago: try again in {waitSeconds} s.",
    account_unavailable:
      "This host's Claude account could not be read. Check that `claude` is installed there, then try again.",
    autoapprove_resume_confirm: "Resuming auto-approval needs your confirmation.",
    terminal_enable_confirm:
      "Turning the terminal on gives a full shell on this host: confirm it to go on.",
    central_confirm: "Changing the host's ~/.claude/settings.json needs your confirmation.",
    service_confirm: "Installing the service on the host needs your confirmation.",
    service_unsupported:
      "This host has no service manager that can start flightdeckd at boot ({platform}).",
    permission_request_closed: "The permission request {id} is not open.",
    hold_required: "A high-risk request is approved only by holding the button.",
    approval_challenge_busy: "Too many approvals are waiting on this host: try again in a minute.",
    approval_enroll_closed:
      "This host is not accepting a new device: open enrollment at the host with flightdeckd approvers enroll.",
    approval_last_key:
      "This is the last enrolled device: remove it at the host with flightdeckd approvers reset.",
    input_changed: "A request is approved as it was asked: the answer changes what it runs.",
    update_needs_service:
      "The daemon does not run as a service: update on the host with flightdeckd update --from <new binary>.",
    update_signature_failed: "The update could not be verified: {why}",
    messaging_session_missing: "The session {id} does not exist.",
    messaging_plain_session:
      "A plain claude with no channel only receives through Claude Code's own exchange.",
    messaging_channel_down: "The terminal's channel is not connected.",
    messaging_idle_other_host:
      "The session {address} is on another host: the idle notice only covers sessions of this host.",
    messaging_asker_unknown:
      "The session that is asking does not exist on this host: it is not known who is sending.",
    messaging_target_not_found: "The session {address} was not found.",
    messaging_host_unknown: "The host {host} is not known: the app describes the hosts.",
    messaging_peer_not_found: "The session {address} was not found on the host {host}.",
    messaging_self: "A session does not message itself.",
    messaging_no_route:
      "The sessions are not in the same project or team, and no exception in Settings frees this pair.",
    messaging_read_other_host:
      "The session is on another host: read_session only reads sessions of this host.",
    messaging_policy_invalid: "The messaging rules are not valid: {errors}",
    messaging_text_empty: "The message is empty.",
    messaging_text_too_big: "The message is above 32 KB.",
    messaging_pair_paused:
      "These two sessions are paused after a message loop: release the pair in Settings.",
    messaging_limit_loop:
      "More than {messages} messages in {minutes} minutes went back and forth between these sessions: the pair was paused.",
    messaging_limit_pair:
      "The limit of {limit} messages per hour between these two sessions was reached.",
    messaging_limit_session: "The limit of {limit} messages per hour for this session was reached.",
    messaging_session_ended: "The session has ended.",
    messaging_restarted: "The daemon restarted before the message was delivered.",
    messaging_relay_expired:
      "The app did not carry the message to the other host within 24 hours: it was not sent.",
    messaging_relay_session_only: "Only messages between sessions cross hosts.",
    messaging_relay_other_host: "The message is for the host {host}, not this one.",
    spec_template_untrusted:
      "This project has its own spec template, but the project is not trusted, so the built-in one was used. Trust the project to use it.",
    spec_template_unsafe:
      "The project's spec template was not used (it is a link, has a second name or is not a plain file): the built-in one was.",
    spec_template_too_big:
      "The project's spec template was not used (it is over 32 KiB): the built-in one was.",
    spec_template_empty:
      "The project's spec template was not used (it is empty): the built-in one was.",
    name_blank: "The name cannot be blank.",
    session_unnamed: "The session {id} has no name.",
    terminal_disabled: "The terminal is off on this host: turn it on in the host's settings.",
    terminal_stopping: "The daemon on this host is stopping: no terminal opens now.",
    terminal_ended: "The terminal {id} has already ended.",
    terminal_limit: "This host allows {max} terminals: close one to open another.",
    claude_here_unavailable: '"Claude here" is not available on this host.',
    terminal_open_failed: "The terminal could not be opened: {why}",
    update_no_binary: "There is no daemon binary for {platform}-{arch}.",
    update_confirm: "Updating the daemon needs your confirmation.",
    shutdown_confirm: "Stopping the daemon needs your confirmation.",
    update_manifest_unchecked:
      "The daemon has not checked for an update yet: try again in a moment.",
    update_manifest_no_binary: "The release {version} has no binary for {key}.",
    releases_unavailable: "The release notes could not be read from GitHub: try again later.",
    perm_rule_other_tool: "That rule belongs to another tool ({tool}).",
    perm_rule_too_broad:
      "That rule would also allow {tool} uses of {level} risk, more than this request: narrow it.",
    perm_rule_content_invalid: "The rule's content is not valid: one line, up to 500 characters.",
    perm_destination_denied: "The destination {destination} is not allowed for a rule.",
    perm_mode_denied: "The mode {mode} cannot be set from an answer.",
    perm_tool_always_asks: "This tool always asks: no rule can allow it.",
    perm_not_suggested: "That is neither one of the request's suggestions nor a project rule.",
    ...automationRefusal,
    branch_invalid: "{name} is not a valid branch name.",
    watch_off: "This card's PR is not watched: turn the watch on first.",
    watch_extend_blocked: "More rounds would not help: {reason}",
    watch_round_not_held: "That round is not held: there is nothing to push or drop.",
    watch_pr_not_open: "The card's PR is {state}: nothing is pushed to it.",
    watch_held_moved:
      "The branch has new commits since the round was held: look at them before you push or drop.",
    trust_root_refused:
      "This folder is an allowed folder that holds several projects, or a folder above one: trust the project's own folder instead.",
    trust_path_differs:
      "That folder is really {path}: the device confirms the folder the host trusts, so open that one and try again.",
    harness_path_differs:
      "That folder is really {path}: the device confirms the folder the host writes to, so open that one and try again.",
    plugin_path_differs:
      "That folder is really {path}: the device confirms the folder the host installs from, so pick that one and try again.",
    harness_confirm: "Changing the Claude Code setup needs your confirmation.",
    changes_commit_confirm: "Confirm the commit before it is made.",
    changes_pr_confirm: "Confirm the PR before it is opened.",
    budget_needs_project: "A project budget needs a project: choose one.",
    budget_not_found: "That budget no longer exists.",
    telemetry_confirm: "Changing ~/.claude/settings.json asks for your confirmation.",
    telemetry_owned_keys:
      "settings.json already sets {keys}: those are yours, so nothing was changed. Remove them and try again.",
    telemetry_port:
      "The telemetry receiver has no fixed port: set telemetry.port (or hooks.port) in the host's config.",
    period_inverted: "The period is backwards: {from} is after {to}.",
    cwd_missing: "The folder {cwd} does not exist on this host.",
    persona_not_object: "A persona must be an object.",
    persona_field_unknown: "Unknown field: {field}.",
    persona_id_format:
      "The id takes lowercase letters, digits and hyphens, 1 to 40 (it becomes a file and agent name).",
    persona_field_required: "{field} is required.",
    persona_field_length: "{field}: 1 to {max} characters.",
    persona_field_line: "{field}: 1 to {max} characters, on a single line.",
    persona_field_invalid: "{field} is not valid.",
    persona_effort: "effort must be one of: {values}.",
    persona_mode: "permissionMode must be one of: {values}.",
    persona_body_empty: "The persona's body cannot be empty.",
    persona_body_big: "The body is over 8 KB.",
    persona_body_control: "The body has control characters.",
    persona_has_secret: "The persona has a secret ({kinds}): instructions carry no secrets.",
    persona_tools_list: "tools: a list of up to 50 names.",
    persona_tools_names: "tools: plain tool names, with no repeats and no permission rules.",
    roi_period_invalid: "The period must be real days, at most a year long.",
    root_path_differs:
      "That folder is really {path}: the device confirms the folder the host stores, so add that one and try again.",
    session_not_ended: "The session is still running: there is nothing to resume.",
    session_not_running: "The session has no running process: resume it first.",
    mcp_set_not_live: "The session is not running, so its MCP servers cannot be changed.",
    mcp_query_not_live: "The session is not running, so its MCP servers cannot be queried.",
    bypass_confirm: "Turning on sessions without permission prompts needs your confirmation.",
    session_maybe_active:
      "The session may be in use elsewhere: resume it anyway only if you are sure it is not.",
    ...actionsRefusal,
    ...agentsRefusal,
    ...boardRefusal,
    ...reviewRefusal,
    ...sshRefusal,
  },
  assistantRefusal: {
    assistant_not_configured: "Choose an AI provider in Settings, Assistant, first.",
    assistant_empty_input: "Write something first.",
    assistant_too_long: "The text is too long for the assistant (at most {max} characters).",
    assistant_secret_found:
      "Nothing was sent: the text looks like it holds a secret ({labels}). Remove it and try again.",
    assistant_vault_value:
      "Nothing was sent: the text holds the value of a vault secret ({names}). Remove it and try again.",
    assistant_quota_blocked:
      "The host's Claude plan is at its limit until {until}. Try again then, or choose another provider.",
    assistant_host_unavailable: "Claude Code on the host cannot answer: {detail}",
    assistant_auth: "The provider refused the key. Check it in Settings, Assistant.",
    assistant_credits: "The provider says there is no credit left on this key.",
    assistant_rate_limited: "Too many requests right now. Wait a moment and try again.",
    assistant_repo_other_host:
      "The assistant host is not this card's host and cannot read its repository. Choose the card's host or an API key.",
    assistant_overloaded: "The provider is overloaded. Try again in a moment.",
    assistant_routing_unavailable:
      "No provider of this model on OpenRouter takes the request without collecting data. Turn off the data switch in Settings, or pick another model.",
    assistant_model_unavailable:
      "The provider does not offer this model. Pick another one in Settings.",
    assistant_truncated:
      "The answer was cut short before it ended. Try again, or use a shorter text.",
    assistant_refused: "The model declined to answer this text.",
    assistant_bad_output: "The model gave an answer that cannot be used. Try again.",
    assistant_placeholders_changed:
      "The suggestion changed the snippet's variables, so it is not offered. Try again.",
    assistant_timeout: "The provider took too long to answer.",
    assistant_cancelled: "Cancelled.",
    assistant_offline: "The provider cannot be reached. Check the connection.",
    assistant_no_changes: "There are no changes to describe.",
    assistant_not_a_repo: "This folder is not a git repository.",
    assistant_request_id: "Request id: {id}",
    assistant_key_invalid: "That is not a usable key: {why}.",
    assistant_key_store:
      "The system's credential store could not be reached. Try again, or check that it is unlocked.",
  },
  snippetRefusal: {
    name_invalid: "Name must be 1 to 64 characters: letters, numbers, space, . _ -",
    needs_run: "A command needs something to run.",
    needs_text: "A prompt needs text.",
    no_text: "A command has no text: use the command field only.",
    no_run: "A prompt has no command: use the text field only.",
    too_big: "The snippet is too big.",
    control_command: "A command is one line, without control characters.",
    control_prompt: "The text has control characters.",
    var_name:
      "{name} is not a valid variable name: use letters, digits and _, and do not start with a digit.",
    var_special: "{name} is a special variable: it comes from the context, so do not declare it.",
    var_unused: "The variable {name} is not used in the text.",
    too_many_tags: "At most {max} tags.",
    tag_invalid: "A tag is invalid: up to 30 characters, no commas.",
    too_many_options: "Too many options in {name}.",
    options_plain: "The options of {name} are plain text, without repeats.",
    default_control: "The default of {name} has control characters.",
    default_not_option: "The default of {name} must be one of its options.",
    value_control: "The value of {name} has a line break or control characters.",
    value_not_option: "{name}: the value is outside the options ({options}).",
    missing_values: "Missing values: {names}.",
    name_taken: "A snippet named {name} already exists.",
    not_found: "That snippet was not found.",
    secret: "The snippet has a secret ({kinds}): keep it in the vault, or turn it into an action.",
  },
};
