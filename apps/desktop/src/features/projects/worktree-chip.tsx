import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { focusPageTitle } from "@/shared/hooks/index.ts";
import type { T } from "../../i18n/index.ts";
import type { WorktreeFilter } from "./domain/project-tree-model.ts";

/** The branch the sidebar tree narrowed this screen to, with the button that clears it. */
export function WorktreeChip(props: Readonly<{ filter: WorktreeFilter; t: T; onClear(): void }>) {
  return (
    <div className="filter-chip self-start rounded-full border bg-muted/40 text-xs">
      <span>{props.t("projectTree.filter", { branch: props.filter.branch })}</span>
      <Button
        variant="ghost"
        size="icon"
        className="size-6"
        aria-label={props.t("projectTree.clear")}
        onClick={() => {
          // The chip goes with its button: the focus moves to the page title, not to the body (#4935).
          focusPageTitle();
          props.onClear();
        }}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}
