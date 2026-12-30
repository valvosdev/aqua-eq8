import { useState } from "react";
import type { Api } from "../api/client";
import { ApiError } from "../api/error";
import { register, type SignUpInput } from "../api/registration";
import type { ErrorCode } from "../i18n/errorText";
import { useAuth } from "../session/AuthContext";
import { checkEmail, checkName, checkPassword } from "../validation/credentials";
import { useOneAtATime } from "./useOneAtATime";

export type SignUpField = keyof SignUpInput;

/** Seconds between two codes. The API itself only limits codes per hour. */
export const RESEND_WAIT_SECONDS = 60;

const FIELDS: SignUpField[] = ["name", "email", "password"];

/** The field to which an error of the API belongs. */
const FIELD_OF: Partial<Record<string, SignUpField>> = {
  invalid_name: "name",
  invalid_email: "email",
  email_taken: "email",
  password_too_short: "password",
  password_too_long: "password",
  password_is_email: "password",
};

function check(field: SignUpField, values: SignUpInput): ErrorCode | undefined {
  if (field === "name") return checkName(values.name);
  if (field === "email") return checkEmail(values.email);
  return checkPassword(values.password, values.email);
}

/** What the sign-up screen does, on mobile and web. */
export function useSignUp(api: Api) {
  const { pending, startSignUp } = useAuth();
  // Coming back from the code screen to correct the address, only the password is typed again.
  const [values, setValues] = useState<SignUpInput>({ name: pending?.name ?? "", email: pending?.email ?? "", password: "" });
  const [problems, setProblems] = useState<Partial<Record<SignUpField, ErrorCode>>>({});
  const [failure, setFailure] = useState<unknown>();
  const { busy, run } = useOneAtATime();

  function change(field: SignUpField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setProblems((current) => ({
      ...current,
      [field]: undefined,
      ...(field === "email" && current.password === "password_is_email" ? { password: undefined } : {}),
    }));
  }

  /** On leaving a field. It keeps an answer of the API, such as `email_taken`, until the field changes. */
  function leave(field: SignUpField) {
    setProblems((current) => ({ ...current, [field]: check(field, values) ?? current[field] }));
  }

  /** `sent`, or the field that needs attention. */
  function submit(): Promise<"sent" | SignUpField | undefined> {
    return run(async () => {
      setFailure(undefined);
      const found = Object.fromEntries(FIELDS.map((field) => [field, check(field, values)]));
      setProblems(found);
      const first = FIELDS.find((field) => found[field]);
      if (first) return first;
      try {
        const registration = await register(api, values);
        startSignUp({
          ...registration,
          name: values.name,
          resendAt: registration.codeSent ? Date.now() + RESEND_WAIT_SECONDS * 1000 : 0,
        });
        return "sent";
      } catch (error) {
        const field = error instanceof ApiError ? FIELD_OF[error.code] : undefined;
        if (field) setProblems({ [field]: (error as ApiError).code as ErrorCode });
        else setFailure(error);
        return field;
      }
    });
  }

  return { values, problems, failure, busy, change, leave, submit };
}
