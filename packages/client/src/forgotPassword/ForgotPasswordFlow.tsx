import { createContext, useContext, useState, type ReactNode } from "react";
import type { Api } from "../api/client";
import { ApiError } from "../api/error";
import { forgotPassword, resetPassword, verifyResetCode } from "../api/password";
import type { ErrorCode } from "../i18n/errorText";
import { useAuth } from "../session/AuthContext";
import { useCountdown } from "../signUp/useCountdown";
import { useOneAtATime } from "../signUp/useOneAtATime";
import { RESEND_WAIT_SECONDS } from "../signUp/useSignUp";
import { checkCode, checkEmail, checkPassword, cleanCode, normalizeEmail } from "../validation/credentials";

type Step = "email" | "code" | "password";

const PASSWORD_PROBLEMS = ["password_too_short", "password_too_long", "password_is_email"];

/** What the three steps share. It lives as long as the flow is open, so leaving it forgets the code and the token. */
function useFlow(api: Api, initialEmail: string) {
  const { signIn } = useAuth();
  const [values, setValues] = useState({ email: initialEmail, code: "", password: "" });
  const [problems, setProblems] = useState<Partial<Record<Step, ErrorCode>>>({});
  const [failures, setFailures] = useState<Partial<Record<Step, unknown>>>({});
  /** The last request for a code. */
  const [sent, setSent] = useState({ to: "", resendAt: 0, again: false });
  /** The right code and what it was traded for. The code itself is spent. */
  const [proof, setProof] = useState({ code: "", token: "" });
  const [tooSlow, setTooSlow] = useState(false);
  const { busy, run } = useOneAtATime();
  const { busy: resending, run: runResend } = useOneAtATime();
  const waitSeconds = useCountdown(sent.resendAt);

  const email = normalizeEmail(values.email);
  const problem = (step: Step, code: ErrorCode | undefined) => setProblems((current) => ({ ...current, [step]: code }));
  const failure = (step: Step, error: unknown) => setFailures((current) => ({ ...current, [step]: error }));

  function change(step: Step, value: string) {
    setValues((current) => ({ ...current, [step]: step === "code" ? cleanCode(value) : value }));
    problem(step, undefined);
  }

  /** On leaving a field. The code is only checked when it is sent. */
  function leave(step: "email" | "password") {
    if (values[step]) problem(step, step === "email" ? checkEmail(email) : checkPassword(values.password, email));
  }

  async function request(again: boolean) {
    await forgotPassword(api, email);
    setSent({ to: email, resendAt: Date.now() + RESEND_WAIT_SECONDS * 1000, again });
    setProof({ code: "", token: "" });
    setValues((current) => ({ ...current, code: "" }));
    problem("code", undefined);
    failure("code", undefined);
    setTooSlow(false);
  }

  /** Step 1. `next`, or `field` when the email needs attention. */
  function sendCode(): Promise<"next" | "field" | undefined> {
    return run(async () => {
      failure("email", undefined);
      const wrong = checkEmail(email);
      problem("email", wrong);
      if (wrong) return "field";
      // Gone back and forth within a minute: the code is on its way already.
      if (sent.to === email && Date.now() < sent.resendAt) return "next";
      try {
        await request(false);
        return "next";
      } catch (error) {
        failure("email", error);
        return undefined;
      }
    });
  }

  function resend(): Promise<void> {
    return runResend(async () => {
      if (Date.now() < sent.resendAt) return;
      failure("code", undefined);
      try {
        await request(true);
      } catch (error) {
        failure("code", error);
      }
    });
  }

  /** Step 2. */
  function sendCodeBack(): Promise<"next" | "field" | undefined> {
    return run(async () => {
      failure("code", undefined);
      const incomplete = checkCode(values.code);
      problem("code", incomplete);
      if (incomplete) return "field";
      if (proof.token && proof.code === values.code) return "next";
      try {
        setProof({ code: values.code, token: await verifyResetCode(api, sent.to, values.code) });
        return "next";
      } catch (error) {
        if (error instanceof ApiError && error.code === "invalid_code") {
          problem("code", "invalid_code");
          return "field";
        }
        failure("code", error);
        return undefined;
      }
    });
  }

  /** Step 3. Once saved, the user is signed in. `restart`: the token no longer works, back to step 1. */
  function save(): Promise<"saved" | "field" | "restart" | undefined> {
    return run(async () => {
      failure("password", undefined);
      const wrong = checkPassword(values.password, sent.to);
      problem("password", wrong);
      if (wrong) return "field";
      try {
        await signIn(await resetPassword(api, proof.token, values.password));
        return "saved";
      } catch (error) {
        const code = error instanceof ApiError ? error.code : "";
        if (code === "invalid_reset_token") {
          setSent({ to: "", resendAt: 0, again: false });
          setProof({ code: "", token: "" });
          setValues((current) => ({ ...current, code: "", password: "" }));
          setTooSlow(true);
          return "restart";
        }
        if (PASSWORD_PROBLEMS.includes(code)) {
          problem("password", code as ErrorCode);
          return "field";
        }
        failure("password", error);
        return undefined;
      }
    });
  }

  return {
    values, problems, failures, busy, resending, waitSeconds, tooSlow, change, leave, sendCode, resend, sendCodeBack, save,
    sentTo: sent.to,
    sentAgain: sent.again,
    /** Whether step 3 is open. */
    proven: proof.token !== "",
  };
}

const FlowContext = createContext<ReturnType<typeof useFlow> | null>(null);

export function ForgotPasswordFlow({ api, initialEmail = "", children }: { api: Api; initialEmail?: string; children: ReactNode }) {
  return <FlowContext value={useFlow(api, initialEmail)}>{children}</FlowContext>;
}

export function useForgotPassword() {
  const flow = useContext(FlowContext);
  if (!flow) throw new Error("useForgotPassword outside ForgotPasswordFlow");
  return flow;
}
