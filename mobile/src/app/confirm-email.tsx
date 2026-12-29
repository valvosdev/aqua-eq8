import { errorText, fontSize, formatCountdown, useAuth, useConfirmEmail, type PendingSignUp } from "@aqua-eq8/client";
import { Redirect, useRouter } from "expo-router";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, type TextInputInstance } from "react-native";
import { api } from "../api";
import { Button } from "../components/Button";
import { Field } from "../components/Field";
import { FormScreen } from "../components/FormScreen";
import { Text } from "../components/Text";

export default function ConfirmEmailScreen() {
  const { pending } = useAuth();
  return pending ? <ConfirmEmail pending={pending} /> : <Redirect href="/sign-up" />;
}

function ConfirmEmail({ pending }: { pending: PendingSignUp }) {
  const { t } = useTranslation();
  const router = useRouter();
  const form = useConfirmEmail(api, pending);
  const input = useRef<TextInputInstance>(null);
  const waiting = form.waitSeconds > 0;

  async function submit() {
    // Once confirmed, the layout moves on.
    if ((await form.submit()) === "refused") input.current?.focus();
  }

  return (
    <FormScreen>
      <Text size="xl" bold accessibilityRole="header">
        {t("confirmEmail.title")}
      </Text>
      <Text accessibilityLiveRegion="polite">
        {form.resent ? `${t("confirmEmail.resent")} ` : ""}
        {t(pending.codeSent ? "confirmEmail.sentTo" : "confirmEmail.notSent", { email: pending.email })}
      </Text>
      <Field
        ref={input}
        label={t("fields.code")}
        hint={t("fields.codeHint")}
        value={form.code}
        error={form.problem && errorText(t, form.problem)}
        onChangeText={form.change}
        autoFocus
        autoComplete="one-time-code"
        keyboardType="number-pad"
        style={styles.code}
      />
      {form.failure !== undefined && (
        <Text color="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {errorText(t, form.failure)}
        </Text>
      )}
      {form.alreadyConfirmed && (
        <Button
          kind="link"
          label={t("confirmEmail.signIn")}
          onPress={() => router.dismissTo({ pathname: "/sign-in", params: { email: pending.email } })}
        />
      )}
      <Button label={form.busy ? t("confirmEmail.busy") : t("confirmEmail.submit")} busy={form.busy} onPress={() => void submit()} />
      <Button
        kind="secondary"
        label={waiting ? t("confirmEmail.resendIn", { time: formatCountdown(form.waitSeconds) }) : t("confirmEmail.resend")}
        busy={form.resending}
        disabled={waiting}
        onPress={() => void form.resend()}
      />
      <Button kind="link" label={t("confirmEmail.differentEmail")} onPress={() => router.dismissTo("/sign-up")} />
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  code: { fontSize: fontSize.xl, letterSpacing: 8, fontVariant: ["tabular-nums"] },
});
