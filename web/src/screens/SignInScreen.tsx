import { errorText, formatCountdown, useAuth, useSignIn } from "@aqua-eq8/client";
import { useRef, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router";
import { useApi } from "../api";
import { Field } from "../components/Field";

export function SignInScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { state } = useAuth();
  const form = useSignIn(useApi(), (useLocation().state as { email?: string } | null)?.email);
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const locked = form.lockedFor > 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await form.submit();
    // Once signed in, SignedOutOnly moves on.
    if (result === "unverified") void navigate("/confirm-email");
    else if (result === "email") emailInput.current?.focus();
    else if (result === "password") passwordInput.current?.focus();
  }

  return (
    <main className="page">
      <p className="brand">{t("app.name")}</p>
      <h1>{t("signIn.title")}</h1>
      {state.status === "signedOut" && state.because === "ended" && <p role="status">{t("signIn.sessionEnded")}</p>}
      <form className="form" noValidate onSubmit={(event) => void submit(event)}>
        <Field
          ref={emailInput}
          name="email"
          type="email"
          autoComplete="username"
          label={t("fields.email")}
          required
          value={form.values.email}
          error={form.problems.email && errorText(t, form.problems.email)}
          onChange={(event) => form.change("email", event.target.value)}
          onBlur={() => form.leave("email")}
        />
        <Field
          ref={passwordInput}
          name="password"
          type="password"
          autoComplete="current-password"
          label={t("fields.password")}
          required
          value={form.values.password}
          error={form.problems.password && errorText(t, form.problems.password)}
          onChange={(event) => form.change("password", event.target.value)}
        />
        {locked && (
          <div>
            <p role="alert" className="failure">
              {t("signIn.locked")}
            </p>
            <p className="tabular">{t("signIn.lockedFor", { time: formatCountdown(form.lockedFor) })}</p>
            <Link className="text-link" to="/forgot-password" state={{ email: form.values.email }}>
              {t("signIn.reset")}
            </Link>
          </div>
        )}
        {form.failure !== undefined && (
          <p role="alert" className="failure">
            {errorText(t, form.failure)}
          </p>
        )}
        <button className="button" aria-disabled={form.busy || locked}>
          {form.busy ? t("signIn.busy") : t("signIn.submit")}
        </button>
      </form>
      {form.lockedFor === 0 && (
        <Link className="text-link" to="/forgot-password" state={{ email: form.values.email }}>
          {t("signIn.forgot")}
        </Link>
      )}
      <p>
        {t("signIn.noAccount")}{" "}
        <Link className="text-link" to="/sign-up">
          {t("signIn.createAccount")}
        </Link>
      </p>
    </main>
  );
}
