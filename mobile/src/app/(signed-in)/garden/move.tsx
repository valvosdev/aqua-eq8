import { errorText, showTimeZone, useAuth, useGarden, useMove, usePlaces, useSnapshot, type Location } from "@aqua-eq8/client";
import { Redirect, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Button } from "../../../components/Button";
import { Card } from "../../../components/Card";
import { Failure } from "../../../components/Failure";
import { MenuScreen } from "../../../components/MenuScreen";
import { Message } from "../../../components/Message";
import { Text } from "../../../components/Text";
import { useVisible } from "../../../useVisible";

/** Says where the controller stands. */
export default function MoveScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { session } = useAuth();
  const { source } = useGarden();
  const visible = useVisible();
  const { snapshot } = useSnapshot(source, visible);
  const { places, error, retry } = usePlaces(source, visible);
  const { move, busy, failure } = useMove(source);
  const back = () => router.dismissTo("/garden");
  const choose = async (to: Location) => (await move(to)) && back();
  const device = snapshot?.device;
  if ((session && session.account.role !== "OWNER") || device === null) return <Redirect href="/garden" />;
  return (
    <MenuScreen title={t("locations.moveTitle")}>
      <Button kind="link" label={t("common.back")} onPress={back} />
      {places && device ? (
        <>
          <Text>{t("locations.moveIntro", { name: device.name })}</Text>
          {places.locations.map((each) => (
            <Card key={each.id}>
              <Text bold>{each.name}</Text>
              <Text size="sm" color="textMuted">
                {showTimeZone(each.timeZone)}
              </Text>
              {each.id === device.location?.id ? (
                <Text>{t("locations.isHere")}</Text>
              ) : (
                <Button
                  kind="secondary"
                  label={t("locations.choose")}
                  accessibilityLabel={t("locations.chooseNamed", { name: each.name })}
                  busy={busy}
                  onPress={() => void choose(each)}
                />
              )}
            </Card>
          ))}
          <Failure error={failure} />
          <Button kind="secondary" label={t("locations.add")} onPress={() => router.push("/garden/location")} />
        </>
      ) : error ? (
        <Message title={t("locations.failedTitle")} body={errorText(t, error)} action={{ label: t("connection.retry"), busy: false, run: retry }} />
      ) : (
        <Text color="textMuted">{t("locations.loading")}</Text>
      )}
    </MenuScreen>
  );
}
