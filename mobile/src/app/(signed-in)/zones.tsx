import { errorText, useAuth, useGarden, useSnapshot, useZoneNames, type DashboardSource, type Zone } from "@aqua-eq8/client";
import { Redirect, useRouter } from "expo-router";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { TextInputInstance } from "react-native";
import { Button } from "../../components/Button";
import { Failure } from "../../components/Failure";
import { Field } from "../../components/Field";
import { FormScreen } from "../../components/FormScreen";
import { Message } from "../../components/Message";
import { Text } from "../../components/Text";
import { useVisible } from "../../useVisible";

/** The names of all zones. */
export default function ZoneNamesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { session } = useAuth();
  const { source } = useGarden();
  const { snapshot, error, retry } = useSnapshot(source, useVisible());
  const back = () => router.dismissTo("/dashboard");
  if (session?.account.role === "VIEWER" || (snapshot && !snapshot.device)) return <Redirect href="/dashboard" />;
  return (
    <FormScreen>
      <Button kind="link" label={t("common.back")} onPress={back} />
      <Text size="xl" bold accessibilityRole="header">
        {t("zoneNames.title")}
      </Text>
      {snapshot ? (
        <Form zones={snapshot.zones} source={source} onDone={back} />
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

function Form({ zones, source, onDone }: { zones: Zone[]; source: DashboardSource; onDone: () => void }) {
  const { t } = useTranslation();
  const form = useZoneNames(source, zones);
  const inputs = useRef<Record<number, TextInputInstance | null>>({});

  async function submit() {
    const result = await form.submit();
    if (result === "saved") onDone();
    else if (result) inputs.current[result]?.focus();
  }

  return (
    <>
      <Text>{t("zoneNames.intro")}</Text>
      {zones.map(({ number, isMaster }, i) => {
        const next = zones[i + 1]?.number;
        return (
          <Field
            key={number}
            ref={(input) => void (inputs.current[number] = input)}
            label={t("zone.number", { number })}
            hint={isMaster ? t("zoneNames.master") : undefined}
            autoComplete="off"
            returnKeyType={next ? "next" : "done"}
            submitBehavior={next ? "submit" : "blurAndSubmit"}
            onSubmitEditing={() => next && inputs.current[next]?.focus()}
            value={form.names.get(number) ?? ""}
            error={form.wrong.has(number) ? t("errors.invalid_zone_name") : undefined}
            onChangeText={(name) => form.change(number, name)}
            onBlur={() => form.leave(number)}
          />
        );
      })}
      <Failure error={form.failure} />
      <Button label={form.busy ? t("zoneNames.busy") : t("zoneNames.submit")} busy={form.busy} onPress={() => void submit()} />
    </>
  );
}
