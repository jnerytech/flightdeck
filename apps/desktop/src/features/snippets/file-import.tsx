import { inSequence, type SnippetInput, SnippetModelError } from "@flightdeck/protocol";
import { useEffect, useId, useRef, useState } from "react";
import { useT } from "@/i18n/context";
import { refusalText } from "@/i18n/errors";
import type { AppStore } from "@/lib/app-store";
import { ActionButton } from "@/shared/feedback/index.ts";
import { focusLost } from "@/shared/hooks/index.ts";

const SELECT = "h-9 rounded-md border bg-transparent px-2";

/**
 * Phase 18: snippets from a YAML or JSON file. The host's daemon reads it (the app has no YAML
 * parser) with the versioned file's own rules, so a secret or a bad entry is left out with the
 * reason; nothing is saved until the person imports.
 */
export function FileImport(
  props: Readonly<{ store: AppStore; hostId: string; onImported(): void }>,
) {
  const t = useT();
  const id = useId();
  const { store, hostId } = props;
  const [found, setFound] = useState<{ snippets: SnippetInput[]; errors: string[] } | null>(null);
  const [target, setTarget] = useState<"host" | "global">("host");
  const [message, setMessage] = useState<string[]>([]);
  const fileField = useRef<HTMLInputElement>(null);
  /** The import just ended: its list and its button are gone, and the file field is what stays (#4889). */
  const importedNow = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the list leaving is the trigger
  useEffect(() => {
    if (!importedNow.current) return;
    importedNow.current = false;
    if (focusLost()) fileField.current?.focus();
  }, [found]);

  const read = async (file: File | undefined) => {
    if (!file) return;
    setMessage([]);
    // A file the host cannot read says why here, where the person is looking, not only in the banner.
    const parsed = await store.hostRequest(hostId, "snippets.parse", { text: await file.text() });
    if (parsed.ok) return setFound(parsed.data);
    setFound(null);
    setMessage([refusalText(parsed.code, parsed.message, t, parsed)]);
  };

  /** Saves one snippet where the person chose; the refusal in words, or null once it is saved. */
  const saveOne = async (snippet: NonNullable<typeof found>["snippets"][number]) => {
    if (target === "host") {
      const saved = await store.hostRequest(hostId, "snippets.save", { ...snippet, scope: "host" });
      return saved.ok ? null : refusalText(saved.code, saved.message, t, saved);
    }
    try {
      store.snippets.global.save(snippet);
      return null;
    } catch (error) {
      if (!(error instanceof SnippetModelError)) throw error;
      return refusalText(error.code, error.message, t, error);
    }
  };

  const importAll = async () => {
    if (!found) return;
    const failed: string[] = [];
    let done = 0;
    await inSequence(found.snippets, async (snippet) => {
      const refusal = await saveOne(snippet);
      if (refusal === null) done++;
      else failed.push(`${snippet.name}: ${refusal}`);
    });
    importedNow.current = true;
    setFound(null);
    setMessage([t("snippets.history.imported", { n: done }), ...failed]);
    props.onImported();
  };

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-file`}>{t("snippets.file.choose")}</label>
        <input
          ref={fileField}
          id={`${id}-file`}
          type="file"
          accept=".yaml,.yml,.json"
          onChange={(e) => void read(e.target.files?.[0])}
        />
      </div>
      {found && (
        <>
          <ul aria-label={t("snippets.file.found")} className="flex flex-col gap-1 font-mono">
            {found.snippets.map((s) => (
              <li key={s.name} className="break-words">
                {s.name}
              </li>
            ))}
          </ul>
          {found.errors.length > 0 && (
            <ul aria-label={t("snippets.file.errors")} className="list-disc pl-5 text-destructive">
              {found.errors.map((error) => (
                <li key={error} className="break-words">
                  {error}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-target`}>{t("snippets.file.target")}</label>
              <select
                id={`${id}-target`}
                className={SELECT}
                value={target}
                onChange={(e) => setTarget(e.target.value as "host" | "global")}
              >
                <option value="host">{t("snippets.history.toHost")}</option>
                <option value="global">{t("snippets.globals")}</option>
              </select>
            </div>
            <ActionButton disabled={found.snippets.length === 0} onClick={importAll}>
              {t("snippets.file.import")}
            </ActionButton>
          </div>
        </>
      )}
      {message.length > 0 && (
        <div // NOSONAR: holds flow content (paragraphs, a list or placeholders), which <output> may not
          role="status"
        >
          {message.map((line) => (
            <p key={line} className="break-words">
              {line}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
