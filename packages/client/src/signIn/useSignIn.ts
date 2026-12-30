import { useState } from "react";
import type { Api } from "../api/client";
import { ApiError } from "../api/error";
import { login } from "../api/session";
import type { ErrorCode } from "../i18n/errorText";
import { useAuth } from "../session/AuthContext";
import { useCountdown } from "../signUp/useCountdown";
import { useOneAtATime } from "../signUp/useOneAtATime";
import { RESEND_WAIT_SECONDS } from "../signUp/useSignUp";
import { checkEmail, normalizeEmail } from "../validation/credentials";

export type SignInField = "email" | "password";

/** What the sign-in screen does, on mobile and web. */
export function useSignIn(api: Api, initialEmail = "") {
  const { signIn, startSignUp } = useAuth();
  const [values, setValues] = useState({ email: initialEmail, password: "" });
  const [problems, setProblems] = useState<Partial<Record<SignInField, ErrorCode>>>({});
  const [failure, setFailure] = useState<unknown>();
  const [lock, setLock] = useState({ email: "", until: 0 });
  const { busy, run } = useOneAtATime();
  const lockSeconds = useCountdown(lock.until);
  const email = normalizeEmail(values.email);
  /** A lock belongs to one account; another one can be tried meanwhile. */
  const lockedFor = lock.email === email ? lockSeconds : 0;

  function change(field: SignInField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setProblems((current) => ({ ...current, [field]: undefined }));
  }

  /** On leaving a field. An empty one is no problem yet: people look around before they sign in. */
  function leave(field: SignInField) {
    if (field === "email" && email) setProblems((current) => ({ ...current, email: checkEmail(email) }));
  }

  /** `signedIn`; `unverified`: a code was sent, go to the code screen; or the field that needs attention. */
  function submit(): Promise<"signedIn" | "unverified" | SignInField | undefined> {
    return run(async () => {
      if (lock.email === email && Date.now() < lock.until) return undefined;
      setFailure(undefined);
      const found = { email: checkEmail(email), password: values.password ? undefined : ("password_missing" as const) };
      setProblems(found);
      if (found.email) return "email";
      if (found.password) return "password";
      try {
        await signIn(await login(api, email, values.password));
        return "signedIn";
      } catch (error) {
        const wait = error instanceof ApiError ? error.retryAfterSeconds : undefined;
        const code = error instanceof ApiError ? error.code : undefined;
        if (code === "account_locked") {
          setLock({ email, until: Date.now() + (wait ?? 60) * 1000 });
          return undefined;
        }
        if (code === "email_unverified") {
          const { verification_token: verificationToken, code_sent } = (error as ApiError).details;
          const codeSent = code_sent === true;
          startSignUp({
            verificationToken: String(verificationToken),
            email,
            name: "",
            codeSent,
            resendAt: Date.now() + (wait ?? (codeSent ? RESEND_WAIT_SECONDS : 0)) * 1000,
          });
          return "unverified";
        }
        setFailure(error);
        return code === "invalid_credentials" ? "password" : undefined;
      }
    });
  }

  return { values, problems, failure, lockedFor, busy, change, leave, submit };
}
