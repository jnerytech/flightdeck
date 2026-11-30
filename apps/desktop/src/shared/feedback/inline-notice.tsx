import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// Whole class names, so Tailwind finds them.
const TONE = {
  warn: "border-status-needs-you/40 text-status-needs-you",
  info: "text-muted-foreground",
  error: "border-status-error/40 text-status-error",
} as const;

/**
 * A sentence that belongs to the screen (not a toast): a warning, a note or an error. An error is
 * an alert (announced at once); the others are a polite status. Do not nest it in another live
 * region, or a screen reader says it twice.
 */
export function InlineNotice(
  props: Readonly<{
    tone?: keyof typeof TONE;
    /** So a control can point at the note with aria-describedby. */
    id?: string;
    /** `false` when an `<output>` around it is the live region, so it is not said twice (#5391). */
    live?: boolean;
    children: ReactNode;
  }>,
) {
  let role: "alert" | "status" | undefined = props.tone === "error" ? "alert" : "status";
  if (props.live === false) role = undefined;
  return (
    <p // NOSONAR: the role follows the tone (status or alert), which <output> cannot do
      id={props.id}
      role={role}
      // A word longer than the line (a name, a URL, a path) breaks inside the box (#4618).
      className={cn(
        "wrap-anywhere rounded-md border px-3 py-2 text-sm",
        TONE[props.tone ?? "warn"],
      )}
    >
      {props.children}
    </p>
  );
}
