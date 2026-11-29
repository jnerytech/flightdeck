import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/context";
import { cn } from "@/lib/utils";
import { Spinner, WaitAnnouncement } from "@/shared/feedback/index.ts";
import { useInFlight, useReportBusy } from "@/shared/hooks/index.ts";
import { FieldRowContext } from "./field-row-context.ts";

/** What a form is laid out for: a page, a dialog's body, a bordered panel, or a part of a panel. */
export type FormVariant = "page" | "dialog" | "panel" | "inline";

/** The ids and ARIA a control of a `Field` takes. */
export interface FieldControl {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  "aria-required"?: true;
}

// The one scale every form uses: 16 px between fields, 4 px between a label and its control, and
// 8 px between buttons. Forms do not set their own gaps.
const WIDTH: Record<FormVariant, string> = {
  page: "w-full max-w-xl",
  dialog: "w-full",
  panel: "w-full max-w-2xl rounded-lg border bg-card p-4",
  inline: "w-full",
};

const VariantContext = createContext<FormVariant>("page");

/**
 * The shared form: a real `<form>`, so Enter in a text field submits it (Enter in a textarea adds
 * a line). Fields stack with labels above, and the buttons close it, primary last.
 */
export function Form(
  props: Readonly<{
    onSubmit(): void;
    variant?: FormVariant;
    className?: string;
    /** Names the form for assistive technology when the screen has more than one. */
    "aria-label"?: string;
    children: ReactNode;
  }>,
) {
  const variant = props.variant ?? "page";
  return (
    <VariantContext.Provider value={variant}>
      <form
        data-variant={variant}
        aria-label={props["aria-label"]}
        className={cn("flex flex-col gap-4", WIDTH[variant], props.className)}
        onSubmit={(event) => {
          event.preventDefault();
          props.onSubmit();
        }}
      >
        {props.children}
      </form>
    </VariantContext.Provider>
  );
}

/** A label above its control, with optional help text and an error linked to the control. */
export function Field(
  props: Readonly<{
    label: ReactNode;
    help?: ReactNode;
    error?: ReactNode;
    /** The form cannot be saved without it: the control says so to a screen reader and the label shows a mark. */
    required?: boolean;
    /** For the field's box in a row: `min-w-0 flex-1` lets a text field take the row's room. */
    className?: string;
    children: (control: FieldControl) => ReactNode;
  }>,
) {
  const id = useId();
  const helpId = props.help ? `${id}-help` : undefined;
  const errorId = props.error ? `${id}-error` : undefined;
  const described = [helpId, errorId].filter(Boolean).join(" ");
  return (
    // min-w-0: in a row, the box shrinks below its control, which then keeps to it (#1244).
    <div className={cn("flex min-w-0 flex-col gap-1 text-sm", props.className)}>
      {props.required ? (
        // The mark sits beside the label, not in it: the label's text stays the control's name.
        <span className="flex items-baseline gap-1">
          <label htmlFor={id}>{props.label}</label>
          <span aria-hidden="true" className="text-muted-foreground">
            *
          </span>
        </span>
      ) : (
        <label htmlFor={id}>{props.label}</label>
      )}
      {props.children({
        id,
        ...(props.required ? { "aria-required": true as const } : {}),
        ...(described ? { "aria-describedby": described } : {}),
        ...(props.error ? { "aria-invalid": true as const } : {}),
      })}
      {props.help && (
        <p id={helpId} className="text-muted-foreground text-xs">
          {props.help}
        </p>
      )}
      {props.error && (
        <p id={errorId} role="alert" className="wrap-anywhere text-destructive text-xs">
          {props.error}
        </p>
      )}
    </div>
  );
}

/**
 * The native `<select>` every form uses, sized like an `Input`: it takes a `Field`'s control props.
 * `inline` sizes it to its options instead of the row, for a toolbar; `compact` is the toolbar's
 * smaller height and text.
 */
