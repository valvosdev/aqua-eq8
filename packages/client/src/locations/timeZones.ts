/** "America/New York" for "America/New_York". */
export const showTimeZone = (name: string) => name.replaceAll("_", " ");

/** The one this phone or browser uses, if the server knows it. Otherwise empty. */
export function ownTimeZone(names: string[]): string {
  const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return names.includes(own) ? own : "";
}

/** Time zones with all these words, such as "new york". Names that begin with the first word come first. */
export function findTimeZones(names: string[], search: string, limit = 6): string[] {
  const words = search.toLowerCase().split(/[\s_/,]+/).filter(Boolean);
  if (words.length === 0) return [];
  const city = (name: string) => name.toLowerCase().split("/").at(-1)!;
  const found = names.filter((name) => words.every((word) => name.toLowerCase().includes(word)));
  return found.sort((a, b) => Number(city(b).startsWith(words[0]!)) - Number(city(a).startsWith(words[0]!))).slice(0, limit);
}

/** For a menu: names by the part before the first "/". */
export function groupTimeZones(names: string[]): [region: string, names: string[]][] {
  const groups = new Map<string, string[]>();
  for (const name of names) {
    const region = name.split("/")[0]!;
    groups.set(region, [...(groups.get(region) ?? []), name]);
  }
  return [...groups];
}
