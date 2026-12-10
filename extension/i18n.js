import korean from "./_locales/ko/messages.json" with { type: "json" };

export const locale = globalThis.chrome?.i18n?.getUILanguage() ?? "ko";

export function t(key, ...values) {
  if (globalThis.chrome?.i18n) return chrome.i18n.getMessage(key, values.map(String));
  const entry = korean[key];
  return entry?.message.replace(/\$([A-Z]+)\$/g, (_, placeholder) => {
    const index = Number(entry.placeholders[placeholder.toLowerCase()].content.slice(1)) - 1;
    return String(values[index] ?? "");
  }) ?? "";
}
