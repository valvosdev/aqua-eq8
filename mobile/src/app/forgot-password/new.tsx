import { errorText, useForgotPassword } from "@aqua-eq8/client";
import { Redirect, useRouter } from "expo-router";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { TextInputInstance } from "react-native";
import { Button } from "../../components/Button";
import { Failure } from "../../components/Failure";
import { Field, newPasswordAutoComplete } from "../../components/Field";
import { FormScreen } from "../../components/FormScreen";
import { Text } from "../../components/Text";

export default function NewPasswordScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const flow = useForgotPassword();
  const input = useRef<TextInputInstance>(null);

  if (!flow.proven) return <Redirect href="/forgot-password" />;

  async function submit() {
    // Once saved, the user is signed in and the layout moves on.
    const result = await flow.save();
    if (result === "restart") router.dismissTo("/forgot-password");
    else if (result === "field") input.current?.focus();
  }

  return (
    <FormScreen>
      <Text size="xl" bold accessibilityRole="header">
        {t("newPassword.title")}
      </Text>
      <Text>{t("newPassword.intro")}</Text>
      <Field
        ref={input}
        label={t("fields.newPassword")}
        password
        hint={t("fields.passwordHint")}
        value={flow.values.password}
        error={flow.problems.password && errorText(t, flow.problems.password)}
        onChangeText={(value) => flow.change("password", value)}
        onBlur={() => flow.leave("password")}
        autoFocus
        autoComplete={newPasswordAutoComplete}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="go"
        submitBehavior="submit"
        onSubmitEditing={() => void submit()}
      />
      <Failure error={flow.failures.password} />
      <Button label={flow.busy ? t("newPassword.busy") : t("newPassword.submit")} busy={flow.busy} onPress={() => void submit()} />
    </FormScreen>
  );
}
