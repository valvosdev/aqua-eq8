import { errorText, formatCountdown, spacing, useAuth, useSignIn } from "@aqua-eq8/client";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View, type TextInputInstance } from "react-native";
import { api } from "../api";
import { Brand } from "../components/Brand";
import { Button } from "../components/Button";
import { Failure } from "../components/Failure";
import { Field, Fields } from "../components/Field";
import { FormScreen } from "../components/FormScreen";
import { Text } from "../components/Text";

export default function SignInScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { state } = useAuth();
  const { email } = useLocalSearchParams<{ email?: string }>();
  const form = useSignIn(api, email);
  const [inPassword, setInPassword] = useState(false);
  const emailInput = useRef<TextInputInstance>(null);
  const passwordInput = useRef<TextInputInstance>(null);
  const locked = form.lockedFor > 0;

  const forgot = () => router.push({ pathname: "/forgot-password", params: { email: form.values.email } });

  async function submit() {
    const result = await form.submit();
    // Once signed in, the layout moves on.
    if (result === "unverified") router.push("/confirm-email");
    else if (result === "email") emailInput.current?.focus();
    else if (result === "password") passwordInput.current?.focus();
  }

  return (
    <FormScreen showEnd={inPassword}>
      <Brand title={t("signIn.title")} />
      {state.status === "signedOut" && state.because === "ended" && <Text>{t("signIn.sessionEnded")}</Text>}
      <Fields>
        <Field
          ref={emailInput}
          label={t("fields.email")}
          value={form.values.email}
          error={form.problems.email && errorText(t, form.problems.email)}
          onChangeText={(value) => form.change("email", value)}
          onBlur={() => form.leave("email")}
          placeholder={t("fields.emailPlaceholder")}
          autoComplete="email"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordInput.current?.focus()}
        />
        <Field
          ref={passwordInput}
          label={t("fields.password")}
          password
          value={form.values.password}
          error={form.problems.password && errorText(t, form.problems.password)}
          onChangeText={(value) => form.change("password", value)}
          onFocus={() => setInPassword(true)}
          onBlur={() => setInPassword(false)}
          placeholder="••••••••"
          autoComplete="current-password"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          submitBehavior="submit"
          onSubmitEditing={() => void submit()}
          action={!locked && <Button kind="link" top label={t("signIn.forgot")} onPress={forgot} />}
        />
      </Fields>
      {locked && (
        <>
          <Text color="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {t("signIn.locked")}
          </Text>
          <Text>{t("signIn.lockedFor", { time: formatCountdown(form.lockedFor) })}</Text>
          <Button kind="link" label={t("signIn.reset")} onPress={forgot} />
        </>
      )}
      <Failure error={form.failure} />
      <Button
        label={form.busy ? t("signIn.busy") : t("signIn.submit")}
        busy={form.busy}
        disabled={locked}
        wide
        onPress={() => void submit()}
      />
      <View style={styles.other}>
        <Text color="textMuted">{t("signIn.noAccount")}</Text>
        <Button
          kind="link"
          label={t("signIn.createAccount")}
          onPress={() => router.push("/sign-up")}
        />
      </View>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  other: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", columnGap: spacing.sm },
});
