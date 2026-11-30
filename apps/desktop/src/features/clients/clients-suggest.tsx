import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { InlineNotice } from "@/shared/feedback/index.ts";
import { Inline, ListRow, Panel, Stack } from "@/shared/layout/index.ts";
import type { AppState, AppStore } from "../../lib/app-store.ts";
import { applySuggestion, suggestClients } from "./domain/client-suggest.ts";
import { UNASSIGNED } from "./domain/clients.ts";

/** What the screen says about the projects without a client: how many, a suggestion, the pins. */
export function ClientsSuggest(
  props: Readonly<{
    store: AppStore;
    state: Pick<AppState, "clientList" | "clientOverrides">;
  }>,
) {
  const { store, state } = props;
  const { t } = store.i18n;
  const [asked, setAsked] = useState(false);
  /** What the last accepted suggestion did: a polite line, not silence (#4344). */
  const [done, setDone] = useState<string | null>(null);
  const ask = useRef<HTMLButtonElement>(null);
  const scope = store.clientScope.get();
  const data = { clients: state.clientList, overrides: state.clientOverrides };
  const suggestions = suggestClients(scope.knownProjects, data);
  const unassigned = scope.knownProjects.filter((p) => scope.clientOf(p.key) === UNASSIGNED).length;
  const pinned = Object.entries(state.clientOverrides);
  const owner = (id: string | null) =>
    state.clientList.find((c) => c.id === id)?.name ?? t("clients.unassigned");

  return (
    <Stack gap={4}>
      {state.clientList.length > 0 && unassigned > 0 && (
        <p className="text-muted-foreground text-sm">
          {unassigned === 1
            ? t("clients.unassignedOne")
            : t("clients.unassignedMany", { count: unassigned })}
        </p>
      )}
      <Panel>
        <Inline gap={2}>
          <Button
            variant="outline"
            ref={ask}
            onClick={() => {
              setAsked(true);
              setDone(null);
            }}
          >
            {t("clients.suggestButton")}
          </Button>
        </Inline>
        {done && <InlineNotice tone="info">{done}</InlineNotice>}
        {asked && suggestions.length === 0 && !done && (
          <InlineNotice tone="info">{t("clients.suggestNothing")}</InlineNotice>
        )}
        {asked && suggestions.length > 0 && (
          <Stack as="ul" label={t("clients.suggestionsList")} gap={1}>
            {suggestions.map((s) => (
              <li key={s.pattern}>
                <ListRow
                  wrap
                  title={
                    s.projects.length === 1
                      ? t("clients.suggestionOne", { name: s.name, pattern: s.pattern })
                      : t("clients.suggestionMany", {
                          name: s.name,
                          pattern: s.pattern,
                          count: s.projects.length,
                        })
                  }
                  trailing={
                    <Button
                      size="sm"
                      className="wrap-button"
                      onClick={() => {
                        applySuggestion(store.clients, s);
                        setDone(
                          s.existingClientId
                            ? t("clients.suggestRuleAdded", {
                                pattern: s.pattern,
                                name: owner(s.existingClientId),
                              })
                            : t("clients.suggestCreated", { name: s.name, pattern: s.pattern }),
                        );
                        // The pressed button leaves with its suggestion: the one that asked takes the focus.
                        ask.current?.focus();
                      }}
                    >
                      {s.existingClientId
                        ? t("clients.suggestAddRule", { name: owner(s.existingClientId) })
                        : t("clients.suggestCreate", { name: s.name })}
                    </Button>
                  }
                />
              </li>
            ))}
          </Stack>
        )}
      </Panel>
      {pinned.length > 0 && (
        <Panel title={t("clients.pinnedTitle")}>
          <Stack as="ul" label={t("clients.pinnedTitle")} gap={1}>
            {pinned.map(([key, to]) => (
              <li key={key}>
                <ListRow
                  wrap
                  title={key}
                  meta={owner(to)}
                  trailing={
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t("clients.release", { project: key })}
                      onClick={() => store.clients.clearOverride(key)}
                    >
                      {t("clients.releaseShort")}
                    </Button>
                  }
                />
              </li>
            ))}
          </Stack>
        </Panel>
      )}
    </Stack>
  );
}
