import { useEffect, useId, useRef, useState } from "react";
import { useT } from "@/i18n/context";
import type { AppStore } from "@/lib/app-store";
import { useStoreSlice, useStoreState } from "@/lib/use-store";
import { ActionButton } from "@/shared/feedback/action-button.tsx";
import { InlineNotice } from "@/shared/feedback/inline-notice.tsx";

const SELECT =
  "h-9 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The picker value of the host persona `id` ("dev" for the Developer) when the host has it, else
 * "none". A form shows it until the person picks something, so choosing "none" sticks.
 */
export function useSuggestedPersona(
  store: AppStore,
  hostId: string,
  id: string,
  idsOnly = false,
): string {
  const hosts = useStoreSlice(store, ["personas"]).personas[hostId];
  if (!hosts?.some((p) => p.id === id)) return "";
  return idsOnly ? id : `host:${id}`;
}

/**
 * Phase 20: which persona a session opens in. The value is `host:<id>` (the pack's, the host's or
 * a project's, resolved by the daemon) or `app:<id>` (the app's own, sent whole), "" for none.
 * `idsOnly` keeps to the host's, by plain id, for `flightdeckd claude --persona`.
 */
export function PersonaPicker(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    label: string;
    value: string;
    onChange(value: string): void;
    idsOnly?: boolean;
  }>,
) {
  const t = useT();
  const id = useId();
  const { store, hostId } = props;
  const state = useStoreState(store);
  // The host refused its list: said beside the select, with a way to ask again (#5131).
  // Kept with the host it came from, so another host's picker does not start refused.
  const [refusedHost, setRefusedHost] = useState<string | null>(null);
  const refused = refusedHost === hostId;
  const select = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    let current = true;
    void store.personas.load(hostId).then((read) => {
      if (current) setRefusedHost(read ? null : hostId);
    });
    return () => {
      current = false;
    };
  }, [store, hostId]);
  const retry = async () => {
    const pressed = document.activeElement;
    const read = await store.personas.load(hostId);
    setRefusedHost(read ? null : hostId);
    // The button leaves with the notice: the picker takes the focus, unless the person moved it on.
    const at = document.activeElement;
    if (read && (at === null || at === document.body || at === pressed)) {
      select.current?.focus();
    }
  };
  // The app's wait for the host's, so the list does not change under a choice.
  const hosts = state.personas[hostId];
  const apps = props.idsOnly || !hosts ? [] : store.personas.global.list();
  // A value no list holds any more (a persona removed since it was stored) stays the chosen one, by its id.
  const listed = new Set([
    "",
    ...(hosts ?? []).map((p) => (props.idsOnly ? p.id : `host:${p.id}`)),
    ...apps.map((p) => `app:${p.id}`),
  ]);
  const unlisted = hosts && !listed.has(props.value) ? props.value : null;
  return (
    <div className="flex flex-col gap-1 text-sm">
      <label htmlFor={`${id}-persona`}>{props.label}</label>
      <select
        ref={select}
        id={`${id}-persona`}
        className={SELECT}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      >
        <option value="">{t("personas.picker.none")}</option>
        {hosts?.map((p) => (
          <option key={p.id} value={props.idsOnly ? p.id : `host:${p.id}`}>
            {p.name}
          </option>
        ))}
        {apps.map((p) => (
          <option key={`app:${p.id}`} value={`app:${p.id}`}>
            {p.name}
          </option>
        ))}
        {unlisted !== null && (
          <option value={unlisted}>
            {t("personas.picker.unlisted", { id: unlisted.replace(/^(?:host|app):/, "") })}
          </option>
        )}
      </select>
      {refused && !hosts && (
        <>
          <InlineNotice tone="error">{t("personas.loadFailed")}</InlineNotice>
          <ActionButton variant="outline" size="sm" onClick={retry}>
            {t("personas.retry")}
          </ActionButton>
        </>
      )}
    </div>
  );
}