export function NativeSelect({
  className,
  inline,
  compact,
  ...props
}: ComponentProps<"select"> & { inline?: boolean; compact?: boolean }) {
  return (
    <select
      data-slot="native-select"
      className={cn(
        "rounded-md border border-input bg-background px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        compact ? "h-8 text-xs" : "h-9 text-sm",
        // Inline sizes to its options, up to its box: a long option is cut, never the row widened.
        inline ? "w-auto max-w-full" : "w-full",
        className,
      )}
      {...props}
    />
  );
}

/**
 * The buttons that close a form: the secondary one first and the primary last, at the end of a
 * dialog and at the left edge of the fields elsewhere. A disabled primary says why under them.
 */
export function FormActions(
  props: Readonly<{
    /** The primary button's label: the verb of what the form does. */
    submit: string;
    disabled?: boolean;
    /** The form is working (a command is running): the primary shows a spinner and does nothing. */
    busy?: boolean;
    /** Cancel stops the work that is running (an abort): it stays on while `busy`, and the dialog around may close (#4939). */
    cancelsWork?: boolean;
    /** Why the primary button is disabled: shown under the buttons, never silent. */
    disabledReason?: ReactNode;
    /** The secondary button's label; the button only exists with `onCancel`. */
    cancel?: string;
    onCancel?(): void;
    /** The buttons stay at the bottom of the page's scroller while the fields scroll under them. */
    sticky?: boolean;
    /** More secondary buttons (a wizard's "Voltar"), after the cancel and before the primary. */
    extra?: ReactNode;
  }>,
) {
  const variant = useContext(VariantContext);
  const id = useId();
  const stage = useInFlight(Boolean(props.busy));
  // A dialog around the form stays open while it works: Esc and × would close it with the save still out (#4939).
  const holdsClose = Boolean(props.busy) && !props.cancelsWork;
  useReportBusy(holdsClose);
  const t = useT();
  const cancelReason = useId();
  const primary = useRef<HTMLButtonElement>(null);
  const pressed = useRef(false);
  const holdsFocus = useRef(false);
  // A button that turns disabled loses the focus and the browser leaves it on the page (#4570): when
  // the work that its press started ends and the focus is nowhere, the button takes it back.
  useEffect(() => {
    if (props.busy) {
      holdsFocus.current = pressed.current;
      pressed.current = false;
      return;
    }
    if (!holdsFocus.current) return;
    holdsFocus.current = false;
    if (document.activeElement === null || document.activeElement === document.body) {
      primary.current?.focus();
    }
  }, [props.busy]);
  const reason = props.disabled && props.disabledReason ? props.disabledReason : null;
  return (
    <div
      {...(props.sticky ? { "data-sticky-actions": "" } : {})}
      className={cn("flex flex-col gap-2", props.sticky && "form-actions-sticky")}
    >
      <div
        data-actions
        data-slot="form-actions"
        className={cn(
          "flex flex-wrap items-center gap-2",
          variant === "dialog" ? "justify-end" : "justify-start",
        )}
      >
        {props.onCancel && (
          // Off while the save is out: a Cancel then would close the form and the save would still land (#4939).
          <Button
            type="button"
            variant="ghost"
            disabled={holdsClose}
            {...(holdsClose ? { "aria-describedby": cancelReason } : {})}
            onClick={props.onCancel}
          >
            {props.cancel}
          </Button>
        )}
        {props.extra}
        <Button
          ref={primary}
          type="submit"
          onClick={() => {
            pressed.current = true;
          }}
          disabled={props.disabled || props.busy}
          aria-busy={props.busy || undefined}
          data-feedback={props.busy ? stage : undefined}
          {...(reason ? { "aria-describedby": id } : {})}
        >
          {(stage === "spinner" || stage === "slow") && <Spinner />}
          {props.submit}
          {stage === "slow" && (
            <span data-stage className="font-normal text-xs opacity-80">
              {t("inFlight.stillWorking")}
            </span>
          )}
        </Button>
        <WaitAnnouncement stage={stage} />
        {holdsClose && props.onCancel && (
          <span id={cancelReason} className="sr-only">
            {t("inFlight.cancelWaits")}
          </span>
        )}
      </div>
      {reason && (
        <p
          id={id}
          className={cn(
            "text-muted-foreground text-xs",
            variant === "dialog" ? "text-right" : "text-left",
          )}
        >
          {reason}
        </p>
      )}
    </div>
  );
}

