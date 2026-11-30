import type { Card, WorkflowInfo } from "@flightdeck/protocol";
import { useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { useT } from "@/i18n/context";
import { ActionButton, InlineNotice } from "@/shared/feedback/index.ts";
import { focusLost } from "@/shared/hooks/index.ts";
import { Field, FieldRow, Inline, NativeSelect, Stack } from "@/shared/layout/index.ts";
import type { Key } from "../../i18n/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { type ChainNode, chainOf, pickable } from "./domain/deps.ts";

/** The blockers as an indented list: each with its column, and what it waits for in turn. */
function Chain(
  props: Readonly<{
    nodes: ChainNode[];
    waiting: ReadonlySet<string>;
    /** How deep in the chain: what a blocker waits for is marked with an arrow. */
    depth: number;
    /** `pressed` is the button that was pressed: the focus comes back to the page from it. */
    onRemove?: (id: string, pressed: HTMLElement) => void;
  }>,
) {
  const t = useT();
  return (
    <Stack as="ul" gap={1}>
      {props.nodes.map(({ card, children }) => (
        <li key={card.id}>
          <Stack gap={1}>
            <Inline gap={2} className="text-sm">
              {props.depth > 0 && <span aria-hidden="true">↳</span>}
              <span className="min-w-0 wrap-anywhere font-medium">{card.title}</span>
              <Badge variant="outline">{t(`kanban.columns.${card.column}` as Key)}</Badge>
              {card.prState && <Badge variant="outline">{t(`pr.${card.prState}` as Key)}</Badge>}
              {!props.waiting.has(card.id) && (
                <span className="text-muted-foreground text-xs">{t("deps.satisfied")}</span>
              )}
              {props.onRemove && (
                <ActionButton
                  variant="ghost"
                  size="sm"
                  onClick={(event) => props.onRemove?.(card.id, event.currentTarget)}
                  aria-label={t("deps.remove", { title: card.title })}
                >
                  ×
                </ActionButton>
              )}
            </Inline>
            {children.length > 0 && (
              <Chain nodes={children} waiting={props.waiting} depth={props.depth + 1} />
            )}
          </Stack>
        </li>
      ))}
    </Stack>
  );
}

/**
 * Phase 31: what a card waits for and what it holds up. The blockers with their chain, the
 * choice of what satisfies one, the auto-start, and the "unblocked" mark to dismiss.
 */
export function CardDeps(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    card: Card;
    /** The cards of the card's project. */
    cards: Card[];
    workflows: WorkflowInfo[];
  }>,
) {
  const t = useT();
  const { store, hostId, card, cards } = props;
  const update = (patch: Record<string, unknown>) =>
    store.hostCommand(hostId, "card.update", { cardId: card.id, ...patch });
  const picker = useRef<HTMLSelectElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // The card the panel shows now: a change that answers after another card opened is not this one's.
  const shown = useRef(card.id);
  shown.current = card.id;
  /**
   * Adds or removes a blocker. The pressed button goes off or leaves the page with the change, and
   * a disabled or removed button holds no focus (#5089): the picker takes it, or the heading when
   * the picker has nothing left to offer. A person who moved on meanwhile, or who never had the
   * focus on the button, keeps their place, and so does the card that opened in between.
   */
  const changeBlockers = async (
    patch: Record<string, unknown>,
    pickerLeft: number,
    pressed: HTMLElement,
  ) => {
    const cardId = card.id;
    if (!(await update(patch)) || shown.current !== cardId) return;
    if (document.activeElement !== pressed && !focusLost()) return;
    (pickerLeft > 0 ? picker.current : heading.current)?.focus();
  };
  const { nodes, more } = chainOf(cards, card);
  const offered = pickable(cards, card);
  const holding = cards.filter((other) => card.blocking.includes(other.id));
  // The blockers of the whole chain that are not satisfied: the rest read as done.
  const waiting = new Set(cards.flatMap((other) => other.waitingOn));
  const [choice, setChoice] = useState("");
  // A card no longer offered (just added as a blocker) leaves the picker on its placeholder.
  const picked = offered.some((other) => other.id === choice) ? choice : "";
  return (
    <Stack gap={3}>
      {card.unblockedAt && (
        <Inline gap={2}>
          <InlineNotice>{t("deps.unblockedNotice")}</InlineNotice>
          <ActionButton
            variant="outline"
            size="sm"
            onClick={() => store.hostCommand(hostId, "card.dismissUnblocked", { cardId: card.id })}
          >
            {t("deps.dismiss")}
          </ActionButton>
        </Inline>
      )}
      <section aria-label={t("deps.title")}>
        <Stack gap={2}>
          <h3 ref={heading} tabIndex={-1} className="font-medium text-sm">
            {t("deps.title")}
          </h3>
          {nodes.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("deps.none")}</p>
          ) : (
            <Chain
              nodes={nodes}
              waiting={waiting}
              depth={0}
              onRemove={(id, pressed) =>
                changeBlockers(
                  { blockedBy: card.blockedBy.filter((other) => other !== id) },
                  // The picker is off while it has nothing to offer, and the change enables it only later.
                  offered.length,
                  pressed,
                )
              }
            />
          )}
          {more > 0 && (
            <p className="text-muted-foreground text-xs">{t("deps.more", { count: more })}</p>
          )}
          {/* The button lines up with the select, under the label (issue #174). */}
          <FieldRow align="end">
            <Field label={t("deps.addLabel")}>
              {(control) => (
                <NativeSelect
                  {...control}
                  ref={picker}
                  inline
                  disabled={offered.length === 0}
                  value={picked}
                  onChange={(e) => setChoice(e.target.value)}
                >
                  <option value="">{t("deps.pick")}</option>
                  {offered.map((other) => (
                    <option key={other.id} value={other.id}>
                      {other.title}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <ActionButton
              variant="outline"
              disabled={!picked}
              disabledReason={t(offered.length === 0 ? "deps.noneToPick" : "deps.pickFirst")}
              onClick={(event) =>
                changeBlockers(
                  { blockedBy: [...card.blockedBy, picked] },
                  offered.length - 1,
                  event.currentTarget,
                )
              }
            >
              {t("deps.add")}
            </ActionButton>
          </FieldRow>
          <Inline gap={2}>
            <Field label={t("deps.whenLabel")}>
              {(control) => (
                <NativeSelect
                  {...control}
                  inline
                  value={card.unblockWhen}
                  onChange={(e) => update({ unblockWhen: e.target.value })}
                >
                  <option value="done">{t("deps.when.done")}</option>
                  <option value="merged">{t("deps.when.merged")}</option>
                </NativeSelect>
              )}
            </Field>
            <label className="text-sm">
              <Inline gap={2}>
                <input
                  type="checkbox"
                  checked={card.autoStart !== null}
                  onChange={(e) =>
                    update({ autoStart: e.target.checked ? { workflow: null } : null })
                  }
                />
                {t("deps.autoStart")}
              </Inline>
            </label>
            {card.autoStart && props.workflows.length > 0 && (
              <Field label={t("deps.workflowLabel")}>
                {(control) => (
                  <NativeSelect
                    {...control}
                    inline
                    value={card.autoStart?.workflow ?? ""}
                    onChange={(e) => update({ autoStart: { workflow: e.target.value || null } })}
                  >
                    <option value="">{t("deps.noWorkflow")}</option>
                    {props.workflows.map((w) => (
                      <option key={w.name} value={w.name}>
                        {w.name}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
            )}
          </Inline>
        </Stack>
      </section>
      {holding.length > 0 && (
        <section aria-label={t("deps.blockingTitle")}>
          <Stack gap={1}>
            <h3 className="font-medium text-sm">{t("deps.blockingTitle")}</h3>
            <Stack as="ul" gap={1} className="text-sm">
              {holding.map((other) => (
                <li key={other.id} className="min-w-0 wrap-anywhere">
                  {other.title}
                </li>
              ))}
            </Stack>
          </Stack>
        </section>
      )}
    </Stack>
  );
}
