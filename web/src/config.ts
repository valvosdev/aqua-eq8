export interface AppConfig {
  apiUrl: string;
}

/**
 * Reads /config.json when the app starts. It isn't part of the build, so one build serves every instance: whoever hosts it
 * only replaces that file.
 */
export async function loadConfig(): Promise<AppConfig> {
  const response = await fetch("/config.json", { cache: "no-store" });
  if (!response.ok) throw new Error(`config.json: HTTP ${response.status}`);
  const { apiUrl } = (await response.json()) as Partial<AppConfig>;
  if (typeof apiUrl !== "string" || !/^https?:\/\//.test(apiUrl)) throw new Error("config.json: apiUrl must be an http(s) address");
  return { apiUrl };
}
