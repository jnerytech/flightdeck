import { Copy, ExternalLink, SquareTerminal } from "lucide-react";
import { useState } from "react";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { PersonaPicker } from "@/features/personas/ui.ts";
import { useT } from "@/i18n/context";
import { ActionButton, IconActionButton, useFocusReturn } from "@/shared/feedback/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { hasFeature } from "../../lib/version.ts";
import { useLiveElsewhereGuard } from "../sessions/ui.ts";
import type { TerminalTarget } from "./domain/terminal.ts";

/**
 * "Abrir no terminal" for a session, card or project: opens one on this machine, or copies the
 * command when the host is elsewhere; with the host's own terminals on (phase 14), "Claude aqui"
 * opens it in a tab of the app too. `name` tells several buttons apart in a list.
 */
export function TerminalButton(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    target: TerminalTarget;
    name?: string;
  }>,
) {
  const t = useT();
  const { store, hostId, target, name } = props;
  const launch = store.terminals.launch(hostId, target);
  const embedded = store.terminals.embedded(hostId);
  // The persona chosen, else the default of the client the folder belongs to (phase 29).
  const [picked, setPicked] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  // The popover has an anchor, not a trigger: Radix has nothing to give the focus back to (#5123).
  const focus = useFocusReturn();
  // A second `claude` on a session live in another terminal only after asking (#502, #1705).
  const { guarded, dialog } = useLiveElsewhereGuard(store, hostId, target.claudeSessionId);
  const persona = picked ?? store.clientScope.get().defaultPersona(hostId, target.cwd, true);
  const personas =
    embedded &&
    hasFeature(
      store.getState().hosts.find((h) => h.id === hostId)?.hostInfo?.features,
      "personas",
      false,
    );
  let label = "";
  if (launch?.kind === "spawn")
    label = name ? t("terminal.openNamed", { name }) : t("terminal.open");
  else if (launch) label = name ? t("terminal.copyNamed", { name }) : t("terminal.copy");
  const resume = target.claudeSessionId !== null;
  let here: string;
  if (resume) here = name ? t("claudeHere.resumeNamed", { name }) : t("claudeHere.resume");
  else here = name ? t("claudeHere.openNamed", { name }) : t("claudeHere.open");
  const open = () =>
    guarded(() => store.terminals.openClaude(hostId, target, persona || undefined));
  return (
    <>
      {/* Issue #177 (B10): with personas, the persona is asked for when the terminal is opened;
          the header no longer shows a select that reads like an action. */}
      {embedded && personas && (
        <Popover open={asking} onOpenChange={setAsking}>
          <PopoverAnchor asChild>
            <span className="hit-inline">
              <IconActionButton label={here} aria-haspopup="dialog" onClick={() => setAsking(true)}>
                <SquareTerminal aria-hidden="true" />
              </IconActionButton>
            </span>
          </PopoverAnchor>
          <PopoverContent
            aria-label={here}
            className="terminal-ask"
            onOpenAutoFocus={focus.remember}
            onCloseAutoFocus={focus.restore}
          >
            <PersonaPicker
              store={store}
              hostId={hostId}
              label={name ? t("personas.picker.hereNamed", { name }) : t("personas.picker.here")}
              value={persona}
              onChange={setPicked}
              idsOnly
            />
            <ActionButton
              onClick={async () => {
                setAsking(false);
                await open();
              }}
            >
              {t("claudeHere.start")}
            </ActionButton>
          </PopoverContent>
        </Popover>
      )}
      {embedded && !personas && (
        <IconActionButton label={here} onClick={() => open()}>
          <SquareTerminal aria-hidden="true" />
        </IconActionButton>
      )}
      {launch && (
        <IconActionButton
          label={label}
          onClick={() => guarded(() => store.terminals.openIn(hostId, target))}
        >
          {launch.kind === "spawn" ? (
            <ExternalLink aria-hidden="true" />
          ) : (
            <Copy aria-hidden="true" />
          )}
        </IconActionButton>
      )}
      {dialog}
    </>
  );
}
