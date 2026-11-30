import { useId, useSyncExternalStore } from "react";
import type { T } from "@/i18n/index.ts";
import type { AppStore } from "@/lib/app-store.ts";
import { InlineNotice } from "@/shared/feedback/index.ts";
import { Panel } from "@/shared/layout/index.ts";
import { check } from "./appearance-section.tsx";
import type { Settings as SettingsState } from "./index.ts";

/** The Window block: close to the tray, start with Windows, the setup checklist and, in a group of its own at the end, the preview features (Teleport). */
export function WindowSection(
  props: Readonly<{
    store: AppStore;
    settings: SettingsState;
    t: T;
    onCloseToTray(enabled: boolean): void;
    onAutostart(enabled: boolean): void;
  }>,
) {
  const { store, settings, t, onCloseToTray, onAutostart } = props;
  const autostartHint = useId();
  const setupHidden = useSyncExternalStore(store.setup.subscribe, () => store.setup.hidden);
  return (
    <Panel title={t("prefs.window")}>
      {settings.windowProblem && <InlineNotice tone="error">{settings.windowProblem}</InlineNotice>}
      <label className={check}>
        <input
          type="checkbox"
          className="hit-control"
          checked={settings.closeToTray}
          onChange={(e) => onCloseToTray(e.target.checked)}
        />
        {t("prefs.closeToTray")}
      </label>
      <label className={check}>
        <input
          type="checkbox"
          className="hit-control"
          checked={settings.autostart}
          disabled={!settings.autostartSupported}
          aria-describedby={settings.autostartSupported ? undefined : autostartHint}
          onChange={(e) => onAutostart(e.target.checked)}
        />
        {t("prefs.autostart")}
      </label>
      {!settings.autostartSupported && (
        <small id={autostartHint} className="setting-hint">
          {t("prefs.unavailable")}
        </small>
      )}
      <label className={check}>
        <input
          type="checkbox"
          className="hit-control"
          checked={!setupHidden}
          onChange={(e) => store.setup.setHidden(!e.target.checked)}
        />
        {t("setup.restore")}
      </label>
      <fieldset className="setting-group">
        <legend className="font-medium text-sm">{t("prefs.previewGroup")}</legend>
        <label className={check}>
          <input
            type="checkbox"
            className="hit-control"
            checked={settings.teleportPreview}
            onChange={(e) => store.settings.setTeleportPreview(e.target.checked)}
          />
          {t("teleportUi.preview")}
        </label>
      </fieldset>
    </Panel>
  );
}
