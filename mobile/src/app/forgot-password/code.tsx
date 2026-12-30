import { errorText, fontSize, formatCountdown, useForgotPassword } from "@aqua-eq8/client";
import { Redirect, useRouter } from "expo-router";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, type TextInputInstance } from "react-native";
import { Button } from "../../components/Button";
import { Failure } from "../../components/Failure";
import { Field } from "../../components/Field";
import { FormScreen } from "../../components/FormScreen";
import { Text } from "../../components/Text";

export default function ResetCodeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const flow = useForgotPassword();
  const input = useRef<TextInputInstance>(null);
  const waiting = flow.waitSeconds > 0;

  if (!flow.sentTo) return <Redirect href="/forgot-password" />;

  async function submit() {
    const result = await flow.sendCodeBack();
    if (result === "next") router.push("/forgot-password/new");
    else if (result === "field") input.current?.focus();
  }

  return (
    <FormScreen>
      <Text size="xl" bold accessibilityRole="header">
        {t("resetCode.title")}
      </Text>
      <Text accessibilityLiveRegion="polite">
        {t(flow.sentAgain ? "resetCode.sentAgain" : "resetCode.sent", { email: flow.sentTo })}
      </Text>
      <Field
        ref={input}
        label={t("fields.code")}
        hint={t("fields.codeHint")}
        value={flow.values.code}
        error={flow.problems.code && errorText(t, flow.problems.code)}
        onChangeText={(value) => flow.change("code", value)}
        autoFocus
        autoComplete="one-time-code"
        keyboardType="number-pad"
        style={styles.code}
      />
      <Failure error={flow.failures.code} />
      <Button label={flow.busy ? t("resetCode.busy") : t("resetCode.submit")} busy={flow.busy} onPress={() => void submit()} />
      <Button
        kind="secondary"
        label={waiting ? t("confirmEmail.resendIn", { time: formatCountdown(flow.waitSeconds) }) : t("confirmEmail.resend")}
        busy={flow.resending}
        disabled={waiting}
        onPress={() => void flow.resend()}
      />
      <Button kind="link" label={t("confirmEmail.differentEmail")} onPress={() => router.dismissTo("/forgot-password")} />
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  code: { fontSize: fontSize.xl, letterSpacing: 8, fontVariant: ["tabular-nums"] },
});
