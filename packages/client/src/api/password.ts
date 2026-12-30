import type { Api } from "./client";
import { toSession, type Session } from "./session";

/** Emails a code if the email has an account. The answer never says whether it has. */
export async function forgotPassword(api: Api, email: string): Promise<void> {
  await api.post("/api/v1/auth/password/forgot", { email });
}

/** Trades the code for a token to choose a new password with. */
export async function verifyResetCode(api: Api, email: string, code: string): Promise<string> {
  const r = await api.post<{ reset_token: string }>("/api/v1/auth/password/forgot/verify", { email, code });
  return r.reset_token;
}

/** Sets the password and signs in. All other sessions end. */
export async function resetPassword(api: Api, resetToken: string, password: string): Promise<Session> {
  return toSession(await api.post("/api/v1/auth/password/reset", { reset_token: resetToken, password }));
}
