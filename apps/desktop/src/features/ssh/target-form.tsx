import type { SshAuth, SshTarget } from "@flightdeck/protocol";
import { memo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SecretPicker } from "@/features/vault/ui.ts";
import { useT } from "@/i18n/context";
import { refusalText } from "@/i18n/errors";
import type { AppStore } from "@/lib/app-store";
import { useStoreSlice } from "@/lib/use-store";
import { ActionButton, ConfirmDialog } from "@/shared/feedback/index.ts";
import { useBusy } from "@/shared/hooks/index.ts";
import {
  Field,
  Form,
  FormActions,
  NativeSelect,
  Stack,
  SwitchField,
} from "@/shared/layout/index.ts";
import {
  AUTH_KEY,
  AUTHS,
  forwardsProblem,
  hasAdvanced,
  MAX_FORWARDS,
  missingFields,
  secretRefOf,
  split,
  unsaved,
  validAlive,
  validPort,
} from "./domain/target-form.ts";

const TARGETFORM_KEYS = ["secrets", "hosts"] as const;

/** Creates or edits a ssh destino; only the reference to a secret is ever typed here. */
export const TargetForm = memo(function TargetForm(props: {
  store: AppStore;
  hostId: string;
  /** The destino being edited; `null` for a new one. */
  target: SshTarget | null;
  /** The other destinos, for the jump. */
  others: SshTarget[];
  onSaved(): void;
  onClose(): void;
}) {
  const t = useT();
  const { store, hostId, target } = props;
  const state = useStoreSlice(store, TARGETFORM_KEYS);
  const [name, setName] = useState(target?.name ?? "");
  const [host, setHost] = useState(target?.host ?? "");
  const [port, setPort] = useState(String(target?.port ?? 22));
  const [user, setUser] = useState(target?.user ?? "");
  const [auth, setAuth] = useState<SshAuth>(target?.auth ?? "agent");
  const [keyFile, setKeyFile] = useState(
    target?.auth === "key-file" ? (target.secretRef ?? "") : "",
  );
  const [secretId, setSecretId] = useState(
    target && (target.auth === "vault-key" || target.auth === "password")
      ? (target.secretRef ?? "")
      : "",
  );
  const [via, setVia] = useState(target?.viaHost ?? "");
  const [jump, setJump] = useState(target?.jump ?? "");
  const [tags, setTags] = useState((target?.tags ?? []).join(", "));
  const [alive, setAlive] = useState(String(target?.options.serverAliveInterval ?? ""));
  const [compression, setCompression] = useState(target?.options.compression ?? false);
  const [forwards, setForwards] = useState((target?.options.localForward ?? []).join("\n"));
  const [forwardAgent, setForwardAgent] = useState(target?.options.forwardAgent ?? false);
  const [askingAgent, setAskingAgent] = useState(false);
  const [forgetting, setForgetting] = useState(false);
  const [hostKey, setHostKey] = useState(target?.hostKey ?? null);
  const [testResult, setTestResult] = useState<string | null>(null);

  const saving = useBusy();
  const portBad = !validPort(port);
  const aliveBad = !validAlive(alive);
  const forwardsBad = forwardsProblem(forwards);
  const advancedBad = aliveBad || forwardsBad !== null;
  const [advancedOpen, setAdvancedOpen] = useState(hasAdvanced(target));
  const missing = missingFields({ name, host, user, auth, secretId });
  const ready = !portBad && !aliveBad && forwardsBad === null && missing.length === 0;
  const invalidReason =
    portBad || aliveBad || forwardsBad ? t("connections.form.fixFields") : undefined;
  const disabledReason =
    missing.length > 0
      ? t("connections.form.missing", {
          fields: missing.map((field) => t(`connections.form.${field}`)).join(", "),
        })
      : invalidReason;
  const tooManyForwards =
    forwardsBad?.kind === "many"
      ? t("connections.form.forwardsTooMany", { max: MAX_FORWARDS })
      : undefined;
  const forwardsError =
    forwardsBad?.kind === "line"
      ? t("connections.form.forwardInvalid", { line: forwardsBad.line })
      : tooManyForwards;

  const changed =
    target !== null &&
    unsaved(target, {
      name,
      host,
      port,
      user,
      auth,
      keyFile,
      secretId,
      via,
      jump,
      tags,
      alive,
      compression,
      forwards,
      forwardAgent,
    });

  const save = async () => {
    const interval = Number(alive);
    const options = {
      ...(interval > 0 ? { serverAliveInterval: interval } : {}),
      ...(compression ? { compression: true } : {}),
      ...(split(forwards, "\n").length > 0 ? { localForward: split(forwards, "\n") } : {}),
      ...(forwardAgent ? { forwardAgent: true } : {}),
    };
    const saved = await store.hostCommand(hostId, "ssh.save", {
      ...(target ? { id: target.id } : {}),
      name: name.trim(),
      host: host.trim(),
      port: Number(port),
      user: user.trim(),
      viaHost: via === "" ? null : via,
      auth,
      secretRef: secretRefOf(auth, keyFile, secretId),
      jump: jump === "" ? null : jump,
      options,
      tags: split(tags, ","),
      ...(forwardAgent ? { confirm: true } : {}),
    });
    if (saved) props.onSaved();
  };

  const forget = async () => {
    if (!target) return;
    const updated = await store.hostCommand(hostId, "ssh.hostkey.forget", { targetId: target.id });
    if (updated) setHostKey(null);
  };

  const test = async () => {
    if (!target) return;
    let privateKey: string | undefined;
    if (auth === "vault-key" && secretId) {
      const got = await store.vaultSecretFor(hostId, secretId, "ssh");
      if (!got.ok) return setTestResult(t(`vault.refused.${got.code}`));
      privateKey = got.value;
    }
    const result = await store.hostCommand(hostId, "ssh.test", {
      targetId: target.id,
      ...(privateKey ? { privateKey } : {}),
    });
    if (!result) return;
    setTestResult(
      result.ok
        ? t("connections.form.testOk")
        : refusalText("", result.error ?? "", t, { reason: result.reason, params: result.params }),
    );
  };

  return (
    <Form
      variant="panel"
      onSubmit={() => {
        if (ready) saving.run(save);
      }}
    >
      {
        <Field label={t("connections.form.name")} required>
          {(control) => (
            <Input
              {...control}
              autoFocus
              data-form-first
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
      }
      {
        <Field label={t("connections.form.host")} required>
          {(control) => (
            <Input {...control} value={host} onChange={(event) => setHost(event.target.value)} />
          )}
        </Field>
      }
      {
        <Field
          label={t("connections.form.port")}
          error={portBad ? t("connections.form.portInvalid") : undefined}
        >
          {(control) => (
            <Input
              {...control}
              value={port}
              inputMode="numeric"
              onChange={(event) => setPort(event.target.value)}
            />
          )}
        </Field>
      }
      {
        <Field label={t("connections.form.user")} required>
          {(control) => (
            <Input {...control} value={user} onChange={(event) => setUser(event.target.value)} />
          )}
        </Field>
      }
      {
        <Field label={t("connections.form.auth")}>
          {(control) => (
            <NativeSelect
              {...control}
              value={auth}
              onChange={(event) => setAuth(event.target.value as SshAuth)}
            >
              {AUTHS.map((option) => (
                <option key={option} value={option}>
                  {t(`connections.form.authOption.${AUTH_KEY[option as keyof typeof AUTH_KEY]}`)}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
      }
      {auth === "key-file" && (
        <Field label={t("connections.form.keyFile")} help={t("connections.form.keyFileHelp")}>
          {(control) => (
            <Input
              {...control}
              value={keyFile}
              onChange={(event) => setKeyFile(event.target.value)}
            />
          )}
        </Field>
      )}
      {auth === "vault-key" && (
        <SecretPicker
          label={t("connections.form.vaultKey")}
          required
          secrets={state.secrets}
          types={["ssh-key"]}
          value={secretId}
          onChange={setSecretId}
        />
      )}
      {auth === "password" && (
        <SecretPicker
          label={t("connections.form.vaultPassword")}
          secrets={state.secrets}
          types={["password"]}
          value={secretId}
          onChange={setSecretId}
        />
      )}
      {
        <Field label={t("connections.form.tags")}>
          {(control) => (
            <Input {...control} value={tags} onChange={(event) => setTags(event.target.value)} />
          )}
        </Field>
      }
      <details
        className="host-fold"
        open={advancedOpen || advancedBad}
        onToggle={(event) => {
          // A value in here that blocks Save is not left behind a closed summary.
          if (!event.currentTarget.open && advancedBad) event.currentTarget.open = true;
          setAdvancedOpen(event.currentTarget.open);
        }}
      >
        <summary>{t("connections.form.advanced")}</summary>
        <Stack gap={4}>
          {
            <Field label={t("connections.form.via")} help={t("connections.form.viaHelp")}>
              {(control) => (
                <NativeSelect
                  {...control}
                  value={via}
                  onChange={(event) => setVia(event.target.value)}
                >
                  <option value="">{t("connections.thisHost")}</option>
                  {state.hosts.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          }
          {
            <Field label={t("connections.form.jump")} help={t("connections.form.jumpHelp")}>
              {(control) => (
                <NativeSelect
                  {...control}
                  value={jump}
                  onChange={(event) => setJump(event.target.value)}
                >
                  <option value="">{t("connections.form.noJump")}</option>
                  {props.others.map((other) => (
                    <option key={other.id} value={other.id}>
                      {other.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          }
          {
            <Field
              label={t("connections.form.alive")}
              error={aliveBad ? t("connections.form.aliveInvalid") : undefined}
            >
              {(control) => (
                <Input
                  {...control}
                  value={alive}
                  inputMode="numeric"
                  onChange={(event) => setAlive(event.target.value)}
                />
              )}
            </Field>
          }
          <SwitchField checked={compression} onChange={setCompression}>
            {t("connections.form.compression")}
          </SwitchField>
          {
            <Field
              label={t("connections.form.forwards")}
              help={t("connections.form.forwardsHelp")}
              error={forwardsError}
            >
              {(control) => (
                <Textarea
                  {...control}
                  value={forwards}
                  onChange={(event) => setForwards(event.target.value)}
                />
              )}
            </Field>
          }
          <SwitchField
            checked={forwardAgent}
            onChange={(on) => {
              if (on) setAskingAgent(true);
              else setForwardAgent(false);
            }}
          >
            {t("connections.form.forwardAgent")}
          </SwitchField>
        </Stack>
      </details>
      {hostKey && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>{t("connections.form.hostKey")}</span>
          <code className="break-all">{hostKey}</code>
          <Button type="button" variant="outline" size="sm" onClick={() => setForgetting(true)}>
            {t("connections.form.forget")}
          </Button>
        </div>
      )}
      {testResult && !changed && <output className="block">{testResult}</output>}
      <FormActions
        submit={t("connections.form.save")}
        busy={saving.busy}
        disabled={!ready}
        disabledReason={disabledReason}
        cancel={t("common.cancel")}
        onCancel={props.onClose}
        extra={
          target && (
            <ActionButton
              type="button"
              variant="outline"
              disabled={changed}
              disabledReason={t("connections.form.saveToTest")}
              onClick={() => test()}
            >
              {t("connections.form.test")}
            </ActionButton>
          )
        }
      />
      {forgetting && (
        <ConfirmDialog
          message={t("connections.form.forgetMessage")}
          confirmLabel={t("connections.form.forgetConfirm")}
          destructive
          onConfirm={() => {
            setForgetting(false);
            void forget();
          }}
          onCancel={() => setForgetting(false)}
        />
      )}
      {askingAgent && (
        <ConfirmDialog
          message={t("connections.form.forwardAgentMessage")}
          confirmLabel={t("connections.form.forwardAgentConfirm")}
          onConfirm={() => {
            setForwardAgent(true);
            setAskingAgent(false);
          }}
          onCancel={() => setAskingAgent(false)}
        />
      )}
    </Form>
  );
});
