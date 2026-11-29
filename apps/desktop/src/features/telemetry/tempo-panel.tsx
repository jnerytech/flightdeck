import type { TelemetryItem, TelemetryPrompt } from "@flightdeck/protocol";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { formatMs } from "@/features/sessions/index.ts";
import { useT } from "@/i18n/context";
import { ActionButton, InlineNotice } from "@/shared/feedback/index.ts";
import { useRetryFocus } from "@/shared/hooks/index.ts";
import {
  Bar,
  EmptyState,
  ErrorState,
  Inline,
  LoadingState,
  Panel,
  Stack,
} from "@/shared/layout/index.ts";
import { refusalText } from "../../i18n/errors.ts";
import { formatDuration } from "../../i18n/format.ts";
import type { AppStore } from "../../lib/app-store.ts";
import type { HostResult } from "../../lib/kernel.ts";
import { usd } from "../costs/index.ts";
import { stepKeys } from "./domain/step-keys.ts";
import { label } from "./domain/tempo-label.ts";

type T = ReturnType<typeof useT>;
type Refusal = Extract<HostResult<unknown>, { ok: false }>;

function Step(props: Readonly<{ item: TelemetryItem; longest: number; t: T }>) {
  const { item, longest, t } = props;
  const time = item.durationMs;
  const failedKey = item.error ? "telemetry.failed" : "telemetry.failedPlain";
  const failed =
    item.kind === "tool" && item.success === false
      ? t(failedKey, { error: item.error ?? "" })
      : null;
  const text = [label(item, t), time === null ? null : formatMs(time, t), failed]
    .filter((part) => part !== null)
    .join(" · ");
  return (
    <li>
      <Stack gap={1}>
        {/* A tool name has no break point: it wraps inside the panel at 360 px (#4959). */}
        <span className="wrap-anywhere text-sm">{text}</span>
        {time !== null && longest > 0 && <Bar ratio={time / longest} />}
      </Stack>
    </li>
  );
}

function PromptBlock(props: Readonly<{ prompt: TelemetryPrompt; n: number; t: T }>) {
  const { prompt, n, t } = props;
  const longest = Math.max(0, ...prompt.items.map((i) => i.durationMs ?? 0));
  const summary = [
    formatDuration(prompt.endedAt - prompt.startedAt, t),
    ...(prompt.costUsd > 0 ? [usd(prompt.costUsd, t.lang)] : []),
    ...(prompt.waitMs > 0
      ? [t("telemetry.waited", { wait: formatDuration(prompt.waitMs, t) })]
      : []),
  ].join(" · ");
  return (
    <Panel
      as="li"
      size="sm"
      title={t("telemetry.prompt", { n })}
      label={t("telemetry.prompt", { n })}
    >
      <p className="text-muted-foreground text-xs">{summary}</p>
      <Stack as="ul" gap={2}>
        {stepKeys(prompt.items).map(({ key, item }) => (
          <Step key={key} item={item} longest={longest} t={t} />
        ))}
      </Stack>
    </Panel>
  );
}

/**
 * The Tempo tab: each prompt of a terminal session with its tools, the permissions a person
 * answered (and how long they kept Claude waiting), the API requests and their errors, from
 * Claude Code's OTLP telemetry (`telemetry.session`).
 */
export function TempoPanel(
  props: Readonly<{ store: AppStore; hostId: string; claudeSessionId: string }>,
) {
  const t = useT();
  const { store, hostId, claudeSessionId } = props;
  // `null` while loading, the refusal when the host did not answer: that is not "no data". The
  // refusal stays in the panel and is written at render, so a language change rewrites it.
  const [prompts, setPrompts] = useState<TelemetryPrompt[] | Refusal | null>(null);
  // A Refresh the host refused: the last reading stays on screen and the panel says so (#5028).
  const [refreshRefused, setRefreshRefused] = useState<Refusal | null>(null);

  // A retry keeps the error and its button until the host answers, so the focus is not dropped.
  // The latest request wins: a slow answer for the session just left must not show on the new one.
  const latest = useRef(0);
  const retryFocus = useRetryFocus();
  /** One read for the first load, Try again and Refresh; `refused` says where a refusal goes. */
  const read = useCallback(
    (refused: (refusal: Refusal) => void) => {
      const mine = ++latest.current;
      return store.hostRequest(hostId, "telemetry.session", { claudeSessionId }).then((result) => {
        if (mine !== latest.current) return;
        if (result.ok) {
          setPrompts(result.data.prompts);
          setRefreshRefused(null);
        } else refused(result);
      });
    },
    [store, hostId, claudeSessionId],
  );
  const load = useCallback(() => read(setPrompts), [read]);
  useEffect(() => {
    setPrompts(null);
    setRefreshRefused(null);
    void load();
  }, [load]);
  const refresh = () => read(setRefreshRefused);

  /** One holder for every state, so Try again hands the focus to the panel once its button is gone (#4799). */
  const holder = (node: ReactNode) => (
    <div ref={retryFocus.holder} tabIndex={-1}>
      {node}
    </div>
  );
  if (prompts === null) return holder(<LoadingState label={t("states.loading")} />);
  if (!Array.isArray(prompts)) {
    return holder(
      <ErrorState
        message={t("telemetry.loadFailed", {
          reason: refusalText(prompts.code, prompts.message, t, prompts),
        })}
        retryLabel={t("telemetry.retry")}
        onRetry={() => void retryFocus.retry(load)}
      />,
    );
  }
  return holder(
    <section aria-label={t("telemetry.region")}>
      <Stack gap={3}>
        {refreshRefused && (
          <InlineNotice tone="error">
            {t("telemetry.refreshFailed", {
              reason: refusalText(refreshRefused.code, refreshRefused.message, t, refreshRefused),
            })}{" "}
            {t("telemetry.lastReading")}
          </InlineNotice>
        )}
        {prompts.length === 0 ? (
          <EmptyState title={t("telemetry.empty")} />
        ) : (
          <Stack as="ul" gap={3}>
            {prompts.map((prompt, i) => (
              <PromptBlock
                key={prompt.promptId ?? `none-${prompt.startedAt}`}
                prompt={prompt}
                n={i + 1}
                t={t}
              />
            ))}
          </Stack>
        )}
        <Inline>
          <ActionButton variant="outline" size="sm" onClick={refresh}>
            {t("telemetry.refresh")}
          </ActionButton>
          <p className="text-muted-foreground text-xs">{t("telemetry.note")}</p>
        </Inline>
      </Stack>
    </section>,
  );
}
