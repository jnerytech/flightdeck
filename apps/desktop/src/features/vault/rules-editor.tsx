import type { RuleIssue } from "@flightdeck/protocol";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { generatedScopeRules, scopingClient } from "@/features/clients/index.ts";
import { useT } from "@/i18n/context";
import { refusalText, ruleIssueText } from "@/i18n/errors";
import type { AppStore } from "@/lib/app-store";
import { useStoreSlice } from "@/lib/use-store";
import { ActionButton } from "@/shared/feedback/index.ts";
import { focusLost } from "@/shared/hooks/index.ts";
import { Note } from "@/shared/layout/index.ts";
import {
  DAYS,
  DECISIONS,
  draftOf,
  move,
  newDraft,
  PURPOSES,
  REQUESTERS,
  type RuleDraft,
  ruleOf,
} from "./domain/vault-rules-form.ts";
import { RulesPreview } from "./rules-preview.tsx";
import type { SecretMeta } from "./vault";

/** The field of a rule's draft that each path of the daemon's issues points at. */
const FIELD_OF: Record<string, keyof RuleDraft> = {
  decision: "decision",
  "match.requester": "requester",
  "match.purpose": "purpose",
  "match.action": "action",
  "match.host": "host",
  "match.tags": "tags",
  "match.project": "project",
  "match.session": "session",
  "window.from": "from",
  "window.to": "to",
  outsideWindow: "outsideWindow",
  maxPerHour: "maxPerHour",
  maxPerDay: "maxPerDay",
  expiresAt: "expiresAt",
};

/** The rule an issue is about (its index), and the draft field its path names, when it has one. */
function aim(issue: RuleIssue): { rule: number; field: keyof RuleDraft | null } | null {
  const [index, ...rest] = issue.path.split(".");
  if (index === undefined || index === "" || !/^\d+$/.test(index)) return null;
  return { rule: Number(index), field: FIELD_OF[rest.join(".")] ?? null };
}

type Act = "up" | "down" | "remove";

const STATE_KEYS = ["vaultRulesRefused", "hosts"] as const;

const SELECT =
  "h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Phase 19: a secret's usage rules, in order (the first that matches decides). The connected
 * hosts check them when they are saved, and what they refuse (the ceiling) shows here.
 */
