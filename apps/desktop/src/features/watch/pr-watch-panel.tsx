import { useEffect, useRef, useState } from "react";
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
  // What the host refused, said beside the controls and not only in the banner (#5327).
  const [refused, setRefused] = useState<"read" | "change" | null>(null);
  // Only the latest answer is said: a slow one from a card left behind says nothing.
  const latest = useRef(0);
  const change = async (run: Promise<boolean>) => {
    const mine = ++latest.current;
    const ok = await run;
    if (mine === latest.current) setRefused(ok ? null : "change");
  };
  const resolve = async (roundId: string, action: "push" | "drop") => {
    setAsking(null);
    setResolving(true);
    try {
      await change(store.prWatch.resolveHeld(hostId, cardId, roundId, action));
    } finally {
      setResolving(false);
    }
  };
  useEffect(() => {
    const mine = ++latest.current;
    setRefused(null);
    void store.prWatch.load(hostId, cardId).then((ok) => {
      if (mine === latest.current) setRefused(ok ? null : "read");
    });
  }, [store, hostId, cardId]);
  const on = watch?.enabled === true;
  const needsYou = watch?.status === "needs_you";
  return (
    <section className="text-sm" aria-label={t("watchUi.switch")}>
      <Stack gap={2}>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={on}
            onChange={(e) => void change(store.prWatch.set(hostId, cardId, e.target.checked))}
          />
          {t("watchUi.switch")}
        </label>
        {/* One status region for both states, always mounted: a change of state is announced, and a region that mounts already filled is not (#5301). */}
        <output
          className={
            needsYou
              ? "break-words text-status-needs-you empty:hidden"
              : "text-muted-foreground empty:hidden"
          }
        >
          {needsYou && t("watchUi.needsYou", { reason: watch?.reason ?? "" })}
          {!needsYou && on && watch?.status === "watching" && t("watchUi.watching")}
        </output>
        {/* Always mounted too, so the text of a refusal is announced when it comes (#5327). */}
        <output className="break-words text-status-error empty:hidden">
          {refused && t(refused === "read" ? "watchUi.readFailed" : "watchUi.changeFailed")}
        </output>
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
        {needsYou && canExtend && (
          <ActionButton
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => change(store.prWatch.extend(hostId, cardId, MORE_ROUNDS))}
          >
            {t("watchUi.extend", { n: MORE_ROUNDS })}
          </ActionButton>
        )}
        {needsYou && (
          <ActionButton
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => change(store.prWatch.set(hostId, cardId, true))}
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