/** A checkbox with its label beside it, for a switch in a toolbar. */
export function CheckField(
  props: Readonly<{
    checked: boolean;
    onChange(checked: boolean): void;
    /** Shown but not changeable: what cannot be picked, with the reason beside it. */
    disabled?: boolean;
    /** The note that says why, read with the checkbox. */
    describedBy?: string;
    children: ReactNode;
  }>,
) {
  return (
    <label className="flex items-center gap-1.5">
      <input
        type="checkbox"
        checked={props.checked}
        disabled={props.disabled}
        aria-describedby={props.describedBy}
        onChange={(e) => props.onChange(e.target.checked)}
      />
      {props.children}
    </label>
  );
}

/** A switch with its label beside it (a setting that is on or off). */
export function SwitchField(
  props: Readonly<{
    checked: boolean;
    onChange(checked: boolean): void;
    /** Off and not togglable; `describedBy` names the element that says why. */
    disabled?: boolean;
    describedBy?: string;
    children: ReactNode;
  }>,
) {
  const id = useId();
  return (
    <span className="flex items-center gap-2 text-sm">
      <Switch
        id={id}
        // 24 px tall by itself: axe's target-size rule asks that of a target with a neighbor close by.
        className="data-[size=default]:h-6"
        checked={props.checked}
        disabled={props.disabled}
        aria-describedby={props.describedBy}
        onCheckedChange={props.onChange}
      />
      <label htmlFor={id}>{props.children}</label>
    </span>
  );
}

/**
 * A form row: fields and the buttons that act on them on one line, and under it the help line.
 * An ActionButton inside says why it is disabled there (aligned with the first field), not under
 * itself.
 */
export function FieldRow(
  props: Readonly<{
    children: ReactNode;
    className?: string;
    /** `end` lines the controls up by their bottom edges (fields with labels above them). */
    align?: "end";
    /** The row's `data-slot`, for a screen that names its part. */
    slot?: string;
  }>,
) {
  // One line per disabled button, in the order they said why (#732): two buttons off at
  // once each keep their own reason, and enabling one drops only its line.
  const [reasons, setReasons] = useState<ReadonlyArray<RowReason>>([]);
  const setReason = useCallback((id: string, text: string | null) => {
    setReasons((list) => withReason(list, id, text));
  }, []);
  const slot = useMemo(() => ({ setReason }), [setReason]);
  return (
    <FieldRowContext.Provider value={slot}>
      <div className="field-row-wrap">
        <div
          data-slot={props.slot}
          className={cn("field-row", props.align === "end" && "field-row-end", props.className)}
        >
          {props.children}
        </div>
        {reasons.map((reason) => (
          <p key={reason.id} id={reason.id} className="field-help">
            {reason.text}
          </p>
        ))}
      </div>
    </FieldRowContext.Provider>
  );
}

interface RowReason {
  id: string;
  text: string;
}

/**
 * The row's reasons with the one of `id` taken out and, when it has a text, put back at the end. A
 * button's changed reason comes as its old one taken out (the effect's cleanup), then the new one.
 */
function withReason(
  list: ReadonlyArray<RowReason>,
  id: string,
  text: string | null,
): ReadonlyArray<RowReason> {
  const rest = list.filter((reason) => reason.id !== id);
  return text === null ? rest : [...rest, { id, text }];
}
