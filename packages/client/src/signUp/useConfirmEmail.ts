import { useState } from "react";
import type { Api } from "../api/client";
import { ApiError } from "../api/error";
import { resendCode, verifyEmail } from "../api/registration";
import type { ErrorCode } from "../i18n/errorText";
import { useAuth, type PendingSignUp } from "../session/AuthContext";
import { checkCode, cleanCode } from "../validation/credentials";
import { useCountdown } from "./useCountdown";
import { useOneAtATime } from "./useOneAtATime";
import { RESEND_WAIT_SECONDS } from "./useSignUp";

const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : undefined);
/** Here a taken email means that this sign-up was confirmed already, for example when an answer got lost. */
const explain = (error: unknown) => (codeOf(error) === "email_taken" ? "already_confirmed" : error);

/** What the code screen does, on mobile and web. */
export function useConfirmEmail(api: Api, { verificationToken, resendAt }: PendingSignUp) {
  const { updateSignUp, signIn } = useAuth();
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<ErrorCode>();
  const [failure, setFailure] = useState<unknown>();
  const [resent, setResent] = useState(false);
  const { busy, run } = useOneAtATime();
  const { busy: resending, run: runResend } = useOneAtATime();
  const waitSeconds = useCountdown(resendAt);

  function change(input: string) {
    setCode(cleanCode(input));
    setProblem(undefined);
  }

  /** `confirmed`: the user is signed in. `refused`: the code needs attention. */
  function submit(): Promise<"confirmed" | "refused" | undefined> {
    return run(async () => {
      setFailure(undefined);
      const incomplete = checkCode(code);
      setProblem(incomplete);
      if (incomplete) return "refused";
      try {
        await signIn(await verifyEmail(api, verificationToken, code));
        return "confirmed";
      } catch (error) {
        const refusal = codeOf(error);
        if (refusal === "invalid_code" || refusal === "code_attempts_exceeded") {
          setProblem(refusal);
          return "refused";
        }
        setFailure(explain(error));
        return undefined;
      }
    });
  }

  function resend(): Promise<void> {
    return runResend(async () => {
      if (Date.now() < resendAt) return;
      setFailure(undefined);
      setResent(false);
      try {
        const { codeSent } = await resendCode(api, verificationToken);
        setCode("");
        setProblem(undefined);
        setResent(codeSent);
        updateSignUp(verificationToken, { codeSent, resendAt: codeSent ? Date.now() + RESEND_WAIT_SECONDS * 1000 : 0 });
      } catch (error) {
        setFailure(explain(error));
        const wait = error instanceof ApiError ? error.retryAfterSeconds : undefined;
        if (wait) updateSignUp(verificationToken, { resendAt: Date.now() + wait * 1000 });
      }
    });
  }

  /** The way on is to sign in. */
  const alreadyConfirmed = failure === "already_confirmed";

  return { code, alreadyConfirmed, problem, failure, resent, busy, resending, waitSeconds, change, submit, resend };
}
