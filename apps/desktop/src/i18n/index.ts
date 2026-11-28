import type { Platform } from "../platform/types.ts";
import { en } from "./en.ts";
import { ptBR } from "./pt-BR.ts";
import { SIMPLE_RENAMES } from "./simple.ts";
import type { Dictionary, Key, Lang, Plural } from "./types.ts";

export type { Dictionary, Key, Lang } from "./types.ts";

export const LANGS: readonly Lang[] = ["pt-BR", "en"];

/** Where the choice is kept; the system's language when absent. */
export const LANG_KEY = "flightdeck.lang";

type Vars = Record<string, string | number>;
/** `lang` is the language the translator speaks, for the formats that are not in a dictionary. */
export type T = ((key: Key, vars?: Vars) => string) & { readonly lang: Lang };

/** The app's language for the system's: pt-BR for any pt-*, English for the rest. */
export function languageFor(system: string): Lang {
  return system.toLowerCase().startsWith("pt") ? "pt-BR" : "en";
}

const DICTIONARIES: Record<Lang, Dictionary> = { "pt-BR": ptBR, en };

/**
 * The entry at a dotted key (a string or a plural). A key the dictionary lacks (a daemon newer than
 * the app reports an id with no text yet) gives its last part, so a screen shows the raw id and never throws.
 */
function entry(dictionary: Dictionary, key: Key): string | Plural {
  let node: unknown = dictionary;
  const parts = key.split(".");
  for (const part of parts) node = (node as Record<string, unknown> | undefined)?.[part];
  const known =
    typeof node === "string" || (typeof node === "object" && node !== null && "other" in node);
  return known ? (node as string | Plural) : (parts.at(-1) as string);
}

/**
 * Whether a count takes the singular. CLDR puts 0 in pt's "one" category, but a Brazilian reader
 * expects "0 sessões ativas", so in pt-BR only exactly 1 is singular.
 */
function isSingular(rules: Intl.PluralRules, lang: Lang, n: number): boolean {
  return lang === "pt-BR" ? Math.abs(n) === 1 : rules.select(n) === "one";
}

/**
 * `t(key, vars)`: the text of `key` in `lang` with `{name}` replaced from `vars` (a missing one
 * stays visible). A plural picks its form from `vars.n` through Intl.PluralRules.
 */
export function translator(lang: Lang, mode: "full" | "simple" = "full"): T {
  const rules = new Intl.PluralRules(lang);
  const renames = mode === "simple" ? SIMPLE_RENAMES[lang] : {};
  const translate = (key: Key, vars: Vars = {}) => {
    const found = renames[key] ?? entry(DICTIONARIES[lang], key);
    let text: string;
    if (typeof found === "string") text = found;
    else text = isSingular(rules, lang, Number(vars.n ?? 0)) ? found.one : found.other;
    return text.replace(/\{(\w+)\}/g, (all, name: string) =>
      name in vars ? String(vars[name]) : all,
    );
  };
  return Object.assign(translate, { lang });
}

/** The language in use, its translator and the stored choice; `lang` on <html>. */
export class I18n {
  lang: Lang = "pt-BR";
  t: T = translator("pt-BR");
  private readonly listeners = new Set<() => void>();

  constructor(private readonly platform: Pick<Platform, "storage" | "systemLanguage">) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The stored choice, or the system's language. */
  start(): void {
    const stored = this.platform.storage.getItem(LANG_KEY) as Lang | null;
    const lang =
      stored && LANGS.includes(stored) ? stored : languageFor(this.platform.systemLanguage());
    this.show(lang);
  }

  /** Switches at once (no restart) and keeps the choice; a refused storage keeps it for this run only. */
  setLang(lang: Lang): void {
    this.show(lang);
    try {
      this.platform.storage.setItem(LANG_KEY, lang);
    } catch {
      // A refused storage: the language holds until the app closes.
    }
    for (const listener of this.listeners) listener();
  }

  private show(lang: Lang): void {
    this.lang = lang;
    this.t = translator(lang);
    if (typeof document !== "undefined") document.documentElement.lang = lang;
  }
}
