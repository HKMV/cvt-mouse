import { locale, localeSettings, signal } from "nsh";
import { addTranslations, t as translate } from "nsh/i18n";
import { messages } from "./messages";

export const languages = ["system", "zh-CN", "zh-TW", "en"] as const;
export type Language = typeof languages[number];
export type SupportedLocale = Exclude<Language, "system">;
export const languageNames = { "zh-CN": "简体中文", "zh-TW": "繁體中文", en: "English" };
export const preference = signal<Language>("system");
export const catalog = messages;
type Key = keyof typeof catalog;
type ParametersOf<S extends string> = S extends `${string}%{${infer Name}}${infer Rest}` ? Name | ParametersOf<Rest> : never;
type Args<K extends Key> = ParametersOf<typeof catalog[K][0]>;

// 单文件宿主只内嵌字节码，因此通过 nsh/i18n 注册同一份强类型词典。
const dictionaries: Record<SupportedLocale, Record<string, string>> = { "zh-CN": {}, "zh-TW": {}, en: {} };
for (const [key, [simplified, traditional, english]] of Object.entries(catalog)) {
  dictionaries["zh-CN"][key] = simplified;
  dictionaries["zh-TW"][key] = traditional;
  dictionaries.en[key] = english;
}
addTranslations(dictionaries);

export function resolveLanguage(tags: readonly string[]): SupportedLocale {
  for (const tag of tags) {
    const [lang, ...parts] = tag.toLowerCase().split(/[-_]/);
    if (lang === "en") return "en";
    if (lang !== "zh") continue;
    if (parts.includes("hans")) return "zh-CN";
    return parts.some((p) => ["hant", "tw", "hk", "mo", "cht"].includes(p)) ? "zh-TW" : "zh-CN";
  }
  return "en";
}

export function systemLocale(): SupportedLocale {
  const tags = localeSettings().languages;
  return resolveLanguage(tags.length ? tags : [locale()]);
}

export function currentLocale(): SupportedLocale {
  const chosen = preference();
  return chosen === "system" ? systemLocale() : chosen;
}

// 显式传入解析后的语言，手动选择不会覆盖系统语言列表，切回自动时可立刻恢复。
export function t<K extends Key>(key: K, ...args: [Args<K>] extends [never] ? [] : [Record<Args<K>, string | number>]): string {
  return translate<string>(key, { ...args[0], locale: currentLocale() });
}
