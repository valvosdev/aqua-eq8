import { errorText, useSignUp, type SignUpField } from "@aqua-eq8/client";
import { useRef, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { useApi } from "../api";
import { Field } from "../components/Field";

export function SignUpScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const form = useSignUp(useApi());
  const nameInput = useRef<HTMLInputElement>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await form.submit();
    if (result === "sent") void navigate("/confirm-email");
    else if (result) ({ name: nameInput, email: emailInput, password: passwordInput })[result].current?.focus();
  }

  const field = (name: SignUpField) => {
    const problem = form.problems[name];
    return {
      name,
      label: t(`fields.${name}`),
      value: form.values[name],
      error: problem && errorText(t, problem),
      required: true,
      onChange: (event: { target: { value: string } }) => form.change(name, event.target.value),
      onBlur: () => form.leave(name),
    };
  };

  return (
    <main className="page">
      <p className="brand">{t("app.name")}</p>
      <h1>{t("signUp.title")}</h1>
      <form className="form" noValidate onSubmit={(event) => void submit(event)}>
        <Field {...field("name")} ref={nameInput} autoComplete="name" />
        <Field {...field("email")} ref={emailInput} type="email" autoComplete="email" />
        {form.problems.email === "email_taken" && (
          <div className="actions">
            <Link className="text-link" to="/sign-in" state={{ email: form.values.email }}>
              {t("signUp.signIn")}
            </Link>
            <Link className="text-link" to="/forgot-password" state={{ email: form.values.email }}>
              {t("signUp.reset")}
            </Link>
          </div>
        )}
        <Field {...field("password")} ref={passwordInput} type="password" autoComplete="new-password" hint={t("fields.passwordHint")} />
        {form.failure !== undefined && (
          <p role="alert" className="failure">
            {errorText(t, form.failure)}
          </p>
        )}
        <button className="button" aria-disabled={form.busy}>
          {form.busy ? t("signUp.busy") : t("signUp.submit")}
        </button>
      </form>
      <p>
        {t("signUp.haveAccount")}{" "}
        <Link className="text-link" to="/sign-in" state={{ email: form.values.email }}>
          {t("signUp.signIn")}
        </Link>
      </p>
    </main>
  );
}
