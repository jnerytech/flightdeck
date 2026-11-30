/** What the daemon says when it refuses a review, a checkpoint, a memory or a knowledge note. */
export const reviewRefusal = {
  terminal_missing: "The terminal {id} does not exist.",
  rewind_nothing: "There is no rewind to undo in this session.",
  rewind_confirm: "Rewinding files needs your confirmation.",
  rewind_turn_running: "The session is in a turn: stop it before rewinding.",
  snapshot_missing: "Turn {n} has no snapshot in this session.",
  rewind_no_safety_snapshot:
    "The safety snapshot could not be taken ({why}), so nothing was rewound.",
  rewind_through_link:
    "{path} is a link, or sits inside one: nothing was rewound. Remove the link and try again.",
  rewind_blob_unreadable: "{path} could not be read from the snapshot: nothing was rewound.",
  fork_unsupported: "This runtime cannot fork sessions.",
  review_path_outside: "The path {path} is outside the repository.",
  review_target_invalid: "{target} is not a session or a card to review.",
  review_file_missing: "The file {path} does not exist.",
  review_file_big: "The file {path} is over 1 MB: edit it outside Flightdeck.",
  review_file_binary: "The file {path} is not text.",
  review_text_big: "The text is over 1 MB: shorten it or edit the file outside Flightdeck.",
  review_file_changed:
    "The file {path} changed since it was opened: reload it and apply your edit again.",
  knowledge_frontmatter:
    "The front matter of {path} cannot be changed safely from here: edit the file by hand.",
  knowledge_title_invalid: "Give the document a title with letters or digits.",
  knowledge_folder_unsafe:
    "The folder for this document is a link or lies outside the project: nothing was written.",
  knowledge_exists: "A document named {path} already exists: nothing was overwritten.",
  review_revert_confirm: "Confirm the revert to go on.",
  review_undo_confirm: "Confirm the undo to go on.",
  review_undo_nothing:
    "There is nothing to undo in {path}: the revert can be undone for 30 seconds only.",
  review_path_link: "The path {path} points outside the repository.",
  review_file_secret:
    "The file {path} may hold a credential: Flightdeck does not show or change it.",
  review_comment_empty: "The comment is empty: write something.",
  review_side_missing: "The file {path} does not exist on that side of the diff.",
  review_lines_outside: "The lines {start}–{end} are outside {path}.",
  review_comment_sent: "That comment was already sent: it can no longer be edited.",
  review_no_drafts: "There is no draft comment to send.",
  review_comment_not_found: "The comment {id} does not exist.",
  memory_write_confirm: "Confirm the write to go on.",
  memory_exists: "The memory {name} already exists: open it to edit.",
  memory_changed: "The memory {name} changed since it was opened: reload it first.",
  memory_delete_confirm: "Confirm the delete to go on.",
  memory_not_found: "The memory {name} does not exist.",
  memory_name_invalid: "{name} is not a valid memory name: use a plain file name ending in .md.",
  memory_is_link: "{name} is a link: Flightdeck does not follow it.",
  memory_dir_outside:
    "The memory folder is outside the Claude folder: Flightdeck does not touch it.",
  changes_commit_target:
    "Only a session started by hand is committed here: a card has its own Open PR.",
  changes_commit_state:
    "The repository is busy ({state}): finish or undo it in a terminal, then commit again.",
  changes_commit_stale: "The files changed since you looked: check them again, then commit.",
  changes_commit_secret:
    "{file} looks like it holds a secret, so nothing was committed: take it out first.",
  changes_commit_message_secret:
    "The message looks like it holds a secret, so nothing was committed: take it out first.",
  changes_commit_too_large: "{file} is too large to check for secrets: commit it yourself.",
  changes_commit_branch_taken: "There is already a branch {branch}: pick another name.",
  changes_commit_hook:
    "The commit was refused: {output}. You are on {branch} with your files as they were; fix it and commit again, or go back with git checkout {base}.",
  changes_commit_timeout:
    "The commit ran out of time (a hook or a signing prompt that never ended). You are on {branch} with your files as they were; go back with git checkout {base}.",
  changes_commit_hook_withheld:
    "The commit was refused, and what the hook said is not shown: it looks like it holds a secret. You are on {branch} with your files as they were; go back with git checkout {base}.",
  changes_pr_target:
    "Only a session started by hand opens its PR here: a card has its own Open PR.",
  changes_pr_on_base: "The checkout is on the base branch: commit on a new branch first.",
  changes_pr_detached: "The checkout is on no branch: commit on a new branch first.",
  changes_pr_base:
    "This branch was not made by a commit from the app, so its base is not known: open its PR from a terminal.",
  changes_pr_remote:
    "Where the push goes changed since you looked: check it again, then open the PR.",
  changes_pr_ahead:
    "The base branch has commits that are not on origin yet, and they would go out with this PR: push them first, or open the PR from a terminal.",
  changes_pr_moved:
    "The branch moved since the app's commit (other commits, or another point), so only a terminal opens its PR.",
  changes_commit_rewritten:
    "{files} changed while being committed (a hook that formats, or the session still writing), so the commit was undone: look at the changes again, then commit.",
  changes_commit_git: "Git could not make the branch or the commit in this repository.",
  repo_not_git: "{path} is not a git repository.",
  search_busy: "Too many searches are running: try again in a moment.",
  search_superseded: "That search was replaced by a newer one.",
  card_no_worktree: "The card has no worktree yet.",
  card_review_running: "The card is busy, or its review is already running.",
  card_review_held:
    "No review now: the host is paused, at its quota guard, short of memory, or the project is at its budget.",
  card_review_no_diff: "The card has no changes to review.",
  card_review_limit: "This card has had {max} reviews in the last 24 hours, the most a day.",
  runtime_unsupported: "An OpenCode session does not offer {feature}.",
  transcript_not_indexed: "The transcript {id} is not indexed on this host.",
};
