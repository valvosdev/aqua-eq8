import { errorText, formatCountdown, useAuth, useConfirmEmail, type PendingSignUp } from "@aqua-eq8/client";
import { useEffect, useRef, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate } from "react-router";
import { useApi } from "../api";
import { BrandLine } from "../components/Brand";
import { Field } from "../components/Field";

export function ConfirmEmailScreen() {
  const { pending } = useAuth();
  if (!pending) return <Navigate to="/sign-up" replace />;
  return <ConfirmEmail pending={pending} />;
}

function ConfirmEmail({ pending }: { pending: PendingSignUp }) {
  const { t } = useTranslation();
  const form = useConfirmEmail(useApi(), pending);
  const input = useRef<HTMLInputElement>(null);
  const waiting = form.waitSeconds > 0;

  useEffect(() => input.current?.focus(), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if ((await form.submit()) === "refused") input.current?.focus();
  }

  return (
    <main className="page">
      <BrandLine />
      <h1>{t("confirmEmail.title")}</h1>
      <p className="break" role="status">
        {form.resent ? `${t("confirmEmail.resent")} ` : ""}
        {t(pending.codeSent ? "confirmEmail.sentTo" : "confirmEmail.notSent", { email: pending.email })}
      </p>
      <form className="form" noValidate onSubmit={(event) => void submit(event)}>
        <Field
          ref={input}
          name="code"
          label={t("fields.code")}
          hint={t("fields.codeHint")}
          className="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          value={form.code}
          error={form.problem && errorText(t, form.problem)}
          onChange={(event) => form.change(event.target.value)}
        />
        {form.failure !== undefined && (
          <p role="alert" className="failure">
            {errorText(t, form.failure)}
          </p>
        )}
        {form.alreadyConfirmed && (
          <Link className="text-link" to="/sign-in" state={{ email: pending.email }}>
            {t("confirmEmail.signIn")}
          </Link>
        )}
        <button className="button" aria-disabled={form.busy}>
          {form.busy ? t("confirmEmail.busy") : t("confirmEmail.submit")}
        </button>
      </form>
      <button
        type="button"
        className="button secondary"
        aria-disabled={waiting || form.resending}
        onClick={() => void form.resend()}
      >
        {waiting ? t("confirmEmail.resendIn", { time: formatCountdown(form.waitSeconds) }) : t("confirmEmail.resend")}
      </button>
      <Link className="text-link" to="/sign-up">
        {t("confirmEmail.differentEmail")}
      </Link>
    </main>
  );
}
