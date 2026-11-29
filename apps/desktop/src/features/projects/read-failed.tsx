import { useEffect, useRef, useState } from "react";
import { ActionButton, InlineNotice } from "@/shared/feedback/index.ts";
import { Inline, Stack } from "@/shared/layout/index.ts";
import type { AppStore } from "../../lib/app-store.ts";

/**
 * The host refused to list its projects: said in place of the loading state, with a way to read again.
 * Try again removes its own button when the list loads: the focus then goes to the page title. When
 * the read fails again the notice stays and the focus is back on Try again.
 */
export function ReadFailed(props: Readonly<{ store: AppStore; onRetry(): Promise<unknown> }>) {
  const { t } = props.store.i18n;
  const button = useRef<HTMLButtonElement>(null);
  // The page title, kept from the moment the button holds the focus, for when the notice is gone.
  const title = useRef<HTMLElement | null>(null);
  const keepTitle = (from: HTMLElement) => {
    title.current =
      from.closest("[data-slot=page]")?.querySelector<HTMLElement>("[data-slot=page-title]") ??
      null;
  };
  const [finished, setFinished] = useState(0);
  useEffect(() => {
    if (finished === 0) return;
    // Only when the focus was lost with the busy button: a control the person moved to keeps it.
    const focus = document.activeElement;
    if (!focus || focus === document.body || focus === button.current) button.current?.focus();
  }, [finished]);
  useEffect(
    () => () => {
      // The notice left while its button held the focus (a press, or the host's return): the focus fell to the body, so the page title takes it.
      const focus = document.activeElement;
      if (title.current?.isConnected && (!focus || focus === document.body)) title.current.focus();
    },
    [],
  );
  return (
    <Stack gap={2}>
      <InlineNotice tone="error">{t("projectsUi.readFailed")}</InlineNotice>
      <Inline>
        <ActionButton
          ref={button}
          variant="outline"
          size="sm"
          onFocus={(event) => keepTitle(event.currentTarget)}
          onClick={(event) => {
            keepTitle(event.currentTarget);
            const read = props.onRetry();
            // Before the button's own busy state ends, so both land in one render: the button is enabled when it takes the focus.
            const done = () => setFinished((n) => n + 1);
            read.then(done, done);
            return read;
          }}
        >
          {t("projectsUi.retry")}
        </ActionButton>
      </Inline>
    </Stack>
  );
}
