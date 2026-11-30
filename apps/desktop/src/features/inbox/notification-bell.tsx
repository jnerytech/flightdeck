import { Bell } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { sessionKey } from "@/features/sessions/index.ts";
import type { T } from "../../i18n/index.ts";
import { needsYou } from "../../lib/app-state.ts";
import type { AppStore } from "../../lib/app-store.ts";
import type { Route } from "../../lib/router.ts";
import {
  commandCut,
  describeRequest,
  type InboxEntry,
  type InboxRow,
  inboxTarget,
  unreadCount,
  unreadRows,
} from "./domain/inbox.ts";
import { parseRequestLink } from "./domain/request-link.ts";
import { NotificationCenter, type RowRequest, UnreadBadge } from "./notification-center.tsx";

/** Requests that are answered in full where they are shown (a question, a plan), never from a row. */
const ASKED_IN_FULL = new Set(["AskUserQuestion", "ExitPlanMode"]);

const failureOf = (failure: string | undefined) => (failure ? { failure } : {});
const withoutKey = (map: ReadonlyMap<string, string>, key: string) => {
  const next = new Map(map);
  next.delete(key);
  return next;
};

/** The bell in the top bar: the unread rows and the notification center. */
export function NotificationBell(
  props: Readonly<{
    store: AppStore;
    inbox: InboxEntry[];
    t: T;
    go(route: Route): void;
  }>,
) {
  const { store, t } = props;
  const [open, setOpen] = useState(false);
  /** The panel is closing to open a page: the focus goes to that page, not back to the bell (#4888). */
  const opening = useRef(false);
  /** The gone row whose click found nothing to open (#4200). */
  const [noted, setNoted] = useState<string | null>(null);
  /** The requests an answer is on its way for, by `host/request`. */
  const [answering, setAnswering] = useState<ReadonlySet<string>>(new Set());
  /** Why an answer from a row was not done, by `host/request`, until the next try. */
  const [refused, setRefused] = useState<ReadonlyMap<string, string>>(new Map());
  const state = store.getState();
  const waiting = needsYou(state, t);
  const itemOf = (entry: InboxEntry) => {
    const request = entry.link ? parseRequestLink(entry.link) : null;
    return request
      ? (waiting.find((i) => i.hostId === request.hostId && i.requestId === request.requestId) ??
          null)
      : null;
  };
  /** A request answered since it was sent leaves the bell (the store says which). */
  const inbox = props.inbox.filter((entry) => {
    const request = entry.link ? parseRequestLink(entry.link) : null;
    return !(request && store.inbox.requestAnswered(request.hostId, request.requestId));
  });
  const unread = unreadRows(inbox, new Date());
  /**
   * What arrived since the bell was put on the page, said in a status line that is always there: the
   * bell's name changes with the count, and a name is not announced (WCAG 4.1.3, #5433). The entries a
   * previous run kept, loaded after the first render, are older than the bell and are never said. The
   * same words twice in a row carry an invisible mark, so the second is said too (#4523).
   */
  const [arrived, setArrived] = useState({ words: "", marked: false });
  const [mountedAt] = useState(() => Date.now());
  /** Every id the bell has seen: an entry that comes back (Undo of Clear) was heard when it first arrived. */
  const heard = useRef<Set<string> | null>(null);
  const { inbox: kept } = props;
  useEffect(() => {
    const before = heard.current;
    const seen = before ?? new Set<string>();
    const fresh = kept.filter(
      (entry) => !(entry.read || seen.has(entry.id)) && Date.parse(entry.at) >= mountedAt,
    );
    for (const entry of kept) seen.add(entry.id);
    heard.current = seen;
    const first = fresh[0];
    if (before === null || !first) return;
    const words =
      fresh.length === 1
        ? t("inbox.arrived", { title: first.subject ?? first.title })
        : t("inbox.arrivedMany", { n: fresh.length });
    setArrived((now) => ({ words, marked: words === now.words && !now.marked }));
  }, [kept, mountedAt, t]);
  const cardExists = (r: Extract<Route, { name: "card" }>) =>
    sessionKey(r.host, r.cardId) in state.cards;
  /** Whether the request of a link still waits for an answer. */
  const requestOpen = (link: string) => {
    const request = parseRequestLink(link);
    return (
      request !== null &&
      needsYou(state).some((i) => i.hostId === request.hostId && i.requestId === request.requestId)
    );
  };
  /** What an entry is about no longer exists: a card with no pull request to fall back on, or a request already answered. */
  const gone = (entry: InboxEntry) => {
    if (entry.route?.name === "card" && !entry.fallbackUrl) return !cardExists(entry.route);
    return (
      entry.link !== undefined && parseRequestLink(entry.link) !== null && !requestOpen(entry.link)
    );
  };
  /** What a row is when it is a request that can be answered here: not a question, a plan, a gate or a secret. */
  const requestOf = (entry: InboxEntry): RowRequest | null => {
    const item = itemOf(entry);
    if (!item || item.gate || item.vault || ASKED_IN_FULL.has(item.toolName)) return null;
    return {
      says: `${item.hostName} · ${describeRequest(item.toolName, item.input, t)}`,
      risk: item.risk,
      cut: commandCut(item.toolName, item.input),
      ...(item.riskReason ? { reason: item.riskReason } : {}),
      pending: answering.has(`${item.hostId}/${item.requestId}`),
      ...failureOf(refused.get(`${item.hostId}/${item.requestId}`)),
    };
  };
  const respond = async (row: InboxRow, decision: "allow" | "deny", held: boolean) => {
    const item = itemOf(row.entry);
    if (!item) return;
    // A command shown in part is never approved from the row, whichever control asked (#4199).
    if (decision === "allow" && commandCut(item.toolName, item.input)) return;
    const key = `${item.hostId}/${item.requestId}`;
    setRefused((now) => withoutKey(now, key));
    setAnswering((now) => new Set(now).add(key));
    try {
      const result = await store.respondTo(
        item.hostId,
        item.requestId,
        decision,
        decision === "allow" ? { held } : {},
      );
      if (result?.ok === false) setRefused((now) => new Map(now).set(key, result.reason));
    } finally {
      setAnswering((now) => {
        const next = new Set(now);
        next.delete(key);
        return next;
      });
    }
  };
  const pick = (row: InboxRow) => {
    setNoted(null);
    // A request that ended has nothing to open and no route kept: the panel stays, and the row says
    // why (#4200). A gone card still opens its page (#4035).
    if (gone(row.entry) && !row.entry.route) {
      setNoted(row.entry.id);
      return;
    }
    store.inbox.markRead(row.ids);
    const target = inboxTarget(row.entry, cardExists, requestOpen);
    opening.current = target?.kind === "route" || target?.kind === "link";
    setOpen(false);
    if (target?.kind === "link") store.permissions.openLink(target.link);
    else if (target?.kind === "url") store.openLink(target.url);
    else if (target?.kind === "route") props.go(target.route);
  };
  return (
    <>
      <output data-slot="inbox-arrived" className="sr-only">
        {arrived.marked ? `${arrived.words}\u200b` : arrived.words}
      </output>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          setNoted(null);
        }}
      >
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="relative ml-auto"
            aria-label={unread > 0 ? t("inbox.bellUnread", { n: unread }) : t("inbox.bell")}
          >
            <Bell />
            {unread > 0 && <UnreadBadge unread={unread} />}
          </Button>
        </PopoverTrigger>
        <NotificationCenter
          open={open}
          entries={inbox}
          unread={unreadCount(inbox)}
          unsaved={store.inbox.unsaved}
          t={t}
          gone={gone}
          noted={noted}
          request={requestOf}
          onPick={pick}
          onApprove={(row, held) => void respond(row, "allow", held)}
          onDeny={(row) => void respond(row, "deny", false)}
          onMarkRead={(row) => store.inbox.markRead(row.ids)}
          onMarkUnread={(row) => store.inbox.markUnread(row.ids)}
          onDismiss={(row) => store.inbox.dismiss(row.ids)}
          onCloseFocus={(event) => {
            if (!opening.current) return;
            opening.current = false;
            event.preventDefault();
          }}
          onOpenSettings={() => {
            opening.current = true;
            setOpen(false);
            props.go({ name: "settings", section: "notifications" });
          }}
          onMarkAll={() => store.inbox.markAllRead()}
          onClear={() => store.inbox.clear()}
          onRestore={(entries) => store.inbox.restore(entries)}
        />
      </Popover>
    </>
  );
}
