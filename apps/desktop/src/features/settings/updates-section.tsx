import { useState } from "react";
import type { T } from "@/i18n/index.ts";
import { ActionButton, InlineNotice } from "@/shared/feedback/index.ts";
import { Panel } from "@/shared/layout/index.ts";
import type { AppUpdateState } from "../appupdate/index.ts";
import { check } from "./appearance-section.tsx";
import type { Settings as SettingsState } from "./index.ts";

/** The Updates block: whether to be told of an update, whether to install it, and a check on demand. */
export function UpdatesSection(
  props: Readonly<{
    settings: SettingsState;
    appUpdate: AppUpdateState;
    t: T;
    onCheckUpdate(): Promise<void> | void;
    onNotifyUpdates(enabled: boolean): void;
    onAutoUpdate(enabled: boolean): void;
  }>,
) {
  const { settings, appUpdate, t } = props;
  // The answer of the last check goes while the next one runs, so an answer that ends the same way is said again.
  const [checking, setChecking] = useState(false);
  const checkNow = async () => {
    setChecking(true);
    try {
      await props.onCheckUpdate();
    } finally {
      setChecking(false);
    }
  };
  // A build that cannot update (the web one) says so, instead of dropping the section (#4438).
  if (!settings.updaterSupported) {
    return (
      <Panel title={t("prefs.updates")}>
        <p className="text-muted-foreground text-sm">{t("prefs.updatesUnsupported")}</p>
      </Panel>
    );
  }
  return (
    <Panel title={t("prefs.updates")}>
      <label className={check}>
        <input
          type="checkbox"
          className="hit-control"
          aria-label={t("prefs.notifyUpdates")}
          checked={settings.notifyUpdates}
          onChange={(e) => props.onNotifyUpdates(e.target.checked)}
        />
        {t("prefs.notifyUpdates")}
      </label>
      <label className={check}>
        <input
          type="checkbox"
          className="hit-control"
          aria-label={t("prefs.autoUpdate")}
          checked={settings.autoUpdate}
          onChange={(e) => props.onAutoUpdate(e.target.checked)}
        />
        {t("prefs.autoUpdate")}
      </label>
      <ActionButton variant="outline" className="self-start" onClick={checkNow}>
        {t("prefs.checkNow")}
      </ActionButton>
      {/* Always on the page, empty until there is an answer: a status region that is already there is announced when its text changes. */}
      <output className="block text-muted-foreground text-sm empty:sr-only">
        {appUpdate.upToDate && !checking && t("prefs.upToDate")}
      </output>
      {appUpdate.error && !checking && <InlineNotice tone="error">{appUpdate.error}</InlineNotice>}
    </Panel>
  );
}
