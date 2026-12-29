import { errorText, useSignUp, type SignUpField } from "@aqua-eq8/client";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TextInputInstance } from "react-native";
import { api } from "../api";
import { Button } from "../components/Button";
import { Failure } from "../components/Failure";
import { Field, newPasswordAutoComplete } from "../components/Field";
import { FormScreen } from "../components/FormScreen";
import { Text } from "../components/Text";

export default function SignUpScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const form = useSignUp(api);
  const [inPassword, setInPassword] = useState(false);
  const nameInput = useRef<TextInputInstance>(null);
  const emailInput = useRef<TextInputInstance>(null);
  const passwordInput = useRef<TextInputInstance>(null);

  async function submit() {
    const result = await form.submit();
    if (result === "sent") router.push("/confirm-email");
    else if (result) ({ name: nameInput, email: emailInput, password: passwordInput })[result].current?.focus();
  }

  const field = (name: SignUpField) => {
    const problem = form.problems[name];
    return {
      label: t(`fields.${name}`),
      value: form.values[name],
      error: problem && errorText(t, problem),
      onChangeText: (value: string) => form.change(name, value),
      onBlur: () => form.leave(name),
    };
  };

  return (
    <FormScreen showEnd={inPassword}>
      <Button kind="link" label={t("common.back")} onPress={() => router.dismissTo("/")} />
      <Text size="xl" bold accessibilityRole="header">
        {t("signUp.title")}
      </Text>
      <Field
        {...field("name")}
        ref={nameInput}
        autoComplete="name"
        autoCapitalize="words"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => emailInput.current?.focus()}
      />
      <Field
        {...field("email")}
        ref={emailInput}
        autoComplete="email"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordInput.current?.focus()}
      />
      {form.problems.email === "email_taken" && (
        <Button
          kind="link"
          label={t("signUp.reset")}
          onPress={() => router.push({ pathname: "/forgot-password", params: { email: form.values.email } })}
        />
      )}
      <Field
        {...field("password")}
        ref={passwordInput}
        onFocus={() => setInPassword(true)}
        onBlur={() => {
          setInPassword(false);
          form.leave("password");
        }}
        password
        hint={t("fields.passwordHint")}
        autoComplete={newPasswordAutoComplete}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="go"
        submitBehavior="submit"
        onSubmitEditing={() => void submit()}
      />
      <Failure error={form.failure} />
      <Button label={form.busy ? t("signUp.busy") : t("signUp.submit")} busy={form.busy} onPress={() => void submit()} />
      <Text>{t("signUp.haveAccount")}</Text>
      <Button
        kind="link"
        label={t("signUp.signIn")}
        onPress={() => router.dismissTo({ pathname: "/sign-in", params: { email: form.values.email } })}
      />
    </FormScreen>
  );
}
