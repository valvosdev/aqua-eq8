import type { Api } from "./client";

/** Who is signed in, to which account, and the tokens for it. */
export interface Session {
  accessToken: string;
  /** Mobile only. The web app's is in a cookie that scripts can't read. */
  refreshToken?: string;
  expiresInSeconds: number;
  user: { id: string; name: string; email: string };
  account: { id: string; name: string; role: string };
}

interface SessionBody {
  access_token: string;
  refresh_token?: string;
  expires_in_seconds: number;
  user: Session["user"];
  account: Session["account"];
}

export function toSession(r: SessionBody): Session {
  return {
    accessToken: r.access_token,
    refreshToken: r.refresh_token,
    expiresInSeconds: r.expires_in_seconds,
    user: r.user,
    account: r.account,
  };
}

export async function login(api: Api, email: string, password: string): Promise<Session> {
  return toSession(await api.post("/api/v1/auth/login", { email, password }));
}

/** The browser adds the cookie by itself; others send the token. */
const tokenBody = (api: Api, refreshToken: string) => (api.client === "web" ? {} : { refresh_token: refreshToken });

/** Replaces the refresh token. */
export async function refreshSession(api: Api, refreshToken: string): Promise<Session> {
  return toSession(await api.post("/api/v1/auth/refresh", tokenBody(api, refreshToken)));
}

export async function logout(api: Api, refreshToken: string): Promise<void> {
  await api.post("/api/v1/auth/logout", tokenBody(api, refreshToken));
}
