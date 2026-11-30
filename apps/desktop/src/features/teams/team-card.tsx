import type { TeamInfo, TeamStatus } from "@flightdeck/protocol";
import { MoreHorizontal } from "lucide-react";
import { useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ActionButton, ConfirmDialog, InlineNotice } from "@/shared/feedback/index.ts";
import { focusLost } from "@/shared/hooks/index.ts";
import { Field, Form, FormActions, OpenedPanel } from "@/shared/layout/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { confirmCopy, memberPayload, type TeamConfirm } from "./domain/new-team.ts";
import { NewMember, type NewMemberChoices } from "./new-member.tsx";
import { TeamGoal } from "./team-goal.tsx";
import { TeamMemberRow } from "./team-member-row.tsx";
import { TeamOutcome } from "./team-outcome.tsx";
import { useModes } from "./use-modes.ts";
import { useTeamActions } from "./use-team-actions.ts";

/** One team with its members and its controls. */
export function Team(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    team: TeamInfo;
    status: TeamStatus | null;
    /** The team an alert opened. */
    focused: boolean;
    onChanged(team: TeamInfo): void;
    /** The team is gone from the list: the page says so, as this row goes with it. */
    onDeleted(text: string): void;
  }>,
) {
  const { store, hostId, team } = props;
  const { t } = store.i18n;
  const messageField = useRef<HTMLInputElement>(null);
  const { rowRef, text, setText, notice, removing, sendingNow, act, sendAll, runConfirmed } =
    useTeamActions({
      store,
      hostId,
      team,
      onChanged: props.onChanged,
      onDeleted: props.onDeleted,
    });
  const [adding, setAdding] = useState(false);
  /** A worker set to Bypass waits here for the person's yes. */
  const [bypassing, setBypassing] = useState<NewMemberChoices | null>(null);
  /** What the form held when the person pressed Add: kept until the host accepts, so a refusal does not lose it (#4617). */
  const [draft, setDraft] = useState<NewMemberChoices | null>(null);
  const modes = useModes(store, hostId);
  const [confirm, setConfirm] = useState<TeamConfirm | null>(null);
  const open = team.state !== "closed";
  const addMember = (member: NewMemberChoices) => {
    setAdding(false);
    setBypassing(null);
    setDraft(member);
    void act(
      store.hostRequest(hostId, "teams.update", {
        team: team.id,
        addMember: memberPayload(member),
      }),
      {
        text: t("teamsUi.done.added", { name: team.name }),
        focus: "add",
        // The form closed on the press: a refusal gives the focus to the button that opens it again (#4606).
        retry: "add",
      },
    ).then((done) => {
      // Only the draft this try set: a later try's choices stay while its own answer is awaited.
      if (done) setDraft((now) => (now === member ? null : now));
    });
  };
  const copy = confirm ? confirmCopy(confirm, team.name, t) : null;
  const reportOf = (name: string) =>
    props.status?.members.find((m) => m.name === name)?.lastReport ?? null;
  const rowClass = `flex flex-col gap-2 rounded-lg border bg-card p-3 text-sm focus-visible:outline-2 focus-visible:outline-ring${props.focused ? " ring-2 ring-ring" : ""}`;
  return (
    <li
      ref={rowRef}
      tabIndex={-1}
      aria-label={t("teamsUi.row", { name: team.name })}
      {...(props.focused ? { "aria-current": "true" as const } : {})}
      className={rowClass}
    >
      <div className="flex flex-wrap items-center gap-2">
        {/* A name with no spaces (a URL, a path) breaks inside the card (#4608). */}
        <strong className="min-w-0 wrap-anywhere">{team.name}</strong>
        <Badge variant="outline">{t(`teamsUi.states.${team.state}`)}</Badge>
        {team.pausedBy === "quota" && (
          <span className="text-status-needs-you text-xs">{t("teamsUi.pausedByQuota")}</span>
        )}
        {/* Only a closed team can be deleted, so the menu has nothing to offer an open one (#4021):
            Pause, Close and Add worker are in the footer. */}
        {!open && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                data-action="menu"
                aria-label={t("teamsUi.menu", { name: team.name })}
              >
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setConfirm({ kind: "delete" })}>
                {t("teamsUi.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <TeamGoal t={t} name={team.name} goal={team.goal} />
      {props.status?.outcome && <TeamOutcome t={t} outcome={props.status.outcome} />}
      <ul className="flex flex-col gap-1">
        {team.members.map((member) => (
          <TeamMemberRow
            key={member.name}
            store={store}
            hostId={hostId}
            projectId={team.projectId}
            member={member}
            report={reportOf(member.name)}
            open={open}
            removing={removing.has(member.name)}
            onPersona={(persona, label) =>
              act(
                store.hostRequest(hostId, "teams.update", {
                  team: team.id,
                  persona: { member: member.name, persona: persona.trim() || null },
                }),
                {
                  text: t("teamsUi.done.persona", { name: label }),
                  focus: { member: member.name },
                  retry: { member: member.name, control: "persona" },
                },
              )
            }
            onRemove={(label) => setConfirm({ kind: "remove", member: member.name, label })}
          />
        ))}
      </ul>
      {open && (
        <div data-slot="team-footer" className="team-footer">
          <div className="team-row">
            {team.state === "active" ? (
              <ActionButton
                key="pause"
                variant="outline"
                size="sm"
                data-action="pause"
                aria-label={t("teamsUi.pause", { name: team.name })}
                onClick={() =>
                  act(store.hostRequest(hostId, "teams.pause", { team: team.id }), {
                    text: t("teamsUi.done.paused", { name: team.name }),
                    focus: "resume",
                    retry: "pause",
                  })
                }
              >
                {t("teamsUi.pauseButton")}
              </ActionButton>
            ) : (
              <ActionButton
                key="resume"
                variant="outline"
                size="sm"
                data-action="resume"
                aria-label={t("teamsUi.resume", { name: team.name })}
                onClick={() =>
                  act(store.hostRequest(hostId, "teams.resume", { team: team.id }), {
                    text: t("teamsUi.done.resumed", { name: team.name }),
                    focus: "pause",
                    retry: "resume",
                  })
                }
              >
                {t("teamsUi.resumeButton")}
              </ActionButton>
            )}
            <Button
              variant="outline"
              size="sm"
              data-action="add"
              data-opener={`add-worker-${team.id}`}
              aria-label={t("teamsUi.addWorker", { name: team.name })}
              onClick={() => setAdding(true)}
            >
              {t("teamsUi.addWorkerButton")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-label={t("teamsUi.close", { name: team.name })}
              onClick={() => setConfirm({ kind: "close" })}
            >
              {t("teamsUi.closeButton")}
            </Button>
          </div>
          {adding && (
            <OpenedPanel opener={`add-worker-${team.id}`}>
              <NewMember
                store={store}
                hostId={hostId}
                team={team}
                initial={draft}
                onCancel={() => {
                  setAdding(false);
                  setDraft(null);
                }}
                onAdd={(member) => {
                  if (member.permission === "bypassPermissions") {
                    setBypassing(member);
                    return;
                  }
                  addMember(member);
                }}
              />
            </OpenedPanel>
          )}
          <Form
            variant="inline"
            onSubmit={() =>
              void sendAll().then((sent) => {
                // The text is gone, so Send turns off under the press: the person goes on typing.
                const at = document.activeElement;
                if (sent && (focusLost() || (at instanceof HTMLButtonElement && at.disabled)))
                  messageField.current?.focus();
              })
            }
          >
            <Field label={t("teamsUi.messageAll")}>
              {(control) => (
                <Input
                  {...control}
                  ref={messageField}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  className="h-8"
                />
              )}
            </Field>
            <FormActions submit={t("teamsUi.sendAll")} disabled={!text.trim()} busy={sendingNow} />
          </Form>
        </div>
      )}
      {/* In the card empty, so a result that fills it in is announced; a refusal is an alert of its own (#5449). */}
      <output data-slot="team-result" className="empty:sr-only">
        {notice && !notice.refused && (
          <InlineNotice tone="info" live={false}>
            {notice.text}
          </InlineNotice>
        )}
      </output>
      {notice?.refused && <InlineNotice tone="error">{notice.text}</InlineNotice>}
      {bypassing && (
        <ConfirmDialog
          message={t("teamsUi.bypassMessage", { host: modes.name })}
          confirmLabel={t("teamsUi.bypassAddConfirm")}
          destructive
          onConfirm={() => addMember(bypassing)}
          onCancel={() => setBypassing(null)}
        />
      )}
      {confirm && copy && (
        <ConfirmDialog
          message={copy.message}
          confirmLabel={copy.label}
          destructive
          onConfirm={() => {
            setConfirm(null);
            void runConfirmed(confirm);
          }}
          onCancel={() => setConfirm(null)}
          // The menu item that opened Delete is gone with the menu: the focus goes to its button.
          onRestoreFocus={
            confirm.kind === "delete"
              ? () => rowRef.current?.querySelector<HTMLElement>('[data-action="menu"]')?.focus()
              : undefined
          }
        />
      )}
    </li>
  );
}
