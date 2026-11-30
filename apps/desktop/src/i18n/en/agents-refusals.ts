/** What the daemon says when it refuses a persona, an agent setting, a plugin, the harness, a runtime, a teleport or a team. */
export const agentsRefusal = {
  plugin_arg_refused: "The value {value} is refused: it would read as an option.",
  plugin_not_installed: "{id} is not installed.",
  marketplace_missing: "The marketplace {marketplace} does not exist.",
  plugin_not_in_marketplace: "{id} is not in the marketplace.",
  marketplace_update_failed: "The marketplace {marketplace} could not be refreshed: {why}",
  plugin_preview_unavailable_update: "The content of {id} cannot be shown before updating.",
  plugin_validate_refused: "The plugin validator refused it: {errors}",
  plugin_preview_unavailable_install: "The content of {name} cannot be shown before installing.",
  plugin_pinned: "{id} is pinned at version {version}: release it before updating.",
  plugin_remove_confirm: "Removing a plugin needs your confirmation.",
  marketplace_add_confirm: "Adding a marketplace needs your confirmation.",
  marketplace_remove_confirm: "Removing a marketplace needs your confirmation.",
  plugin_content_changed: "The content changed since it was shown: look at the preview again.",
  marketplace_catalog_unreadable: "The catalog of the marketplace {marketplace} could not be read.",
  plugin_command_mismatch: "Only the command that was shown can be accepted: ask to see it again.",
  plugins_stopped: "The plugin manager was stopped.",
  plugin_cli_failed: "claude plugin {command} failed: {why}",
  plugin_cli_not_json: "claude plugin {command} did not answer JSON.",
  claude_not_found: "claude was not found on this host's PATH.",
  plugin_dir_missing: "The folder {dir} does not exist.",
  plugin_too_many_files: "The plugin has too many files (more than {max}).",
  team_quota_until:
    "The plan quota is over its limit until {until}: create the team later, or it would start paused.",
  team_quota_over:
    "The plan quota is over its limit: create the team later, or it would start paused.",
  team_session_foreign: "This session is not part of the team {team}.",
  team_report_not_coordinator: "Only the coordinator of the team {team} reports its outcome.",
  team_manage_not_coordinator:
    "Only the coordinator of the team {team} adds or removes its members.",
  team_full: "The team {name} already has {workers} workers: remove one before adding another.",
  team_close_confirm: "Closing the team {name} needs your confirmation.",
  team_coordinator_stays: "The coordinator does not leave the team: close the team instead.",
  team_closed: "The team {name} is closed.",
  team_delete_open: "The team {name} is still open: close it first.",
  team_delete_live:
    "The team {name} still has {members} member(s) at work: wait until they rest, then delete it.",
  agentcfg_file_missing: "{path} does not exist in this project.",
  agentcfg_path_invalid: "{path} is not a valid path for this kind of file ({kind}).",
  agentcfg_confirm: "Writing the file needs your confirmation.",
  agentcfg_user_readonly: "The user's configuration (~/.claude) is read-only here.",
  agentcfg_outside_project: "{path} would end up outside the project: nothing was written.",
  agentcfg_exists: "{path} already exists: open it to change it.",
  agentcfg_changed: "{path} changed since you opened it: open it again before saving.",
  agentcfg_frontmatter_missing: "The file needs a YAML frontmatter between --- lines.",
  agentcfg_field_required: "The frontmatter needs the field {field}.",
  agentcfg_tools_type: "In the frontmatter, tools is a text or a list of texts.",
  agentcfg_model_type: "In the frontmatter, model is a text.",
  mcp_write_confirm: "Saving to .mcp.json needs your confirmation.",
  mcp_remove_confirm: "Removing from .mcp.json needs your confirmation.",
  mcp_toggle_confirm: "Turning a server on or off needs your confirmation.",
  mcp_masked_values: "The env and header values show masked: type the value again to save.",
  mcp_server_missing: "The MCP server {name} does not exist.",
  mcp_server_external: "The server {name} comes from ~/.claude.json, which Flightdeck only reads.",
  mcp_timeout: "The server {name} did not answer in {seconds} s.",
  plugin_too_big: "The plugin is over 50 MB: Flightdeck does not read it.",
  harness_stale:
    "The project changed since the preview, or the preview was not of these parts: preview again.",
  harness_reformat:
    "Writing the settings back would change their layout, and may rewrite some values: confirm that too, or edit the file by hand.",
  harness_commit_stale:
    "The files are not as the setup wrote them: apply the setup again, then commit.",
  harness_commit_no_head: "The project has no commit yet to start a branch from.",
  harness_commit_identity:
    "Git has no name and email for this repository: set user.name and user.email, then commit.",
  harness_commit_secret: "{file} holds a secret, so it was not committed.",
  harness_commit_branch_taken: "The branch {branch} is already there: try again in a minute.",
  harness_commit_git: "Git could not make the setup's commit or branch in this repository.",
  harness_commit_ignored:
    "{file} is ignored by git in this project, so it was not committed: commit it yourself if you mean to.",
  harness_commit_withheld:
    "{file} could run a command or grant a permission when it loads, so it was not committed: commit it yourself if you mean to.",
  harness_draft_exists: "The project already has a CLAUDE.md: a draft only creates one.",
  harness_draft_failed: "The model did not answer with a CLAUDE.md: try again.",
  harness_draft_secret: "The draft held a secret, so it was dropped: try again.",
  harness_template_id: "A template's id is lower case letters, digits and dashes, up to 40.",
  harness_template_secret: "{file} holds a secret, so nothing was shared.",
  harness_template_empty: "The project has no CLAUDE.md, agent or skill to share.",
  harness_template_taken: "A template named {id} is already on this host: pick another name.",
  harness_template_title_secret: "The template's title holds a secret, so nothing was shared.",
  harness_template_missing: "There is no template {id} on this host any more: pick another.",
  request_invalid: "The request has a wrong {field} ({command}): check what was filled in.",
  persona_unknown: "The persona {persona} does not exist on this host.",
  team_not_found: "The team {id} does not exist on this host.",
  team_paused: "The team {name} is paused: resume it before adding a member.",
  team_member_unknown: "The team has no member {member}.",
  persona_id_invalid: "A persona id is not valid.",
  persona_frontmatter_missing: "A persona starts with a frontmatter between --- lines.",
  persona_frontmatter_invalid: "The frontmatter is not valid: {error}",
  persona_frontmatter_map: "The frontmatter must be a map.",
  persona_id_filename: "The id ({id}) must be the file name ({file}).",
  scope_project_path: "The project scope needs projectPath.",
  persona_not_found: "That persona was not found.",
  persona_publish_confirm: "Publishing as a project agent needs your confirmation.",
  persona_publisher_off: "The project's agent editor is not available.",
  persona_pack_only: "Only the pack's personas go back to the original.",
  persona_changed: "The persona changed since it was shown: check again.",
  persona_ref_needed: "Give the persona by id or by definition, one of the two.",
  persona_project_path: "A project persona needs projectPath.",
  persona_file_big: "The persona file is too big.",
  persona_untrusted_project:
    "The persona {id} comes from the project and changes the agent's behavior: trust it before using it.",
  persona_not_applied: "No persona was applied to this session.",
  session_target_needed: "Give sessionId or claudeSessionId, one of the two.",
  terminal_sessions_off: "Terminal sessions are not available on this host.",
  snippet_scope_fixed: "To change a snippet's scope, create another one.",
  snippet_place_fixed: "To move a snippet between the file and the host, create another one.",
  snippet_file_missing: "The project has no .flightdeck/snippets.yaml.",
  snippet_file_changed: "The file changed since it was shown: check again.",
  snippet_file_errors: "The .flightdeck/snippets.yaml has errors: fix them before saving.",
  snippet_project_path: "A project snippet needs projectPath.",
  snippet_is_command: "A command is pasted or run, not sent.",
  snippet_is_prompt: "A prompt is sent, not pasted or run.",
  snippet_untrusted_run:
    "This command comes from the project's .flightdeck/snippets.yaml: trust the file to run it, or paste without Enter.",
  snippet_terminal_needed: "Pasting needs the terminal to paste into.",
  snippet_cwd_needed: "Running needs the folder to run in.",
  terminals_off: "Terminals are not available on this host.",
  session_not_found: "Session {id} does not exist on this host.",
  teleport_busy: "This session is working or waits for an answer. Move it once it is idle.",
  teleport_team: "A session of a team cannot move yet: move one session at a time, outside a team.",
  teleport_runtime: "Only a Claude Code session can move to another host.",
  teleport_no_transcript: "This host has no transcript of the session to move.",
  teleport_unsafe_transcript:
    "The session's transcript is not a regular file inside Claude Code's history, so it is not read.",
  teleport_too_large: "The transcript is larger than {max} bytes, the most a move takes.",
  teleport_not_found:
    "This move is no longer on the host: it was cancelled or its time ran out. Start it again.",
  teleport_too_many:
    "This host is already moving two sessions. Wait for one to finish, or cancel it.",
  teleport_no_git:
    "The session's folder is not a git repository with a commit: its code cannot move.",
  teleport_no_remote:
    "The session's repository has no origin branch to start from: the other host could not fetch the code.",
  teleport_git:
    "Git could not pack the session's code. Try again; if it fails again, check the repository.",
  teleport_stopped: "The host is stopping, so the session did not move. Try again once it is back.",
  teleport_incomplete:
    "Part of the session has not arrived on this host yet, so it cannot start here. Try the move again.",
  teleport_corrupt:
    "What arrived on this host does not match what the other host sent, so it was thrown away. Try the move again.",
  teleport_no_project:
    "This repository is not the session's project: it does not have the commit the session starts from. Pick the repository of the same project.",
  teleport_exists:
    "This host already has that Claude session, with turns the moved one does not have or still in use here, so it was not moved over it. Open the one here instead, or close it here and move again.",
  runtime_unavailable: "OpenCode is not available on this host.",
  opencode_unsafe_global:
    "OpenCode {version} cannot run here: its global or system config loads code or servers Flightdeck does not allow ({found}).",
  opencode_config_outranks:
    "OpenCode {version}: {what} would outrank Flightdeck's questions, so the session was not started.",
  opencode_saved_rules:
    'OpenCode {version} has saved "always" rules for this folder, which would skip Flightdeck\'s questions: {rules}. Remove them with: {commands}',
  opencode_preflight_failed:
    "OpenCode {version} could not check this folder. Try again, or run flightdeckd doctor.",
  opencode_changed:
    "OpenCode changed since the daemon checked it. Restart the daemon, or run flightdeckd doctor, to check it again.",
  opencode_permissions_overridden:
    "Something outside Flightdeck changed OpenCode's rules during the session ({detail}), so the session was stopped.",
  opencode_auth_required:
    "OpenCode has no login for this provider: run opencode auth login on the host.",
  opencode_disabled: "OpenCode is turned off in this host's config.",
  opencode_missing: "OpenCode is not installed on this host.",
  opencode_version_failed: "OpenCode did not tell its version.",
  opencode_v1: "This host has OpenCode 1; Flightdeck needs OpenCode 2.",
  opencode_project_config_not_disabled:
    "OpenCode {version} did not turn the project config off, so Flightdeck cannot use it safely.",
  opencode_canary_failed: "OpenCode could not be checked on this host.",
  opencode_scope_mismatch:
    "OpenCode reads its global config from another folder than the one Flightdeck checked.",
  personas_off: "Personas are not available on this host.",
  external_no_channel:
    "This session has no channel: only sessions opened with flightdeckd claude receive messages.",
  bypass_not_allowed:
    "This host does not allow sessions without permission prompts. Turn it on in the host's settings first.",
};
