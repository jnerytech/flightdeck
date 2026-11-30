/** What the daemon says when it refuses a host's SSH targets, keys and connections. */
export const sshRefusal = {
  ssh_hostkey_exists:
    "A server key is already saved for this destination: forget it before replacing it.",
  ssh_hostkey_mismatch: "Confirm the fingerprint that was just shown: check it again.",
  ssh_target_unknown: "There is no ssh destination named {name}.",
  ssh_target_ambiguous: "More than one ssh destination is named {name}: rename one.",
  ssh_password_in_action:
    "{name} uses a password: an ssh action runs with nobody to type it. Use an agent or a key.",
  ssh_exec_off: "This host does not run ssh actions.",
  ssh_key_missing: "The vault key did not come with the request: unlock the vault and try again.",
  ssh_key_not_for_auth: "A vault key only applies to a destination that uses one.",
  ssh_askpass_off: "A password needs askpass, which is not available on this host.",
  ssh_jump_auth: "The jump {name} uses {auth}: a jump can only use the agent or a key file.",
  ssh_key_unreachable:
    "Could not read the server key of {name} from here: the first connection has to reach it directly.",
  ssh_hostkey_unconfirmed:
    "{name}: check the fingerprint {fingerprint}, then confirm it to connect.",
  ssh_hostkey_changed:
    "{name}: the server key changed (saved {pinned}, now {fingerprint}). Check with whoever runs it; if the change is expected, forget the saved key and confirm the new one.",
  ssh_askpass_ticket_invalid: "The password request is no longer valid. Connect again.",
  ssh_askpass_no_app:
    "No Flightdeck window is open to ask for the password. Open the app and connect again.",
  ssh_askpass_timeout: "Nobody answered the password request in time. Connect again.",
  ssh_askpass_request_unknown: "That password request is gone: it was answered or timed out.",
  ssh_askpass_cancelled: "The password request was cancelled.",
  ssh_askpass_cmd_path:
    "The daemon's path has a % or a quote, which a Windows .cmd cannot hold. Move the daemon to a folder without them.",
  ssh_key_perms:
    "The key file's permissions could not be restricted to your user, so the key was not used.",
  ssh_agent_down:
    "The ssh-agent for this connection did not start. Check that ssh-agent is installed.",
  ssh_add_refused: "ssh-add refused the key. Check that the key is valid and has no passphrase.",
  ssh_import_cycle: "The ProxyJump entries loop back on each other.",
  ssh_import_not_in_config: "That name is not in your ~/.ssh/config.",
  ssh_import_exists: "Already saved.",
  ssh_import_multi_jump:
    "ProxyJump {jump} lists several jumps, which are not supported. Import each hop on its own.",
  ssh_import_jump_unknown: "ProxyJump {jump} is not a saved destination. Import it first.",
  ssh_import_jump_failed: "The jump {jump} could not be created, so this one was skipped.",
  ssh_test_auth: "The server refused the authentication. Check the user and the key.",
  ssh_test_refused: "The server refused the connection. Check the host and the port.",
  ssh_test_host_unknown: "The host name was not found. Check the spelling and your network.",
  ssh_test_timeout: "The connection timed out. Check the host, the port and your network.",
  ssh_test_hostkey:
    "The server key differs from the saved one. Check with whoever runs the server, then forget the saved key and confirm the new one.",
  ssh_test_exit: "ssh ended with code {code} and said nothing.",
  ssh_test_no_password: "The test does not cover passwords. Connect to test.",
  ssh_target_not_found: "That ssh destination was not found.",
  ssh_name_invalid: "The name takes 1 to 100 characters.",
  ssh_host_invalid: "The host is not a valid name or address.",
  ssh_user_invalid: "The user is not valid.",
  ssh_port_invalid: "The port must be a number from 1 to 65535.",
  ssh_forward_agent_confirm:
    "ForwardAgent hands your agent to the remote host: confirm it to go on.",
  ssh_remove_confirm: "Removing a destination needs confirmation.",
  ssh_jump_in_use: "“{name}” goes through this destination (as its jump): change that first.",
  ssh_key_path_needed: "Give the path of the key file.",
  ssh_vault_key_needed: "Choose the key from the vault.",
  ssh_secret_ref_invalid: "The secret reference is not valid.",
  ssh_jump_unknown: "The jump must be a registered destination.",
  ssh_jump_cycle: "The jump cannot make a cycle.",
  ssh_alive_range: "ServerAliveInterval takes 1 to 3600 seconds.",
  ssh_forward_too_many: "Too many LocalForward entries.",
  ssh_forward_invalid: "LocalForward is not valid: {forward}",
  ssh_too_many_tags: "At most {max} tags.",
  ssh_tag_invalid: "A tag is invalid: up to 40 characters, no commas.",
};
