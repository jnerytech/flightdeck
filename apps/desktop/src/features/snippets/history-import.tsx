import type { SnippetHistoryCandidate } from "@flightdeck/protocol";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/context";
import { refusalText } from "@/i18n/errors";
import { secretKindsText } from "@/i18n/secret-kinds";
import type { AppStore } from "@/lib/app-store";
import { cn } from "@/lib/utils";
import { ActionButton } from "@/shared/feedback/index.ts";
import { useRetryFocus } from "@/shared/hooks/index.ts";
import { ErrorState, FieldRow } from "@/shared/layout/index.ts";
import { PROMPT_TEXT } from "./prompt-text.ts";

const SELECT = "h-9 rounded-md border bg-transparent px-2";
// The daemon's tag for imported lines (data, not text on screen), so both tag the same way.
const IMPORT_TAG = "hist\u00f3rico";
/** The vault's kind in the hidden-line note; the daemon names the pattern kinds. */
const VAULT_KIND = "vault_value";

/** A line as shown: the daemon's verdict plus the app's own check against the vault's values. */
interface Line {
  id: string;
  command: string | null;
  count: number;
  kinds: string[];
}

/** A name for a global snippet from its command: its first words, free among the globals. */
function freeName(command: string, taken: Set<string>): string {
  const base =
    command
      .split(/\s+/)
      .slice(0, 3)
      .join("-")
      .replace(/[^\p{L}\p{N}._-]/gu, "")
      .slice(0, 40) || "comando";
  let name = base;
  let n = 2;
  while (taken.has(name)) name = `${base}-${n++}`;
  taken.add(name);
  return name;
}

/** A history line that cannot be picked: its command in gray, or which kinds of secret hid it. */
function HiddenLine(
  props: Readonly<{
    command: string | null;
    kinds: string[];
    t: ReturnType<typeof useT>;
  }>,
) {
  if (props.command !== null) {
    return (
      <span className={cn("min-w-0 text-muted-foreground", PROMPT_TEXT)}>{props.command}</span>
    );
  }
  return (
    <span className="text-muted-foreground">
      {props.t("snippets.history.hidden", {
        kinds: secretKindsText(props.t, props.kinds.join(", ")),
      })}
    </span>
  );
}

/**
 * Phase 18: the shell history of the host as candidates for snippets, read only. A line with a
 * secret, by the daemon's patterns or by a value of this app's vault, is hidden and locked; the
 * vault's values are compared here and never sent anywhere.
 */
export function HistoryImport(
  props: Readonly<{ store: AppStore; hostId: string; onImported(): void }>,
) {
  const t = useT();
  const id = useId();
  const { store, hostId } = props;
  const [lines, setLines] = useState<Line[] | null>(null);
  const [reveal, setReveal] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState<"host" | "global">("host");
  const [message, setMessage] = useState<string | null>(null);
  /** Why the host would not read its history, until a read answers. */
  const [refused, setRefused] = useState<string | null>(null);
  const retryFocus = useRetryFocus();
  /** The read that is current: a new one (Reveal, Try again) drops the answer of an older one. */
  const current = useRef(0);

  const read = useCallback(async () => {
    current.current += 1;
    const mine = current.current;
    // Read quietly: a refusal raised as a banner would carry a Retry whose answer this panel never sees (#5193).
    const result = await store.hostRequest(hostId, "snippets.importHistory", { reveal });
    const values = await store.scan.vaultValues();
    if (current.current !== mine) return;
    if (!result.ok) return setRefused(refusalText(result.code, result.message, t, result));
    setRefused(null);
    setLines(
      result.data.candidates.map((c: SnippetHistoryCandidate): Line => {
        const inVault = c.command !== null && values.some((v) => c.command?.includes(v));
        const kinds = inVault ? [...c.flagged, VAULT_KIND] : c.flagged;
        return { id: c.id, command: inVault ? null : c.command, count: c.count, kinds };
      }),
    );
  }, [store, hostId, reveal, t]);
  useEffect(() => {
    void read();
    return () => {
      current.current += 1;
    };
  }, [read]);

  const toggle = (lineId: string, on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      if (on) next.add(lineId);
      else next.delete(lineId);
      return next;
    });

  const importPicked = async () => {
    const chosen = (lines ?? []).filter((l) => picked.has(l.id) && l.kinds.length === 0);
    if (target === "host") {
      const result = await store.hostCommand(hostId, "snippets.importHistory", {
        select: chosen.map((l) => l.id),
      });
      if (!result) return;
      setMessage(t("snippets.history.imported", { n: result.created.length }));
    } else {
      const taken = new Set(store.snippets.global.list().map((s) => s.name));
      for (const line of chosen) {
        store.snippets.global.save({
          name: freeName(line.command ?? "", taken),
          type: "command",
          run: line.command ?? "",
          tags: [IMPORT_TAG],
        });
      }
      setMessage(t("snippets.history.imported", { n: chosen.length }));
    }
    setPicked(new Set());
    props.onImported();
  };

  return (
    <div
      ref={retryFocus.holder}
      tabIndex={-1}
      className="flex flex-col gap-3 rounded-lg border p-4 text-sm"
    >
      {refused !== null && (
        <ErrorState
          message={refused}
          retryLabel={t("snippets.retry")}
          onRetry={() => {
            // The pressed button leaves with the refusal: the focus goes to the new one, or into the list (#5193).
            void retryFocus.retry(read);
          }}
        />
      )}
      {lines === null ? null : (
        <ul aria-label={t("snippets.history.list")} className="flex flex-col gap-3">
          {lines.map((line) => (
            <li key={line.id} className="flex flex-wrap items-center gap-2">
              {line.kinds.length === 0 ? (
                <label className={cn("flex min-w-0 items-center gap-2", PROMPT_TEXT)}>
                  <input
                    type="checkbox"
                    checked={picked.has(line.id)}
                    onChange={(e) => toggle(line.id, e.target.checked)}
                  />
                  {line.command}
                </label>
              ) : (
                <HiddenLine command={line.command} kinds={line.kinds} t={t} />
              )}
              <span className="text-muted-foreground text-xs">
                {t("snippets.history.count", { n: line.count })}
              </span>
            </li>
          ))}
        </ul>
      )}
      <FieldRow align="end">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-target`}>{t("snippets.history.target")}</label>
          <select
            id={`${id}-target`}
            className={SELECT}
            value={target}
            onChange={(e) => setTarget(e.target.value as "host" | "global")}
          >
            <option value="host">{t("snippets.history.toHost")}</option>
            <option value="global">{t("snippets.globals")}</option>
          </select>
        </div>
        <ActionButton
          disabled={picked.size === 0}
          disabledReason={t("snippets.history.pickOne")}
          onClick={() => importPicked()}
        >
          {t("snippets.history.import")}
        </ActionButton>
        {!reveal && (
          <Button variant="outline" onClick={() => setReveal(true)}>
            {t("snippets.history.reveal")}
          </Button>
        )}
      </FieldRow>
      {message && <output className="block">{message}</output>}
    </div>
  );
}
