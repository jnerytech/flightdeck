/**
 * How the text of a prompt or a command is shown (#5259, #5271): line breaks and spaces kept, ordinary
 * words whole, only a word longer than its box broken. The library row, the use dialog and the
 * history import share it.
 */
export const PROMPT_TEXT = "whitespace-pre-wrap wrap-anywhere font-mono";
