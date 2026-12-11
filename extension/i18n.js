const nativeI18n = globalThis.chrome?.i18n;
export const locale = nativeI18n?.getUILanguage() ?? "en";
let catalog = {};

export function useCatalog(messages) {
  catalog = messages;
}

export function t(key, ...values) {
  if (nativeI18n) return nativeI18n.getMessage(key, values.map(String));
  const entry = catalog[key];
  return entry?.message.replace(/\$([A-Z]+)\$/g, (_, placeholder) => {
    const index = Number(entry.placeholders[placeholder.toLowerCase()].content.slice(1)) - 1;
    return String(values[index] ?? "");
  }) ?? "";
}
