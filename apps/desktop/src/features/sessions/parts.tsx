import { MoreHorizontal } from "lucide-react";
import { createContext, forwardRef, type ReactNode, type Ref, useContext, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/i18n/context";
import { cn } from "@/lib/utils";
import { ShortArea, Stack } from "@/shared/layout/index.ts";
import { useHeight, useWidth } from "@/shared/lib/index.ts";

/** Below this width of the header's own box it is one line and the actions fold into a menu. */
const NARROW_HEADER = 560;

/**
 * Below this height of the session's area it is short (a 720x480 window): the header is one line
 * and the summary starts folded, so the conversation keeps its room (#232).
 */
const SHORT_AREA = 600;

/**
 * Below this height of the session's area the two bands over the conversation, the not-trusted
 * notice and the summary, start tight: the notice is one line and the summary folded. A 640x800
 * window's area is about 642 px, and with both bands in full the conversation had about 210 px
 * (#3835). The header and the composer keep their roomy form up to `SHORT_AREA`.
 */
const BAND_AREA = 700;

/** The area is under `BAND_AREA` high: the bands over the conversation start tight. */
const LowArea = createContext(false);

/**
 * Whether the conversation needs the room: the area is short, or a request waits for the person
 * (issue #488). The header, the not-trusted notice and the summary then take one line each, so the
 * request card stays whole.
 */
const TightArea = createContext(false);

/** The area is short or a request waits: what the bands over the conversation read. */
function useTight(): boolean {
  const short = useContext(ShortArea);
  const tight = useContext(TightArea);
  return short || tight;
}

/** What the notice and the summary read: the area is low (under `BAND_AREA`), short, or a request waits. */
export function useTightBands(): boolean {
  const low = useContext(LowArea);
  const tight = useTight();
  return low || tight;
}

/** A session's title, its gray line and its controls, over the timeline. */
export function SessionHeader(
  props: Readonly<{
    title: ReactNode;
    subtitle?: ReactNode;
    controls?: ReactNode;
    /** A row of its own under the buttons (the persona controls). */
    extra?: ReactNode;
    /** The buttons that fold into a "More actions" menu when the header is narrow. */
    actions?: ReactNode;
    /** Dialogs of the actions: they stay mounted whether the menu is open or not. */
    dialogs?: ReactNode;
    /** The path and cost as one line of text: the tooltip of the title when the header is narrow. */
    hint?: string;
    /** The title as text: its tooltip when the line is cut, ahead of the hint in the folded header. */
    titleText?: string;
    /** The More actions button of the folded header: where the focus goes back to when a dialog of an action closes. */
    moreRef?: Ref<HTMLButtonElement>;
  }>,
) {
  const t = useT();
  const box = useRef<HTMLElement>(null);
  const width = useWidth(box);
  const tight = useTight();
  const narrow = (width > 0 && width < NARROW_HEADER) || tight;
  if (narrow) {
    return (
      <header
        ref={box}
        className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-2"
      >
        <h2
          data-slot="page-title"
          // A step that opens the session puts the focus here (#4899); never a Tab stop.
          tabIndex={-1}
          title={[props.titleText, props.hint].filter(Boolean).join("\n") || undefined}
          className="min-w-0 flex-1 truncate rounded-sm font-semibold text-base focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
        >
          {props.title}
        </h2>
        <div data-slot="session-controls" className="flex shrink-0 items-center gap-2">
          {props.controls}
          <Popover>
            <PopoverTrigger asChild>
              <Button
                ref={props.moreRef}
                type="button"
                variant="outline"
                size="icon"
                aria-label={t("session.moreActions")}
              >
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              aria-label={t("session.moreActions")}
              className="flex w-auto max-w-[calc(100vw-2rem)] flex-col gap-2"
            >
              {/* The tooltip of the title is out of reach of a keyboard or a touch screen (#4763). */}
              {props.subtitle && (
                <Stack gap={1} className="min-w-0 break-all text-muted-foreground text-xs">
                  {props.subtitle}
                </Stack>
              )}
              {props.actions}
              {props.extra}
            </PopoverContent>
          </Popover>
          {props.dialogs}
        </div>
      </header>
    );
  }
  return (
    <header
      ref={box}
      className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b px-4 py-3"
    >
      <div className="min-w-0">
        <h2
          data-slot="page-title"
          // A step that opens the session puts the focus here (#4899); never a Tab stop.
          tabIndex={-1}
          title={props.titleText}
          className="truncate rounded-sm font-semibold text-base focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
        >
          {props.title}
        </h2>
        {props.subtitle && (
          // A path has no spaces: it breaks inside the line, as in the folded header (#5132).
          <div className="flex flex-col wrap-anywhere text-muted-foreground text-xs">
            {props.subtitle}
          </div>
        )}
      </div>
      {(props.controls || props.actions || props.dialogs) && (
        <div data-slot="session-controls" className="flex flex-wrap items-end gap-2">
          {props.controls}
          {props.actions}
          {props.dialogs}
        </div>
      )}
      {props.extra && (
        <div data-slot="session-extra" className="basis-full">
          {props.extra}
        </div>
      )}
    </header>
  );
}

/** The conversation: a log that scrolls by itself between the header and the composer. */
export const Timeline = forwardRef<
  HTMLDivElement,
  { children: ReactNode } & React.HTMLAttributes<HTMLDivElement>
>(function Timeline({ children, className, ...rest }, ref) {
  const t = useT();
  return (
    <div
      ref={ref}
      data-slot="timeline"
      // The conversation is a log: a new message is announced, and the region has a name (#2674).
      role="log"
      aria-relevant="additions"
      aria-label={t("session.conversation")}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls takes focus, so the keyboard reaches it
      tabIndex={0} // NOSONAR: a region that scrolls must take focus, or the keyboard cannot scroll it (axe scrollable-region-focusable)
      className={cn(
        // The items never shrink: in a column that scrolls they would squash into each other.
        "flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 [&>*]:shrink-0",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
});

/** One message: the user's in a soft bubble on the right, the assistant's plain. */
export function Message(
  props: Readonly<{
    from: "user" | "assistant";
    children: ReactNode;
    className?: string;
    "data-uuid"?: string;
    "aria-current"?: "true";
  }>,
) {
  return (
    <div
      data-uuid={props["data-uuid"]}
      aria-current={props["aria-current"]}
      className={cn(
        "message-hover max-w-full break-words text-sm",
        props.from === "user"
          ? "self-end whitespace-pre-wrap rounded-lg bg-secondary px-3 py-2"
          : "message-prose flex flex-col gap-2",
        props.className,
      )}
    >
      {props.children}
    </div>
  );
}

/** Under the conversation: what waits to go out, the activity line, the box and its state line. */
/** The band above the conversation: the not-trusted notice and the summary (issue #422). */
export function RecapSlot(props: Readonly<{ children: ReactNode }>) {
  const short = useContext(ShortArea);
  return (
    <div className="recap-slot" {...(short ? { "data-short": "true" } : {})}>
      {props.children}
    </div>
  );
}

export function ComposerDock(props: Readonly<{ children: ReactNode }>) {
  // In a short area the dock's padding and gaps shrink: the conversation keeps its room (#232).
  const short = useContext(ShortArea);
  return (
    <div className="composer-dock" {...(short ? { "data-short": "true" } : {})}>
      {props.children}
    </div>
  );
}

/** How far above the window's bottom each message box on screen reaches, in px. */
const composerTops = new Map<HTMLElement, number>();

/**
 * Issue #994: the toasts' corner is a session's message box, so a toast covered Send (and on a
 * phone the whole box). While a box shows, it tells styles.css to keep the toasts above its top
 * (--composer-clear, the highest box's top and a 0.75rem gap), and takes it back when it goes. A
 * box on another tab of the session is hidden, has no box at all and lifts nothing. Its top moves
 * with its own height, the dock's (the status line under it), the session pane's and the window's,
 * so the lift follows all four. A ref callback, so React runs the cleanup.
 */
function clearToasts(card: HTMLElement | null): (() => void) | undefined {
  if (!card) return undefined;
  const root = card.ownerDocument.documentElement;
  const win = card.ownerDocument.defaultView;
  const apply = () => {
    // A box taken off the page without React's cleanup lifts nothing.
    for (const box of composerTops.keys()) if (!box.isConnected) composerTops.delete(box);
    const highest = Math.max(0, ...composerTops.values());
    if (composerTops.size === 0) root.style.removeProperty("--composer-clear");
    else root.style.setProperty("--composer-clear", `calc(${highest}px + 0.75rem)`);
  };
  const measure = () => {
    if (card.getClientRects().length === 0) composerTops.delete(card);
    else
      composerTops.set(card, Math.ceil((win?.innerHeight ?? 0) - card.getBoundingClientRect().top));
    apply();
  };
  measure();
  const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
  for (const target of [card, card.parentElement, card.closest("section"), root]) {
    if (target) watch?.observe(target);
  }
  win?.addEventListener("resize", measure);
  return () => {
    watch?.disconnect();
    win?.removeEventListener("resize", measure);
    composerTops.delete(card);
    apply();
  };
}

/**
 * The floating rounded card of the message box and its buttons. `busy`: a turn runs, so "Queue" and
 * "Stop" share the row, and a narrow dock gives the field its own line (#2727).
 */
export function Composer(props: Readonly<{ children: ReactNode; busy?: boolean }>) {
  return (
    <div
      ref={clearToasts}
      data-slot="composer-card"
      data-busy={props.busy ? "true" : undefined}
      className="composer-card"
    >
      {props.children}
    </div>
  );
}

/** A session pane: header, timeline and composer stacked, filling its column. */
export function SessionPane(
  props: Readonly<{
    children: ReactNode;
    /** A request waits for the person: the bands over the conversation take one line each (#488). */
    waiting?: boolean;
  }>,
) {
  const box = useRef<HTMLElement>(null);
  const height = useHeight(box);
  const short = height > 0 && height < SHORT_AREA;
  const low = height > 0 && height < BAND_AREA;
  return (
    <section ref={box} className="flex h-full min-h-0 flex-col">
      <ShortArea.Provider value={short}>
        <LowArea.Provider value={low}>
          <TightArea.Provider value={short || props.waiting === true}>
            {props.children}
          </TightArea.Provider>
        </LowArea.Provider>
      </ShortArea.Provider>
    </section>
  );
}
