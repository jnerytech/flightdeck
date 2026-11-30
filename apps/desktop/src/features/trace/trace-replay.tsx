import type { SessionTrace, SnapshotFiles } from "@flightdeck/protocol";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/context";
import { Inline, NativeSelect, Panel, Stack } from "@/shared/layout/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { hasFeature } from "../../lib/version.ts";
import { nodeNumbers, nodeTitle } from "./domain/node-text.ts";
import { flatten, turnOf } from "./domain/trace.ts";

const SPEEDS = [1, 2, 4];

/**
 * The replay: the trace walked one node at a time, with play, pause and a speed, and, when the
 * host keeps checkpoints (phase 12), the files the turn of that step changed.
 */
export function TraceReplay(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    claudeSessionId: string;
    trace: SessionTrace;
  }>,
) {
  const t = useT();
  const { store, hostId, claudeSessionId, trace } = props;
  const steps = useMemo(() => flatten(trace.turns), [trace]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [files, setFiles] = useState<Record<number, SnapshotFiles | null>>({});
  const step = steps[index];
  const withFiles = hasFeature(
    store.getState().hosts.find((h) => h.id === hostId)?.hostInfo?.features,
    "checkpoints",
    false,
  );
  const turn = step ? turnOf(trace.turns, step.id) : null;

  // A step button that reaches its end disables itself, and a disabled button cannot hold the
  // focus: it goes to the other one, so the keyboard stays in the replay (#5157). Checked after
  // every render: the two buttons disable themselves from the step.
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (active === previous.current && previous.current?.disabled) next.current?.focus();
    else if (active === next.current && next.current?.disabled) previous.current?.focus();
  });

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setIndex((i) => {
        if (i >= steps.length - 1) {
          setPlaying(false);
          return i;
        }
        return i + 1;
      });
    }, 1000 / speed);
    return () => clearInterval(timer);
  }, [playing, speed, steps.length]);

  useEffect(() => {
    if (!withFiles || turn === null || turn in files) return;
    // A turn without a snapshot is normal (a session that ran without checkpoints): no files, and
    // no error toast over the replay.
    void store
      .hostRequest(hostId, "snapshots.files", { claudeSessionId, n: turn })
      .then((result) =>
        setFiles((known) => ({ ...known, [turn]: result.ok ? result.data : null })),
      );
  }, [store, hostId, claudeSessionId, withFiles, turn, files]);

  const changed = turn === null ? null : files[turn];
  return (
    <section aria-label={t("trace.replayRegion")}>
      <Panel size="sm">
        <Stack gap={2}>
          <Inline gap={2}>
            <Button
              ref={previous}
              variant="outline"
              size="sm"
              disabled={index === 0}
              onClick={() => {
                setPlaying(false);
                setIndex((i) => Math.max(0, i - 1));
              }}
            >
              {t("trace.previous")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (index >= steps.length - 1) setIndex(0);
                setPlaying((on) => !on);
              }}
            >
              {t(playing ? "trace.pause" : "trace.play")}
            </Button>
            <Button
              ref={next}
              variant="outline"
              size="sm"
              disabled={index >= steps.length - 1}
              onClick={() => {
                setPlaying(false);
                setIndex((i) => Math.min(steps.length - 1, i + 1));
              }}
            >
              {t("trace.next")}
            </Button>
            <NativeSelect
              inline
              compact
              aria-label={t("trace.speed")}
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
            >
              {SPEEDS.map((s) => (
                <option key={s} value={s}>{`${s}x`}</option>
              ))}
            </NativeSelect>
            {/* Said aloud when the person steps; silent while it plays, one step a second. */}
            <span role="status" aria-live={playing ? "off" : "polite"} className="text-sm">
              {t("trace.step", { n: index + 1, total: steps.length })}
            </span>
          </Inline>
          {step && (
            <Stack gap={1}>
              <span className="wrap-anywhere font-medium text-sm">{nodeTitle(step, t)}</span>
              <span className="text-muted-foreground text-xs">{nodeNumbers(step, t)}</span>
              {step.input && <span className="wrap-anywhere text-xs">{step.input}</span>}
              {step.result && <span className="wrap-anywhere text-xs">{step.result}</span>}
            </Stack>
          )}
          {/* Said aloud when the person steps (#3935). A screen reader speaks only text that changes
              inside a region that was already polite, so the region stays polite and holds no text
              while the replay plays, one step a second. */}
          <div aria-live="polite" aria-atomic="true" className="sr-only">
            {step && !playing
              ? [nodeTitle(step, t), nodeNumbers(step, t), step.input, step.result]
                  .filter(Boolean)
                  .join(". ")
              : ""}
          </div>
          {changed && changed.files.length > 0 && (
            <Stack gap={1}>
              {/* The list carries this name itself; the heading is not read a second time. */}
              <span aria-hidden="true" className="text-xs">
                {t("trace.files")}
              </span>
              <Stack as="ul" label={t("trace.files")} gap={1}>
                {changed.files.map((file) => (
                  <li key={file.path} className="wrap-anywhere text-xs">
                    {file.path + " · " + t(`trace.${file.change}` as never)}
                  </li>
                ))}
                <li className="text-xs">{`+${changed.insertions} −${changed.deletions}`}</li>
              </Stack>
            </Stack>
          )}
        </Stack>
      </Panel>
    </section>
  );
}
