import type { Api } from "./client";
import { toSession, type Session } from "./session";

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

export async function register(api: Api, input: SignUpInput): Promise<Registration> {
  const r = await api.post<{ verification_token: string; email: string; code_sent: boolean }>("/api/v1/auth/register", input);
  return { verificationToken: r.verification_token, email: r.email, codeSent: r.code_sent };
}

export async function verifyEmail(api: Api, verificationToken: string, code: string): Promise<Session> {
  return toSession(await api.post("/api/v1/auth/verify", { verification_token: verificationToken, code }));
}

/** Sends a new code; the old one stops working. */
export async function resendCode(api: Api, verificationToken: string): Promise<{ codeSent: boolean }> {
  const r = await api.post<{ code_sent: boolean }>("/api/v1/auth/resend", { verification_token: verificationToken });
  return { codeSent: r.code_sent };
}
