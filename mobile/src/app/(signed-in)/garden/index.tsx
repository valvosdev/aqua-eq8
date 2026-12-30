import { describeConnection, errorText, formatWhen, showTimeZone, useAuth, useGarden, usePlaces, useSnapshot, type DashboardSnapshot, type DashboardSource } from "@aqua-eq8/client";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../components/Button";
import { Card } from "../../../components/Card";
import { MenuScreen } from "../../../components/MenuScreen";
import { Message } from "../../../components/Message";
import { NoController } from "../../../components/NoController";
import { Text } from "../../../components/Text";
import { useVisible } from "../../../useVisible";

/** The controller, its zones and the locations: what is set up once, and not needed every day. */
export default function GardenScreen() {
  const { t } = useTranslation();
  const { source } = useGarden();
  const { snapshot, error, retry } = useSnapshot(source, useVisible());
  return (
    <MenuScreen title={t("garden.title")}>
      {error ? (
        <Message
          title={t("dashboard.failedTitle")}
          body={errorText(t, error)}
          action={{ label: t("connection.retry"), busy: false, run: retry }}
        />
      ) : !snapshot ? (
        <Text color="textMuted">{t("dashboard.loading")}</Text>
      ) : snapshot.device ? (
        <Controller snapshot={snapshot} device={snapshot.device} />
      ) : (
        <NoController />
      )}
      {snapshot && !error && <Locations source={source} />}
    </MenuScreen>
  );
}

function Controller({ snapshot, device }: { snapshot: DashboardSnapshot; device: NonNullable<DashboardSnapshot["device"]> }) {
  const { t } = useTranslation();
  const router = useRouter();
  const role = useAuth().session?.account.role;
  return (
    <Card>
      <Text size="lg" bold accessibilityRole="header">
        {device.name}
      </Text>
      <Text>{describeConnection(t, snapshot)}</Text>
      <Text size="sm" color="textMuted">
        {device.lastSeenAt ? t("dashboard.lastReport", { when: formatWhen(t, device.lastSeenAt) }) : t("dashboard.noReport")}
      </Text>
      {device.location ? (
        <Text size="sm" color="textMuted">
          {t("garden.at", { location: device.location.name })}
        </Text>
      ) : (
        role === "OWNER" && <Text size="sm">{t("garden.noLocation")}</Text>
      )}
      {device.location && device.clockWaiting && <Text size="sm">{t("garden.clockWaiting")}</Text>}
      <Text size="sm" color="textMuted">
        {t("garden.zones", { count: snapshot.zones.length })}
      </Text>
      {role !== "VIEWER" && <Button kind="secondary" label={t("zoneNames.open")} onPress={() => router.push("/garden/zones")} />}
      {role === "OWNER" && (
        <Button kind="secondary" label={t(device.location ? "garden.move" : "garden.setLocation")} onPress={() => router.push("/garden/move")} />
      )}
      {role === "OWNER" && <Button kind="secondary" label={t("setup.again")} onPress={() => router.push("/garden/setup")} />}
    </Card>
  );
}

function Locations({ source }: { source: DashboardSource }) {
  const { t } = useTranslation();
  const router = useRouter();
  const isOwner = useAuth().session?.account.role === "OWNER";
  // This page stays open below the one that changes a location.
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const visible = useVisible();
  const { places, error, retry } = usePlaces(source, visible && focused);
  return (
    <>
      <Text size="lg" bold accessibilityRole="header">
        {t("locations.title")}
      </Text>
      <Text color="textMuted">{t("locations.intro")}</Text>
      {error ? (
        <Message title={t("locations.failedTitle")} body={errorText(t, error)} action={{ label: t("connection.retry"), busy: false, run: retry }} />
      ) : !places ? (
        <Text color="textMuted">{t("locations.loading")}</Text>
      ) : (
        <>
          {places.locations.length === 0 && <Text>{t("locations.none")}</Text>}
          {places.locations.map(({ id, name, address, timeZone }) => (
            <Card key={id}>
              <Text bold accessibilityRole="header">
                {name}
              </Text>
              {address !== "" && <Text>{address}</Text>}
              <Text size="sm" color="textMuted">
                {showTimeZone(timeZone)}
              </Text>
              {isOwner && (
                <Button
                  kind="secondary"
                  label={t("locations.change")}
                  accessibilityLabel={t("locations.changeNamed", { name })}
                  onPress={() => router.push({ pathname: "/garden/location", params: { id } })}
                />
              )}
            </Card>
          ))}
          {isOwner && <Button kind="secondary" label={t("locations.add")} onPress={() => router.push("/garden/location")} />}
        </>
      )}
    </>
  );
}
