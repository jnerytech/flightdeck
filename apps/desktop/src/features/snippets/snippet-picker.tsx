import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n/context";
import type { AppStore } from "@/lib/app-store";
import { AppDialogContent } from "../../shared/feedback/index.ts";
import type { SnippetChoice } from "./snippet-use";

interface Offer {
  key: string;
  name: string;
  choice: SnippetChoice;
}

/** Phase 18: a terminal tab's Ctrl+Shift+Space: the command snippets of its host and of the app. */
export function SnippetPicker(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    onPick(choice: SnippetChoice): void;
    onClose(): void;
  }>,
) {
  const t = useT();
  const { store, hostId } = props;
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [unread, setUnread] = useState(false);
  /** How many times the person asked to read again: the list stays on screen meanwhile, so the pressed button keeps the focus. */
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let alive = true;
    if (reads === 0) setOffers(null);
    void (async () => {
      // Read quietly: a refusal raised as a banner would carry its own Try again, whose answer this dialog never sees (#5187).
      const result = await store.hostRequest(hostId, "snippets.list", { type: "command" });
      if (!alive) return;
      const listed = result.ok ? result.data : null;
      // The use dialog finds a host's snippet in the list the palette keeps: keep it current.
      if (listed) store.snippets.keep(hostId, listed.snippets);
      setUnread(!listed);
      setOffers([
        ...(listed?.snippets ?? []).map((s) => ({
          key: `host:${s.id}`,
          name: s.name,
          choice: { hostId, snippetId: s.id },
        })),
        ...store.snippets.global.list({ type: "command" }).map((s) => ({
          key: `global:${s.id}`,
          name: s.name,
          choice: { hostId: null, snippetId: s.id },
        })),
      ]);
    })();
    return () => {
      alive = false;
    };
  }, [store, hostId, reads]);

  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <AppDialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t("snippets.picker")}</DialogTitle>
        </DialogHeader>
        {offers !== null && (unread || offers.length === 0) && (
          <p role="status" className="text-sm">
            {unread ? t("snippets.pickerFailed") : t("snippets.pickerEmpty")}
          </p>
        )}
        {unread && (
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => setReads(reads + 1)}
          >
            {t("snippets.retry")}
          </Button>
        )}
        <div role="listbox" aria-label={t("snippets.picker")} className="flex flex-col text-sm">
          {(offers ?? []).map((offer) => (
            <button
              key={offer.key}
              type="button"
              role="option"
              aria-selected={false}
              className="[overflow-wrap:anywhere] rounded px-2 py-1 text-left hover:bg-muted"
              onClick={() => props.onPick(offer.choice)}
            >
              {offer.name}
            </button>
          ))}
        </div>
      </AppDialogContent>
    </Dialog>
  );
}
