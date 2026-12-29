import type { Api } from "./client";

export interface SignUpInput {
  name: string;
  email: string;
  password: string;
}

export interface Registration {
  /** Stands for this sign-up when confirming it. Keep it out of addresses and logs. */
  verificationToken: string;
  /** As the API stored it. */
  email: string;
  /** False when the mail service failed. The sign-up stands, and another code can be asked for. */
  codeSent: boolean;
}

export interface Session {
  accessToken: string;
  /** Mobile only. The web app's is in a cookie that scripts can't read. */
  refreshToken?: string;
  expiresInSeconds: number;
  user: { id: string; name: string; email: string };
  account: { id: string; name: string; role: string };
}

export async function register(api: Api, input: SignUpInput): Promise<Registration> {
  const r = await api.post<{ verification_token: string; email: string; code_sent: boolean }>("/api/v1/auth/register", input);
  return { verificationToken: r.verification_token, email: r.email, codeSent: r.code_sent };
}

export async function verifyEmail(api: Api, verificationToken: string, code: string): Promise<Session> {
  const r = await api.post<{
    access_token: string;
    refresh_token?: string;
    expires_in_seconds: number;
    user: Session["user"];
    account: Session["account"];
  }>("/api/v1/auth/verify", { verification_token: verificationToken, code });
  return {
    accessToken: r.access_token,
    refreshToken: r.refresh_token,
    expiresInSeconds: r.expires_in_seconds,
    user: r.user,
    account: r.account,
  };
}

/** Sends a new code; the old one stops working. */
export async function resendCode(api: Api, verificationToken: string): Promise<{ codeSent: boolean }> {
  const r = await api.post<{ code_sent: boolean }>("/api/v1/auth/resend", { verification_token: verificationToken });
  return { codeSent: r.code_sent };
}
