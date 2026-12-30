import { describeConnection, errorText, formatWhen, useAuth, useGarden, useSnapshot, type DashboardSnapshot } from "@aqua-eq8/client";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Button } from "../../../components/Button";
import { Card } from "../../../components/Card";
import { MenuScreen } from "../../../components/MenuScreen";
import { Message } from "../../../components/Message";
import { NoController } from "../../../components/NoController";
import { Text } from "../../../components/Text";
import { useVisible } from "../../../useVisible";

/** The controller and its zones: what is set up once, and not needed every day. */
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
      <Text size="sm" color="textMuted">
        {t("garden.zones", { count: snapshot.zones.length })}
      </Text>
      {role !== "VIEWER" && <Button kind="secondary" label={t("zoneNames.open")} onPress={() => router.push("/garden/zones")} />}
      {role === "OWNER" && <Button kind="secondary" label={t("setup.again")} onPress={() => router.push("/garden/setup")} />}
    </Card>
  );
}
