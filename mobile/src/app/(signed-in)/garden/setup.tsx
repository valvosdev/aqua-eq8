import {
  errorText, spacing, useAuth, useControllerSetup, useGarden, usePlaces, useSnapshot,
  type DashboardSnapshot, type DashboardSource, type Places, type SetupField,
} from "@aqua-eq8/client";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { bluetoothFinder } from "../../../bluetoothFinder";
import { Button } from "../../../components/Button";
import { Failure } from "../../../components/Failure";
import { Field } from "../../../components/Field";
import { TimeZoneField } from "../../../components/TimeZoneField";
import { FormScreen } from "../../../components/FormScreen";
import { Message } from "../../../components/Message";
import { Text } from "../../../components/Text";
import { useVisible } from "../../../useVisible";

/** Connects a controller to the Wi-Fi and to this account, over Bluetooth. */
export default function SetupScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { session } = useAuth();
  const { source } = useGarden();
  const visible = useVisible();
  const garden = useSnapshot(source, visible);
  const { snapshot } = garden;
  const { places, error: placesError, retry } = usePlaces(source, visible);
  const error = garden.error ?? placesError;
  const [inPassword, setInPassword] = useState(false);
  const back = () => router.dismissTo("/garden");
  if (session && session.account.role !== "OWNER") return <Redirect href="/garden" />;
  return (
    <FormScreen title={t("setup.title")} showEnd={inPassword}>
      <Button kind="link" label={t("common.back")} onPress={back} />
      {snapshot && places ? (
        <Steps source={source} device={snapshot.device} places={places} onPassword={setInPassword} onDone={back} />
      ) : error ? (
        <Message
          title={t("dashboard.failedTitle")}
          body={errorText(t, error)}
          action={{ label: t("connection.retry"), busy: false, run: () => (garden.error ? garden.retry() : retry()) }}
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
  places: Places;
  /** Whether the Wi-Fi password, the last field, has the focus. */
  onPassword: (focused: boolean) => void;
  onDone: () => void;
}

function Steps({ source, device, places, onPassword, onDone }: StepsProps) {
  const { t } = useTranslation();
  const setup = useControllerSetup(source, source.finder ?? bluetoothFinder, device, places, {
    name: t("setup.defaultName"), location: t("locations.defaultName"),
  });
  const { step, busy, networks, values } = setup;
  const field = (name: SetupField) => ({
    value: values[name],
    error: setup.problems[name] && errorText(t, setup.problems[name]),
    onChangeText: (value: string) => setup.change(name, value),
    autoCorrect: false,
    spellCheck: false,
  });

  if (step === "place") {
    const isNewPlace = values.location === "";
    return (
      <>
        <Text>{t("setup.placeIntro")}</Text>
        {setup.isNew && <Field label={t("setup.name")} autoComplete="off" {...field("name")} />}
        {places.locations.length > 0 && (
          <>
            <Text bold>{t("setup.where")}</Text>
            {[...places.locations, { id: "", name: t("setup.newLocation") }].map(({ id, name }) => (
              <Button key={id} kind="secondary" wide selected={id === values.location} label={name} onPress={() => setup.change("location", id)} />
            ))}
          </>
        )}
        {isNewPlace && (
          <>
            <Field label={t("setup.locationName")} hint={t("locations.nameHint")} autoComplete="off" {...field("locationName")} />
            <TimeZoneField
              value={values.timeZone}
              timeZones={places.timeZones}
              error={setup.problems.timeZone && errorText(t, setup.problems.timeZone)}
              onChange={(zone) => setup.change("timeZone", zone)}
            />
          </>
        )}
        <Button label={t("setup.next")} onPress={setup.submitPlace} />
      </>
    );
  }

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
