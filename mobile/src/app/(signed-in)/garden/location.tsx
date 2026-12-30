import { errorText, useAuth, useGarden, useLocationForm, usePlaces, type DashboardSource, type Location, type Places } from "@aqua-eq8/client";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Alert, type TextInputInstance } from "react-native";
import { Button } from "../../../components/Button";
import { Failure } from "../../../components/Failure";
import { Field, Fields } from "../../../components/Field";
import { FormScreen } from "../../../components/FormScreen";
import { Message } from "../../../components/Message";
import { Text } from "../../../components/Text";
import { TimeZoneField } from "../../../components/TimeZoneField";
import { useVisible } from "../../../useVisible";

/** One location, or a new one without an `id`. */
export default function LocationScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { session } = useAuth();
  const { source } = useGarden();
  const { places, error, retry } = usePlaces(source, useVisible());
  const back = () => router.dismissTo("/garden");
  const location = places?.locations.find((each) => each.id === id);
  if ((session && session.account.role !== "OWNER") || (places && id && !location)) return <Redirect href="/garden" />;
  return (
    <FormScreen title={t(id ? "locations.editTitle" : "locations.newTitle")}>
      <Button kind="link" label={t("common.back")} onPress={back} />
      {places ? (
        <Form key={id} source={source} timeZones={places.timeZones} location={location} onDone={back} />
      ) : error ? (
        <Message title={t("locations.failedTitle")} body={errorText(t, error)} action={{ label: t("connection.retry"), busy: false, run: retry }} />
      ) : (
        <Text color="textMuted">{t("locations.loading")}</Text>
      )}
    </FormScreen>
  );
}

interface FormProps {
  source: DashboardSource;
  timeZones: Places["timeZones"];
  location?: Location;
  onDone: () => void;
}

function Form({ source, timeZones, location, onDone }: FormProps) {
  const { t } = useTranslation();
  const form = useLocationForm(source, timeZones, location);
  const { values, saving, deleting } = form;
  const inputs = useRef<Partial<Record<"name" | "address", TextInputInstance | null>>>({});
  const problem = (field: keyof typeof form.problems) => form.problems[field] && errorText(t, form.problems[field]);

  async function submit() {
    const result = await form.submit();
    if (result === "saved") onDone();
    else if (result === "name" || result === "address") inputs.current[result]?.focus();
  }
  const askToDelete = () =>
    Alert.alert(t("locations.deleteQuestion", { name: location!.name }), t("locations.deleteBody"), [
      { text: t("locations.keep"), style: "cancel" },
      { text: t("locations.delete"), style: "destructive", onPress: () => void form.remove().then((result) => result && onDone()) },
    ]);

  return (
    <>
      <Fields>
        <Field
          ref={(input) => void (inputs.current.name = input)}
          label={t("locations.name")}
          hint={t("locations.nameHint")}
          autoComplete="off"
          value={values.name}
          error={problem("name")}
          onChangeText={(name) => form.change("name", name)}
          onBlur={() => form.leave("name")}
        />
        <Field
          ref={(input) => void (inputs.current.address = input)}
          label={t("locations.address")}
          autoComplete="off"
          value={values.address}
          error={problem("address")}
          onChangeText={(address) => form.change("address", address)}
          onBlur={() => form.leave("address")}
        />
        <TimeZoneField value={values.timeZone} timeZones={timeZones} error={problem("timeZone")} onChange={(zone) => form.change("timeZone", zone)} />
      </Fields>
      <Failure error={form.failure} />
      <Button label={saving ? t("locations.busy") : t("locations.save")} busy={saving} disabled={deleting} onPress={() => void submit()} />
      {location && (
        <Button kind="link" label={deleting ? t("locations.deleting") : t("locations.delete")} busy={deleting} disabled={saving} onPress={askToDelete} />
      )}
    </>
  );
}