export function RulesEditor(
  props: Readonly<{
    store: AppStore;
    secret: SecretMeta;
    /** A new rule matching this goes first, where it decides before the others. */
    seed?: Record<string, string>;
    onClose(): void;
  }>,
) {
  const t = useT();
  const id = useId();
  const { store, secret } = props;
  const state = useStoreSlice(store, STATE_KEYS);
  const notApplied = state.hosts
    .filter((h) => secret.allowedHosts.includes(h.id))
    .filter((h) => (state.vaultRulesRefused[secret.id] ?? []).includes(h.id))
    .map((h) => h.name);
  const [drafts, setDrafts] = useState<RuleDraft[]>(() => {
    const saved = store.vaultRules.get(secret.id).map(draftOf);
    return props.seed ? [{ ...newDraft(saved), ...props.seed }, ...saved] : saved;
  });
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<readonly RuleIssue[]>([]);
  // The rules a client generates for its secrets come first; they are not edited here (phase 29).
  const scoping = scopingClient(secret, store.getState().clientList);
  const generated = scoping
    ? generatedScopeRules(
        scoping,
        store.clientScope.get().projectKeysOf(scoping.id),
        store.vaultRules.get(secret.id),
      ).length
    : 0;
  // A ref: the drop reads it in the same gesture that set it, before any render.
  const dragged = useRef<number | null>(null);
  const edit = (i: number, patch: Partial<RuleDraft>) => {
    handoff.current = null;
    setDrafts(drafts.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  };

  // A press that takes its own button away (Remove), turns it off (a move to an end of the list) or has React
  // re-insert it (any move) leaves the focus on the page body (#5189): the press names the button that takes
  // it, once the list is drawn. Safari does not focus a clicked button, so a focus already lost counts too.
  const root = useRef<HTMLElement>(null);
  const handoff = useRef<{ rule: number; act: Act } | "add" | null>(null);
  const press = (
    event: { currentTarget: HTMLElement },
    next: NonNullable<typeof handoff.current>,
    run: () => void,
  ) => {
    if (document.activeElement === event.currentTarget || focusLost()) handoff.current = next;
    run();
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per change of the list
  useEffect(() => {
    const next = handoff.current;
    handoff.current = null;
    if (next === null) return;
    const target =
      next === "add"
        ? root.current?.querySelector<HTMLElement>("[data-act=add]")
        : root.current?.querySelector<HTMLElement>(
            `[data-rule="${next.rule}"] [data-act=${next.act}]`,
          );
    target?.focus();
  }, [drafts]);

  const save = async () => {
    const result = await store.vaultRules.set(secret.id, drafts.map(ruleOf));
    if (result.ok) props.onClose();
    else {
      setError(refusalText(result.code, result.message, t, result));
      setIssues(result.items ?? []);
    }
  };
  const signAgain = async () => {
    const result = await store.vaultRules.resend(secret.id);
    setError(result.ok ? null : refusalText(result.code, result.message, t, result));
  };
  /** The issues of rule `i`: the ones on a field of its own, and the rest. */
  const issuesOf = (i: number) => {
    const mine = issues.filter((issue) => aim(issue)?.rule === i);
    return {
      field: (key: keyof RuleDraft) => mine.find((issue) => aim(issue)?.field === key),
      rest: mine.filter((issue) => aim(issue)?.field === null),
    };
  };
  const issueId = (i: number, key: keyof RuleDraft) => `${id}-${i}-${key}-issue`;

  const issueOf = (i: number, key: keyof RuleDraft) => {
    const issue = issuesOf(i).field(key);
    return {
      issue,
      aria: issue
        ? { "aria-invalid": true as const, "aria-describedby": issueId(i, key) }
        : ({} as Record<string, never>),
      note: issue && (
        <p id={issueId(i, key)} role="alert" className="text-status-error text-xs">
          {ruleIssueText(issue, t)}
        </p>
      ),
    };
  };
  const text = (i: number, key: keyof RuleDraft, label: string, type = "text") => {
    const { aria, note } = issueOf(i, key);
    return (
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-${i}-${key}`}>{label}</label>
        <Input
          id={`${id}-${i}-${key}`}
          type={type}
          value={drafts[i]?.[key] as string}
          onChange={(e) => edit(i, { [key]: e.target.value })}
          {...aria}
        />
        {note}
      </div>
    );
  };
  const choice = (
    i: number,
    key: keyof RuleDraft,
    label: string,
    options: Array<[string, string]>,
  ) => {
    const { aria, note } = issueOf(i, key);
    return (
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-${i}-${key}`}>{label}</label>
        <select
          id={`${id}-${i}-${key}`}
          className={SELECT}
          value={drafts[i]?.[key] as string}
          onChange={(e) => edit(i, { [key]: e.target.value })}
          {...aria}
        >
          {options.map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
        {note}
      </div>
    );
  };
  const decisions = DECISIONS.map((d): [string, string] => [d, t(`vaultRulesUi.decision.${d}`)]);

  return (
    <section
      ref={root}
      aria-label={t("vaultRulesUi.title", { name: secret.name })}
      className="wrap-anywhere flex flex-col gap-3 rounded-lg border p-4 text-sm"
    >
      <h2 className="font-medium">{t("vaultRulesUi.title", { name: secret.name })}</h2>
      <p className="text-muted-foreground text-xs">{t("vaultRulesUi.hint")}</p>
      {scoping && (
        <p
          role="note"
          aria-label={t("vaultRulesUi.scopeNote")}
          className="text-muted-foreground text-xs"
        >
          {t("vaultRulesUi.scope", { name: scoping.name, count: generated })}
        </p>
      )}
      {drafts.length === 0 && <p className="text-muted-foreground">{t("vaultRulesUi.empty")}</p>}
      {drafts.map((draft, i) => {
        const n = i + 1;
        const at = (label: string) => t("vaultRulesUi.at", { label, n });
        return (
          <fieldset
            key={draft.id}
            data-rule={i}
            draggable
            onDragStart={() => {
              dragged.current = i;
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragged.current !== null) setDrafts(move(drafts, dragged.current, i));
              dragged.current = null;
            }}
            className="flex flex-col gap-2 rounded-md border p-3"
          >
            <legend className="px-1 font-medium">{t("vaultRulesUi.rule", { n })}</legend>
            {issuesOf(i).rest.map((issue) => (
              <p
                key={`${issue.path}:${issue.code}`}
                role="alert"
                className="text-status-error text-xs"
              >
                {ruleIssueText(issue, t)}
              </p>
            ))}
            <div className="grid gap-2 @2xl:grid-cols-3">
              {choice(i, "requester", at(t("vaultRulesUi.requester")), [
                ["", t("vaultRulesUi.any")],
                ...REQUESTERS.map((r): [string, string] => [r, t(`actionsUi.requester.${r}`)]),
              ])}
              {choice(i, "purpose", at(t("vaultRulesUi.purpose")), [
                ["", t("vaultRulesUi.any")],
                ...PURPOSES.map((p): [string, string] => [p, t(`vaultRulesUi.purposes.${p}`)]),
              ])}
              {text(i, "action", at(t("vaultRulesUi.action")))}
              {text(i, "host", at(t("vaultRulesUi.host")))}
              {text(i, "tags", at(t("vaultRulesUi.tags")))}
              {text(i, "project", at(t("vaultRulesUi.project")))}
              {text(i, "session", at(t("vaultRulesUi.session")))}
              {choice(i, "decision", at(t("vaultRulesUi.decisionLabel")), decisions)}
            </div>
            {draft.decision === "ask" && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={draft.once}
                  onChange={(e) => edit(i, { once: e.target.checked })}
                />
                {at(t("vaultRulesUi.once"))}
              </label>
            )}
            <fieldset className="flex flex-wrap items-center gap-2">
              <legend className="text-muted-foreground text-xs">{t("vaultRulesUi.window")}</legend>
              {DAYS.map((day) => (
                <label key={day} className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={draft.days.includes(day)}
                    onChange={(e) =>
                      edit(i, {
                        days: e.target.checked
                          ? DAYS.filter((d) => d === day || draft.days.includes(d))
                          : draft.days.filter((d) => d !== day),
                      })
                    }
                  />
                  {at(t(`vaultRulesUi.days.${day}`))}
                </label>
              ))}
            </fieldset>
            <div className="grid gap-2 @2xl:grid-cols-3">
              {text(i, "from", at(t("vaultRulesUi.from")), "time")}
              {text(i, "to", at(t("vaultRulesUi.to")), "time")}
              {choice(i, "outsideWindow", at(t("vaultRulesUi.outside")), decisions)}
              {text(i, "maxPerHour", at(t("vaultRulesUi.maxPerHour")), "number")}
              {text(i, "maxPerDay", at(t("vaultRulesUi.maxPerDay")), "number")}
              {text(i, "expiresAt", at(t("vaultRulesUi.expiresAt")), "datetime-local")}
            </div>
            <div className="rule-actions">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-act="up"
                disabled={i === 0}
                onClick={(event) =>
                  press(event, { rule: i - 1, act: i === 1 ? "down" : "up" }, () =>
                    setDrafts(move(drafts, i, i - 1)),
                  )
                }
              >
                {t("vaultRulesUi.up", { n })}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-act="down"
                disabled={i === drafts.length - 1}
                onClick={(event) =>
                  press(event, { rule: i + 1, act: i === drafts.length - 2 ? "up" : "down" }, () =>
                    setDrafts(move(drafts, i, i + 1)),
                  )
                }
              >
                {t("vaultRulesUi.down", { n })}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-act="remove"
                onClick={(event) =>
                  press(
                    event,
                    drafts.length === 1
                      ? "add"
                      : { rule: Math.min(i, drafts.length - 2), act: "remove" },
                    () => setDrafts(drafts.filter((_, j) => j !== i)),
                  )
                }
              >
                {t("vaultRulesUi.remove", { n })}
              </Button>
            </div>
          </fieldset>
        );
      })}
      {notApplied.length > 0 && (
        <Note>
          <span>{t("vaultRulesUi.notApplied", { hosts: notApplied.join(", ") })}</span>
          <ActionButton type="button" variant="outline" onClick={() => signAgain()}>
            {t("vaultRulesUi.signAgain")}
          </ActionButton>
        </Note>
      )}
      <RulesPreview store={store} secretId={secret.id} />
      {error && (
        <p role="alert" className="text-status-error">
          {error}
        </p>
      )}
      <div className="rule-actions">
        <Button
          type="button"
          variant="outline"
          data-act="add"
          onClick={() => setDrafts([...drafts, newDraft(drafts)])}
        >
          {t("vaultRulesUi.add")}
        </Button>
        <ActionButton type="button" onClick={() => save()}>
          {t("vaultRulesUi.save")}
        </ActionButton>
        <Button type="button" variant="ghost" onClick={props.onClose}>
          {t("vaultRulesUi.cancel")}
        </Button>
      </div>
    </section>
  );
}
