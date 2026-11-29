import type { FileSession } from "@flightdeck/protocol";
import { History } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/i18n/context";
import { useRetryFocus } from "@/shared/hooks/index.ts";
import { ErrorState, LoadingState } from "@/shared/layout/index.ts";
import type { AppStore } from "../../lib/app-store.ts";

/** "Sessões que mexeram aqui": which sessions wrote a file, from the transcripts the host indexed. */
export function FileSessions(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    root: string;
    path: string;
  }>,
) {
  const t = useT();
  const { store } = props;
  const [sessions, setSessions] = useState<FileSession[] | null>(null);
  const [failed, setFailed] = useState(false);
  // An answer that comes after a newer read started (a retry, a reopened popover) is dropped.
  const read = useRef(0);
  const retryFocus = useRetryFocus();
  const label = t("changes.sessionsHere", { path: props.path });
  const load = (): Promise<void> => {
    const mine = ++read.current;
    setSessions(null);
    setFailed(false);
    return store
      .hostCommand(props.hostId, "files.sessions", { path: `${props.root}/${props.path}` })
      .then((result) => {
        if (mine !== read.current) return;
        // A refusal is `null`: it is a failed read, not a file no session edited.
        if (result === null) setFailed(true);
        else setSessions(result.sessions);
      });
  };
  return (
    <Popover onOpenChange={(open) => open && void load()}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={label} title={label}>
          <History aria-hidden="true" className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80">
        {/* Every state sits in the holder, so the focus can move once Try again has been answered; the list has no button, so the holder takes it. */}
        <div
          ref={retryFocus.holder}
          tabIndex={-1}
          className="outline-none focus-visible:outline-2 focus-visible:outline-ring"
        >
          {sessions === null && !failed && <LoadingState label={t("changes.sessionsLoading")} />}
          {failed && (
            <ErrorState
              message={t("changes.sessionsFailed")}
              retryLabel={t("changes.retry")}
              onRetry={() => void retryFocus.retry(load)}
            />
          )}
          {sessions !== null && sessions.length === 0 && (
            <p className="text-muted-foreground text-sm">{t("changes.sessionsNone")}</p>
          )}
          {sessions !== null && sessions.length > 0 && (
            <ul aria-label={t("changes.sessionsList")} className="flex flex-col gap-2 text-sm">
              {sessions.map((session) => (
                <li key={session.claudeSessionId} className="flex flex-col">
                  <span className="truncate font-medium">
                    {session.title ?? session.claudeSessionId}
                  </span>
                  <span className="text-muted-foreground text-xs tabular-nums">
                    {[
                      t("changes.sessionEdits", { n: session.edits }),
                      t("changes.sessionSpan", {
                        from: store.formatDateTime(session.firstAt),
                        to: store.formatDateTime(session.lastAt),
                      }),
                    ].join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-muted-foreground text-xs">{t("changes.bashNote")}</p>
        </div>
      </PopoverContent>
    </Popover>
  );
}
