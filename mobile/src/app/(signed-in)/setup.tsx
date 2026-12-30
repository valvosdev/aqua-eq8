import {
  errorText, spacing, useAuth, useControllerSetup, useGarden, useSnapshot,
  type DashboardSnapshot, type DashboardSource, type SetupField,
} from "@aqua-eq8/client";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { bluetoothFinder } from "../../bluetoothFinder";
import { Button } from "../../components/Button";
import { Failure } from "../../components/Failure";
import { Field } from "../../components/Field";
import { FormScreen } from "../../components/FormScreen";
import { Message } from "../../components/Message";
import { Text } from "../../components/Text";
import { useVisible } from "../../useVisible";

/** Connects a controller to the Wi-Fi and to this account, over Bluetooth. */
export default function SetupScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { session } = useAuth();
  const { source } = useGarden();
  const { snapshot, error, retry } = useSnapshot(source, useVisible());
  const [inPassword, setInPassword] = useState(false);
  const back = () => router.dismissTo("/dashboard");
  if (session && session.account.role !== "OWNER") return <Redirect href="/dashboard" />;
  return (
    <FormScreen showEnd={inPassword}>
      <Button kind="link" label={t("common.back")} onPress={back} />
      <Text size="xl" bold accessibilityRole="header">
        {t("setup.title")}
      </Text>
      {snapshot ? (
        <Steps source={source} device={snapshot.device} onPassword={setInPassword} onDone={back} />
      ) : error ? (
        <Message
          title={t("dashboard.failedTitle")}
          body={errorText(t, error)}
          action={{ label: t("connection.retry"), busy: false, run: retry }}
        />
      ) : (
        <Text color="textMuted">{t("dashboard.loading")}</Text>
      )}
    </FormScreen>
  );
}

interface StepsProps {
  source: DashboardSource;
  device: DashboardSnapshot["device"];
  /** Whether the Wi-Fi password, the last field, has the focus. */
  onPassword: (focused: boolean) => void;
  onDone: () => void;
}

function Steps({ source, device, onPassword, onDone }: StepsProps) {
  const { t } = useTranslation();
  const setup = useControllerSetup(source, source.finder ?? bluetoothFinder, device, t("setup.defaultName"));
  const { step, busy, networks, values } = setup;
  const field = (name: SetupField) => ({
    value: values[name],
    error: setup.problems[name] && errorText(t, setup.problems[name]),
    onChangeText: (value: string) => setup.change(name, value),
    autoCorrect: false,
    spellCheck: false,
  });

  if (step === "find") {
    return (
      <>
        {!setup.isNew && <Text>{t("setup.againIntro")}</Text>}
        <Text>{t("setup.findIntro")}</Text>
        {setup.found && setup.found.length > 1 && (
          <>
            <Text size="lg" bold accessibilityRole="header">
              {t("setup.choose")}
            </Text>
            {setup.found.map((name) => (
              <Button key={name} kind="secondary" wide label={name} onPress={() => setup.choose(name)} />
            ))}
          </>
        )}
        <Failure error={setup.failure} />
        <Button
          kind={setup.found?.length ? "link" : "primary"}
          label={busy ? t("setup.searching") : setup.found ? t("setup.searchAgain") : t("setup.search")}
          busy={busy}
          onPress={() => void setup.search()}
        />
      </>
    );
  }

  if (step === "pin") {
    return (
      <>
        <Text bold>{setup.controller}</Text>
        {setup.isNew && <Field label={t("setup.name")} autoComplete="off" {...field("name")} />}
        <Field
          label={t("setup.pin")}
          hint={t("setup.pinHint")}
          {...unsaved}
          keyboardType="number-pad"
          {...field("pin")}
          onSubmitEditing={() => void setup.submitPin()}
        />
        <Failure error={setup.failure} />
        <Button label={busy ? t("setup.connecting") : t("setup.connect")} busy={busy} onPress={() => void setup.submitPin()} />
        <Button kind="link" label={t("setup.otherController")} disabled={busy} onPress={setup.restart} />
      </>
    );
  }

  if (step === "wifi") {
    return (
      <>
        <Text size="lg" bold accessibilityRole="header">
          {t("setup.wifiTitle")}
        </Text>
        <Text>{t("setup.wifiIntro")}</Text>
        {networks.map(({ name, isOpen }) => (
          <Button
            key={name}
            kind="secondary"
            wide
            selected={name === values.wifiName}
            label={isOpen ? `${name} (${t("setup.open")})` : name}
            onPress={() => setup.change("wifiName", name)}
          />
        ))}
        <Button kind="link" label={t("setup.searchAgain")} disabled={busy} onPress={() => void setup.searchNetworks()} />
        <Field label={t("setup.wifiName")} autoCapitalize="none" {...unsaved} {...field("wifiName")} />
        <Field
          label={t("setup.wifiPassword")}
          password
          autoCapitalize="none"
          {...unsaved}
          {...field("wifiPassword")}
          onFocus={() => onPassword(true)}
          onBlur={() => onPassword(false)}
          returnKeyType="go"
          onSubmitEditing={() => void setup.submitWifi()}
        />
        <Text size="sm" color="textMuted">
          {t("setup.privacy")}
        </Text>
        <Failure error={setup.failure} />
        <Button label={busy ? t("setup.joining") : t("setup.join")} busy={busy} onPress={() => void setup.submitWifi()} />
      </>
    );
  }

  const text = { waiting: ["waitingTitle", "waiting"], silent: ["silentTitle", "silent"], done: ["doneTitle", "done"] } as const;
  const [title, body] = text[step];
  return (
    <>
      <View accessible accessibilityLiveRegion="polite" style={styles.status}>
        <Text size="lg" bold>
          {t(`setup.${title}`)}
        </Text>
        <Text>{t(`setup.${body}`)}</Text>
      </View>
      {step === "waiting" && <ActivityIndicator />}
      {step === "silent" && <Button label={t("setup.again")} onPress={setup.restart} />}
      {step === "done" && <Button label={t("setup.show")} onPress={onDone} />}
    </>
  );
}

/** Keeps the phone from offering to save what is typed. iOS asks to save any password field that isn't a one-time code. */
const unsaved = { autoComplete: "off", textContentType: "oneTimeCode", importantForAutofill: "noExcludeDescendants" } as const;

const styles = StyleSheet.create({ status: { gap: spacing.sm } });
