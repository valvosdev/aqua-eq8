import { errorText, useForgotPassword } from "@aqua-eq8/client";
import { useRouter } from "expo-router";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { TextInputInstance } from "react-native";
import { Button } from "../../components/Button";
import { Failure } from "../../components/Failure";
import { Field } from "../../components/Field";
import { FormScreen } from "../../components/FormScreen";
import { Text } from "../../components/Text";

export default function ForgotPasswordScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const flow = useForgotPassword();
  const input = useRef<TextInputInstance>(null);

  async function submit() {
    const result = await flow.sendCode();
    if (result === "next") router.push("/forgot-password/code");
    else if (result === "field") input.current?.focus();
  }

  return (
    <FormScreen>
      <Button kind="link" label={t("common.back")} onPress={() => router.dismissTo("/sign-in")} />
      <Text size="xl" bold accessibilityRole="header">
        {t("forgot.title")}
      </Text>
      <Text accessibilityLiveRegion="polite">{flow.tooSlow ? t("forgot.tooSlow") : t("forgot.intro")}</Text>
      <Field
        ref={input}
        label={t("fields.email")}
        value={flow.values.email}
        error={flow.problems.email && errorText(t, flow.problems.email)}
        onChangeText={(value) => flow.change("email", value)}
        onBlur={() => flow.leave("email")}
        autoComplete="email"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="send"
        submitBehavior="submit"
        onSubmitEditing={() => void submit()}
      />
      <Failure error={flow.failures.email} />
      <Button label={flow.busy ? t("forgot.busy") : t("forgot.submit")} busy={flow.busy} onPress={() => void submit()} />
    </FormScreen>
  );
}
