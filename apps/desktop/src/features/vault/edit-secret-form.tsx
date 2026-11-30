import { memo, useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/context";
import type { AppStore } from "@/lib/app-store";
import { useStoreSlice } from "@/lib/use-store";
import { Form, FormActions } from "@/shared/layout/index.ts";
import type { SecretMeta } from "./vault";

const EDITSECRETFORM_KEYS = ["hosts"] as const;

/** Edits what a secret is called and where it may go; the value is never loaded here. */
export const EditSecretForm = memo(function EditSecretForm(props: {
  store: AppStore;
  secret: SecretMeta;
  /** Told the name the secret was saved under, before the form closes. */
  onSaved(name: string): void;
  onClose(): void;
}) {
  const t = useT();
  const id = useId();
  const { store, secret } = props;
  const state = useStoreSlice(store, EDITSECRETFORM_KEYS);
  const [name, setName] = useState(secret.name);
  const [description, setDescription] = useState(secret.description);
  const [tags, setTags] = useState(secret.tags.join(", "));
  const [allowed, setAllowed] = useState(secret.allowedHosts);

  const toggle = (hostId: string, on: boolean) =>
    setAllowed((list) => (on ? [...list, hostId] : list.filter((h) => h !== hostId)));

  const save = () => {
    store.secrets.update(secret.id, {
      name: name.trim(),
      description,
      tags: tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      allowedHosts: allowed,
    });
    props.onSaved(name.trim());
    props.onClose();
  };

  return (
    <Form
      variant="panel"
      onSubmit={() => {
        if (name.trim() !== "") save();
      }}
    >
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor={`${id}-name`}>{t("vault.name")}</label>
        <Input id={`${id}-name`} value={name} onChange={(event) => setName(event.target.value)} />
      </div>
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor={`${id}-description`}>{t("vault.description")}</label>
        <Input
          id={`${id}-description`}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor={`${id}-tags`}>{t("vault.tags")}</label>
        <Input id={`${id}-tags`} value={tags} onChange={(event) => setTags(event.target.value)} />
      </div>
      {state.hosts.length > 0 && (
        <fieldset className="flex min-w-0 flex-col gap-2 text-sm">
          <legend>{t("vault.hostsLegend")}</legend>
          {state.hosts.map((host) => (
            <label key={host.id} className="flex items-center gap-2">
              <input
                className="shrink-0"
                type="checkbox"
                checked={allowed.includes(host.id)}
                onChange={(event) => toggle(host.id, event.target.checked)}
              />
              <span className="min-w-0 break-words">{host.name}</span>
            </label>
          ))}
          {/* Mounted empty and filled when the last host is unchecked, so it is announced. It warns; it does not block. */}
          <output className="text-muted-foreground empty:sr-only">
            {allowed.length === 0 ? t("vault.noHostWarning") : ""}
          </output>
        </fieldset>
      )}
      <FormActions
        submit={t("vault.editSave")}
        disabled={name.trim() === ""}
        disabledReason={t("vault.needName")}
        cancel={t("common.cancel")}
        onCancel={props.onClose}
      />
    </Form>
  );
});
