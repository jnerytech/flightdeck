/** What the daemon says when it refuses an action, a workflow, a run environment or the vault. */
export const actionsRefusal = {
  approval_proof_required:
    "This host needs your enrolled device to confirm this, and the proof was missing or did not check out.",
  approval_challenge_expired: "The confirmation took too long: do it again.",
  findings_missing: "The reply of step {step} has no list of findings, so no card was created.",
  findings_invalid:
    "The reply of step {step} is not a valid list of findings ({where}), so no card was created.",
  action_param_unknown: "Unknown parameter: {param}.",
  action_param_missing: "The action needs the parameter {param}.",
  action_param_pattern: "The value of {param} does not match the pattern {pattern}.",
  action_secret_missing:
    "The secret {secret} did not come with the request. Unlock the vault and try again.",
  action_ssh_unavailable:
    "The action {action} runs over ssh, and this host has no ssh destinations.",
  action_spawn_failed: "Could not start {command}. Check that it is installed and on the PATH.",
  action_request_gone: "That request is gone: it expired, was refused or already finished.",
  action_no_approval_needed: "That request needs no approval.",
  action_tray_refused:
    "The tray does not approve prod or high-risk requests. Approve it in the app.",
  action_hold_needed: "Hold the Approve button for 2 seconds.",
  action_session_refused_risky:
    "A prod or high-risk request is approved one use at a time, never for the session.",
  action_session_refused_rule:
    "The rule does not allow approving for the session: this request asks on every use.",
  action_needs_approval: "The request needs your approval before the secret is delivered.",
  usage_rules_unavailable: "Usage rules are not available on this host.",
  action_not_found: "The action {action} does not exist.",
  action_changed_review: "The action {action} changed. Review it again before trusting it.",
  action_ssh_host_unsupported:
    "The host {host} is an ssh destination, and this daemon runs no commands on destinations.",
  action_secret_name_invalid: "The secret name {secret} is not valid.",
  action_not_trusted: "The action {action} is not trusted. Review it and trust it first.",
  action_changed_since_trust:
    "The action {action} changed since it was trusted ({changes}). Review it and trust it again.",
  action_requester_refused:
    "Only Claude, an automation or a workflow can ask the app for secrets this way.",
  action_use_denied: "Use denied: {detail}",
  action_app_offline: "The app is not connected. It has to be open to release the secret.",
  action_secret_refused: "The app refused the secret {secret}.",
  action_secret_expired: "The request for the secret {secret} expired unanswered and was denied.",
  action_ssh_env_name: "{name} is not a valid variable name for an ssh action.",
  workflow_changed_review:
    "The workflow {name} changed. Review its commands again before trusting it.",
  workflow_invalid: "The workflow {name} has errors. Fix them before using it.",
  workflow_not_trusted:
    "The workflow {name} is not trusted. Trust it on the Workflows screen first.",
  run_resume_not_failed: "Only a run that failed can go on from where it stopped.",
  run_resume_card:
    "The run's card is gone, has no worktree or has another run going, so this run cannot go on.",
  run_resume_no_head:
    "This run ended before Flightdeck kept where the code was, so it can only run again from the start.",
  run_resume_workflow_changed:
    "The workflow {name} changed since this run, so it can only run again from the start.",
  run_card_gone: "The run's card is gone, so the run stopped when Flightdeck started again.",
  run_resume_branch_moved:
    "The card's branch changed since this run stopped, so it can only run again from the start.",
  workflow_input_required: "The workflow needs the input {input}.",
  workflow_input_unknown: "The workflow has no input {input}.",
  workflow_gate_closed: "The gate {step} (attempt {attempt}) is not open.",
  workflow_run_not_found: "The run {id} does not exist.",
  workflow_not_on_branch: "The workflow {name} is not on the branch {branch}.",
  action_invalid: "The action has problems. Fix them and save again.",
  action_ssh_env_value:
    "The variable {name} has a line break or NUL, which an ssh action does not send.",
  run_config_missing: "The base branch has no run.yaml: add one to run this project.",
  run_config_changed: "The run.yaml changed: review the commands again before trusting it.",
  run_config_invalid: "The run.yaml has validation errors: {errors}",
  run_config_untrusted: "The run.yaml is not trusted yet: trust it on the card.",
  run_exclusive:
    "Another card is running in this project, which runs one card at a time: stop it first.",
  run_ports_exhausted: "No free block of {size} ports is left: stop a running card.",
  run_setup_start_failed: "Could not start the setup: {cause}",
  run_process_start_failed: "Could not start {name}: {cause}",
  run_setup_failed: "The setup failed (code {code})",
  vault_rules_invalid: "Some rules are not valid: fix what is marked.",
  transport_refused:
    "This only works over a near connection: this computer (loopback) or Tailscale, which WireGuard encrypts. For a WSL host, add it as ws://localhost:<port> (WSL forwards the port) or by its Tailscale address.",
  workflow_template_confirm: "Adding the template needs your confirmation first.",
  workflow_template_unknown: "This host has no template {id}: open the templates again.",
  workflow_template_exists:
    "{path} is already on {base}: the project has this workflow. Find it on the Workflows page.",
  workflow_template_no_head:
    "origin has no copy of the base branch yet: push it, then add the template.",
  workflow_template_identity:
    "Git has no name and email for this repository: set user.name and user.email, then add the template.",
  workflow_template_branch_taken: "The branch {branch} is already there: try again in a minute.",
  workflow_template_git: "Git could not make the template's commit or branch in this repository.",
  secret_expired: "The time to use that secret has passed: ask for it again.",
  vault_full:
    "The daemon's vault holds too many delivered secrets: wait for some to be used or to expire.",
  vault_action_unknown: "The vault action {action} does not exist.",
  vault_action_failed: "The vault action {action} failed.",
  secret_wait_cancelled: "The wait for the secret was cancelled.",
  secret_wait_timeout:
    "The secret was not delivered in time: is the app open, with the vault unlocked?",
  vault_closed: "The vault was closed.",
  secret_not_here:
    "The secret is not with this daemon: the vault belongs to the app, which must be open to deliver it.",
  secret_purpose_mismatch: "The secret was delivered for {held}, not for {purpose}.",
  bg_cli_failed: "Claude Code refused: {message}",
  bg_not_found: "The background session {id} is not listed by claude agents.",
  bg_no_message_path:
    "A message cannot be sent to a background session that is running: attach to it in a terminal, or wait until it is done.",
  feature_off: "This host does not offer {feature}: update the daemon, or check its settings.",
};
