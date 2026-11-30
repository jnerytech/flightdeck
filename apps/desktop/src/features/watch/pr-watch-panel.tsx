import { useEffect, useState } from "react";
import { useT } from "@/i18n/context";
import { type AppStore, sessionKey } from "@/lib/app-store";
import { useStoreState } from "@/lib/use-store";
import { hasFeature } from "@/lib/version";
import { ActionButton, ConfirmDialog } from "@/shared/feedback/index.ts";
import { Inline, Stack } from "@/shared/layout/index.ts";
import type { Key } from "../../i18n/index.ts";

/** Issue #77: the rounds "Allow more rounds" gives at a time. */
const MORE_ROUNDS = 2;

/**
 * Phase 22: "Vigiar e consertar" on a card with an open PR: the switch, what the watch is
 * doing, the rounds of fixing with their result, and why the card asks for you.
 */
export function PrWatchPanel(props: Readonly<{ store: AppStore; hostId: string; cardId: string }>) {
  const t = useT();
  const { store, hostId, cardId } = props;
  const state = useStoreState(store);
  const watch = state.watches[sessionKey(hostId, cardId)];
  const features = state.hosts.find((h) => h.id === hostId)?.hostInfo?.features;
  const canExtend = hasFeature(features, "watch.extend", false);
  const canResolve = hasFeature(features, "watch.resolveHeld", false);
  // Issue #77: a held round's push or drop is confirmed first, and one runs at a time.
  const [asking, setAsking] = useState<{
    roundId: string;
    action: "push" | "drop";
    files: string;
  } | null>(null);
  const [resolving, setResolving] = useState(false);
  const resolve = async (roundId: string, action: "push" | "drop") => {
    setAsking(null);
    setResolving(true);
    try {
      await store.prWatch.resolveHeld(hostId, cardId, roundId, action);
    } finally {
      setResolving(false);
    }
  };
  useEffect(() => {
    void store.prWatch.load(hostId, cardId);
  }, [store, hostId, cardId]);
  const on = watch?.enabled === true;
  return (
    <section className="text-sm" aria-label={t("watchUi.switch")}>
      <Stack gap={2}>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={on}
            onChange={(e) => void store.prWatch.set(hostId, cardId, e.target.checked)}
          />
          {t("watchUi.switch")}
        </label>
        {/* One status region for both states, so the change from one to the other is announced (#5301). */}
        {((on && watch?.status === "watching") || watch?.status === "needs_you") && (
          <output
            className={
              watch?.status === "needs_you"
                ? "break-words text-status-needs-you"
                : "text-muted-foreground"
            }
          >
            {watch?.status === "needs_you"
              ? t("watchUi.needsYou", { reason: watch.reason ?? "" })
              : t("watchUi.watching")}
          </output>
        )}
        {watch?.roundsUsed !== undefined && watch.maxRounds !== undefined && (
          <p className="text-muted-foreground">
            {t("watchUi.roundsUsed", { used: watch.roundsUsed, max: watch.maxRounds })}
          </p>
        )}
        {watch && watch.rounds.length > 0 && (
          <Stack gap={1}>
            <h3 className="font-medium">{t("watchUi.rounds")}</h3>
            <ul>
              {watch.rounds.map((round) => (
                <li key={round.id}>
                  <Stack gap={1}>
                    <span>
                      {t("watchUi.round", {
                        n: round.n,
                        status: t(`watchUi.status.${round.status}` as Key),
                      })}
                    </span>
                    {round.summary && (
                      <span className="break-words text-muted-foreground text-xs">
                        {round.summary}
                      </span>
                    )}
                    {round.status === "held" && round.drift && (
                      <>
                        {round.drift.outside.length > 0 && (
                          <span className="break-words text-xs">
                            {t("watchUi.outside", { files: round.drift.outside.join(", ") })}
                          </span>
                        )}
                        <span className="text-xs">
                          {t("watchUi.churn", {
                            churn: round.drift.churn,
                            limit: round.drift.limit,
                          })}
                        </span>
                      </>
                    )}
                    {round.status === "held" && canResolve && (
                      <Inline gap={2}>
                        <ActionButton
                          variant="outline"
                          size="sm"
                          disabled={resolving}
                          onClick={() =>
                            setAsking({
                              roundId: round.id,
                              action: "push",
                              files: (round.drift?.outside ?? []).join(", "),
                            })
                          }
                        >
                          {t("watchUi.pushHeld")}
                        </ActionButton>
                        <ActionButton
                          variant="outline"
                          size="sm"
                          disabled={resolving}
                          onClick={() =>
                            setAsking({
                              roundId: round.id,
                              action: "drop",
                              files: (round.drift?.outside ?? []).join(", "),
                            })
                          }
                        >
                          {t("watchUi.dropHeld")}
                        </ActionButton>
                      </Inline>
                    )}
                  </Stack>
                </li>
              ))}
            </ul>
          </Stack>
        )}
        {watch?.status === "needs_you" && canExtend && (
          <ActionButton
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => store.prWatch.extend(hostId, cardId, MORE_ROUNDS)}
          >
            {t("watchUi.extend", { n: MORE_ROUNDS })}
          </ActionButton>
        )}
        {watch?.status === "needs_you" && (
          <ActionButton
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => store.prWatch.set(hostId, cardId, true)}
          >
            {t("watchUi.resume")}
          </ActionButton>
        )}
      </Stack>
      {asking && (
        <ConfirmDialog
          message={
            asking.action === "push"
              ? t("watchUi.pushHeldConfirm", { files: asking.files || "—" })
              : t("watchUi.dropHeldConfirm")
          }
          confirmLabel={t(asking.action === "push" ? "watchUi.pushHeld" : "watchUi.dropHeld")}
          destructive
          onConfirm={() => void resolve(asking.roundId, asking.action)}
          onCancel={() => setAsking(null)}
        />
      )}
    </section>
  );
}
