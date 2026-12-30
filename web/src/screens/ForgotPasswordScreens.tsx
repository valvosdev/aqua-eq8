import { errorText, ForgotPasswordFlow, formatCountdown, useForgotPassword } from "@aqua-eq8/client";
import { useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, Outlet, useLocation, useNavigate } from "react-router";
import { useApi } from "../api";
import { BrandLine } from "../components/Brand";
import { Field } from "../components/Field";

/** Holds what the three steps share, for as long as one of them is open. */
export function ForgotPasswordRoutes() {
  const email = (useLocation().state as { email?: string } | null)?.email;
  return (
    <ForgotPasswordFlow api={useApi()} initialEmail={email}>
      <Outlet />
    </ForgotPasswordFlow>
  );
}

interface StepProps {
  title: string;
  intro: string;
  failure: unknown;
  submitLabel: string;
  busyLabel: string;
  onSubmit: () => Promise<void>;
  field: ReactNode;
  children?: ReactNode;
}

function Step({ title, intro, failure, submitLabel, busyLabel, onSubmit, field, children }: StepProps) {
  const { t } = useTranslation();
  const { busy } = useForgotPassword();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void onSubmit();
  };
  return (
    <main className="page">
      <BrandLine />
      <h1>{title}</h1>
      <p className="break" role="status">
        {intro}
      </p>
      <form className="form" noValidate onSubmit={submit}>
        {field}
        {failure !== undefined && (
          <p role="alert" className="failure">
            {errorText(t, failure)}
          </p>
        )}
        <button className="button" aria-disabled={busy}>
          {busy ? busyLabel : submitLabel}
        </button>
      </form>
      {children}
    </main>
  );
}

export function ForgotPasswordScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const flow = useForgotPassword();
  const input = useRef<HTMLInputElement>(null);

  async function submit() {
    const result = await flow.sendCode();
    if (result === "next") void navigate("/forgot-password/code");
    else if (result === "field") input.current?.focus();
  }

  return (
    <Step
      title={t("forgot.title")}
      intro={flow.tooSlow ? t("forgot.tooSlow") : t("forgot.intro")}
      failure={flow.failures.email}
      submitLabel={t("forgot.submit")}
      busyLabel={t("forgot.busy")}
      onSubmit={submit}
      field={
        <Field
          ref={input}
          name="email"
          type="email"
          autoComplete="username"
          label={t("fields.email")}
          required
          value={flow.values.email}
          error={flow.problems.email && errorText(t, flow.problems.email)}
          onChange={(event) => flow.change("email", event.target.value)}
          onBlur={() => flow.leave("email")}
        />
      }
    >
      <Link className="text-link" to="/sign-in" state={{ email: flow.values.email }}>
        {t("forgot.backToSignIn")}
      </Link>
    </Step>
  );
}

export function ResetCodeScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const flow = useForgotPassword();
  const input = useRef<HTMLInputElement>(null);
  const waiting = flow.waitSeconds > 0;

  useEffect(() => input.current?.focus(), []);
  if (!flow.sentTo) return <Navigate to="/forgot-password" replace />;

  async function submit() {
    const result = await flow.sendCodeBack();
    if (result === "next") void navigate("/forgot-password/new");
    else if (result === "field") input.current?.focus();
  }

  return (
    <Step
      title={t("resetCode.title")}
      intro={t(flow.sentAgain ? "resetCode.sentAgain" : "resetCode.sent", { email: flow.sentTo })}
      failure={flow.failures.code}
      submitLabel={t("resetCode.submit")}
      busyLabel={t("resetCode.busy")}
      onSubmit={submit}
      field={
        <Field
          ref={input}
          name="code"
          label={t("fields.code")}
          hint={t("fields.codeHint")}
          className="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          value={flow.values.code}
          error={flow.problems.code && errorText(t, flow.problems.code)}
          onChange={(event) => flow.change("code", event.target.value)}
        />
      }
    >
      <button
        type="button"
        className="button secondary"
        aria-disabled={waiting || flow.resending}
        onClick={() => void flow.resend()}
      >
        {waiting ? t("confirmEmail.resendIn", { time: formatCountdown(flow.waitSeconds) }) : t("confirmEmail.resend")}
      </button>
      <Link className="text-link" to="/forgot-password">
        {t("confirmEmail.differentEmail")}
      </Link>
    </Step>
  );
}

export function NewPasswordScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const flow = useForgotPassword();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);
  if (!flow.proven) return <Navigate to="/forgot-password" replace />;

  async function submit() {
    // Once saved, the user is signed in and SignedOutOnly moves on.
    const result = await flow.save();
    if (result === "restart") void navigate("/forgot-password", { replace: true });
    else if (result === "field") input.current?.focus();
  }

  return (
    <Step
      title={t("newPassword.title")}
      intro={t("newPassword.intro")}
      failure={flow.failures.password}
      submitLabel={t("newPassword.submit")}
      busyLabel={t("newPassword.busy")}
      onSubmit={submit}
      field={
        <>
          {/* Tells a password manager whose password this is. */}
          <input type="email" name="email" autoComplete="username" value={flow.sentTo} readOnly hidden />
          <Field
            ref={input}
            name="password"
            type="password"
            autoComplete="new-password"
            label={t("fields.newPassword")}
            hint={t("fields.passwordHint")}
            required
            value={flow.values.password}
            error={flow.problems.password && errorText(t, flow.problems.password)}
            onChange={(event) => flow.change("password", event.target.value)}
            onBlur={() => flow.leave("password")}
          />
        </>
      }
    />
  );
}
