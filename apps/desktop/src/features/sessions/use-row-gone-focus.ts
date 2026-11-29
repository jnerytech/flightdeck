import { useEffect, useRef } from "react";
import { focusLost } from "@/shared/hooks/index.ts";
import { focusRowActions } from "./rename-form";

const rowButton = (claudeSessionId: string) =>
  document.querySelector(`[data-row-actions="${CSS.escape(claudeSessionId)}"]`);

/**
 * A row that an action takes off the list (Archive) takes the focus with it, and it falls to the page
 * body (#5036). `expectGone` notes the row and the one beside it; once the row's actions button is out
 * of the page and the focus is lost, the focus goes to the neighbour's button, else the page title.
 * Until then nothing moves: the host may still be answering, or may refuse and keep the row.
 */
export function useRowGoneFocus() {
  const pending = useRef<{ row: string; next: string | null } | null>(null);
  // After every render: a press that has not taken its row off the list yet has nothing to do.
  useEffect(() => {
    const note = pending.current;
    if (!note || rowButton(note.row)) return;
    pending.current = null;
    if (!focusLost()) return;
    if (note.next && rowButton(note.next)) focusRowActions(note.next);
    else document.querySelector<HTMLElement>("[data-slot=page-title]")?.focus();
  });
  return (row: string, next: string | null) => {
    pending.current = { row, next };
  };
}
