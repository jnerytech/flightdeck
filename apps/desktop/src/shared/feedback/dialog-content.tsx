import { XIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { DialogClose, DialogContent } from "@/components/ui/dialog";
import { useT } from "../../i18n/context.tsx";
import { useFocusReturn } from "./focus-return.ts";

/**
 * A dialog's content with a × named from the dictionary: the vendored one hardcodes an English
 * label. The target is 24 px, and Esc still closes through the dialog itself.
 */
export function AppDialogContent({
  children,
  returnFocus,
  ...props
}: ComponentProps<typeof DialogContent> & {
  /**
   * The dialog was opened from a menu item that is gone with its menu: Radix has nowhere to return the focus and it
   * falls to the page, so this hands it to the menu's button (#4272). A choice that moved the focus on keeps it.
   */
  returnFocus?: () => void;
}) {
  const t = useT();
  const focus = useFocusReturn();
  return (
    <DialogContent
      {...props}
      showCloseButton={false}
      onOpenAutoFocus={(event) => {
        focus.remember();
        props.onOpenAutoFocus?.(event);
      }}
      onCloseAutoFocus={(event) => {
        if (!returnFocus) {
          // A caller's handler that takes over (preventDefault) owns the focus; one that does not still gets it back.
          props.onCloseAutoFocus?.(event);
          if (!event.defaultPrevented) focus.restore(event);
          return;
        }
        event.preventDefault();
        if (document.activeElement === document.body) returnFocus();
      }}
    >
      {children}
      <DialogClose
        aria-label={t("common.close")}
        className="absolute top-4 right-4 inline-flex size-6 items-center justify-center rounded-xs opacity-70 transition-opacity hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden [&_svg]:size-4"
      >
        <XIcon aria-hidden="true" />
      </DialogClose>
    </DialogContent>
  );
}
