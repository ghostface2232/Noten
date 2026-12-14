import type { Locale } from "../hooks/useSettings";

const BASE_TITLES: Record<Locale, string> = {
  ko: "제목 없음",
  en: "Untitled",
};

/** Whether `name` is a placeholder title a new note gets, in either locale. */
export function isDefaultDocumentTitle(name: string): boolean {
  return Object.values(BASE_TITLES).some((base) => name === base || new RegExp(`^${base} \\d+$`).test(name));
}

export function getDefaultDocumentTitle(locale: Locale, existingNames?: string[]): string {
  const base = BASE_TITLES[locale];
  if (!existingNames || existingNames.length === 0) return base;

  const pattern = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?: (\\d+))?$`);
  let maxNum = 0;
  let baseExists = false;

  for (const name of existingNames) {
    const m = name.match(pattern);
    if (!m) continue;
    if (m[1]) {
      maxNum = Math.max(maxNum, parseInt(m[1], 10));
    } else {
      baseExists = true;
    }
  }

  if (!baseExists && maxNum === 0) return base;
  return `${base} ${Math.max(maxNum, baseExists ? 1 : 0) + 1}`;
}

/**
 * Fold one copy of a note's title pair onto another.
 *
 * `customName` only ever turns on for a note: a rename sets it together with
 * the manual title, and no user action clears it. A copy that has it off can
 * therefore never be newer than one that has it on, and letting it win would
 * roll the title back and re-arm the empty-note prunes, which read
 * `customName` and delete permanently. Every other combination defers to
 * `incoming`, so a later rename still wins.
 */
export function keepManualTitle<T extends { fileName: string; customName?: boolean }>(
  other: { fileName: string; customName?: boolean },
  incoming: T,
): T {
  if (!other.customName || incoming.customName) return incoming;
  return { ...incoming, fileName: other.fileName, customName: true };
}
