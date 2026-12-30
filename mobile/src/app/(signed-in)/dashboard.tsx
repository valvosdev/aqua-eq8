import {
  DEMO_MODES, describeActivity, describeRun, errorText, formatWhen, isElsewhere, radius, spacing, useAuth, useDashboard, useGarden,
  type DashboardSnapshot, type DashboardSource, type DemoMode, type NextRun, type Schedule, type ZoneChange, type ZoneView,
} from "@aqua-eq8/client";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { DurationSheet } from "../../components/DurationSheet";
import { Failure } from "../../components/Failure";
import { ABOVE_MENU } from "../../components/MainMenu";
import { Message } from "../../components/Message";
import { NoController } from "../../components/NoController";
import { Text } from "../../components/Text";
import { TopBar } from "../../components/TopBar";
import { WaterChart } from "../../components/WaterChart";
import { ZoneTile } from "../../components/ZoneTile";
import { useTheme } from "../../theme/useTheme";
import { useVisible } from "../../useVisible";

/** Home: where signed-in users land. Development builds can show made-up data instead of the real garden. */
export default function DashboardScreen() {
  const { t } = useTranslation();
  const { source, demo: mode, setDemo: setMode } = useGarden();
  return (
    <SafeAreaView style={styles.screen} edges={ABOVE_MENU}>
      <TopBar title={t("dashboard.title")} />
      <Garden key={mode ?? "real"} source={source} demo={(mode || __DEV__) && <Demo mode={mode} onMode={setMode} />} />
    </SafeAreaView>
  );
}

function Demo({ mode, onMode }: { mode?: DemoMode; onMode: (mode?: DemoMode) => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <>
      {mode && (
        <View style={styles.wrap}>
          <Text size="sm" bold style={[styles.badge, { borderColor: theme.textMuted }]}>
            {t("demo.label")}
          </Text>
          <Text size="sm">{t("demo.body")}</Text>
        </View>
      )}
      {__DEV__ && (
        <View style={styles.wrap} accessibilityLabel={t("demo.state")}>
          <Button kind="link" label={t("demo.modes.off")} disabled={!mode} onPress={() => onMode()} />
          {DEMO_MODES.map((each) => (
            <Button key={each} kind="link" label={t(`demo.modes.${each}`)} disabled={each === mode} onPress={() => onMode(each)} />
          ))}
        </View>
      )}
    </>
  );
}

/** The next runs of the schedules. */
function Upcoming({ runs, schedules, location }: { runs: NextRun[]; schedules?: Schedule[]; location?: string }) {
  const { t } = useTranslation();
  return (
    <Card>
      <Text size="lg" bold accessibilityRole="header">
        {t("dashboard.upcoming")}
      </Text>
      {runs.length === 0 && <Text color="textMuted">{t("dashboard.noNextRun")}</Text>}
      {runs.map((run) => {
        const { title, detail } = describeRun(t, run, schedules);
        return (
          <View key={`${run.slot} ${run.startsAt}`} accessible>
            <Text>{title}</Text>
            <Text size="sm" color="textMuted">
              {detail}
            </Text>
          </View>
        );
      })}
      {runs.some(isElsewhere) && (
        <Text size="sm" color="textMuted">
          {location ? t("dashboard.locationTime", { location }) : t("dashboard.controllerTime")}
        </Text>
      )}
    </Card>
  );
}

function Garden({ source, demo }: { source: DashboardSource; demo: ReactNode }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const say = (changes: ZoneChange[]) =>
    AccessibilityInfo.announceForAccessibility(
      changes.map(({ zone, status }) => t("zone.changed", { zone, status: t(`zone.status.${status}`) })).join(". "),
    );
  const garden = useDashboard(source, say, useVisible());
  const [choosing, setChoosing] = useState<ZoneView>();
  const { snapshot, error, zones, current, canStop } = garden;
  const device = error ? undefined : snapshot?.device;
  const whyNot = device?.online === false ? t("dashboard.offlineNote") : t("dashboard.staleNote");

  return (
    <>
      <ScrollView contentContainerStyle={styles.content}>
        {error && (
          <Message
            title={t("dashboard.failedTitle")}
            body={errorText(t, error)}
            action={{ label: t("connection.retry"), busy: false, run: garden.retry }}
          />
        )}
        {!error && !snapshot && <Placeholders />}
        {!error && snapshot && !device && (
          <NoController />
        )}
        {device && snapshot && (
          <>
            {/* While online there is nothing to add. Otherwise: why starting must wait, or the last report if that is all there is to know. */}
            {(device.online === null || (device.online && !snapshot.live)) && (
              <Text size="sm" color="textMuted">
                {!snapshot.live
                  ? t("dashboard.staleNote")
                  : device.lastSeenAt
                    ? t("dashboard.lastReport", { when: formatWhen(t, device.lastSeenAt) })
                    : t("dashboard.noReport")}
              </Text>
            )}
            {device.online === false && (
              <Card>
                {device.lastSeenAt && <Text bold>{t("dashboard.lastSeen", { when: formatWhen(t, device.lastSeenAt) })}</Text>}
                <Text>{t("dashboard.offlineNote")}</Text>
              </Card>
            )}
            {snapshot.nextRuns && <Upcoming runs={snapshot.nextRuns} schedules={snapshot.schedules} location={device.location?.name} />}
            <View style={styles.zones}>
              {zones.map((zone) => (
                <ZoneTile
                  key={zone.number}
                  zone={zone}
                  current={current}
                  canStop={canStop}
                  whyNot={whyNot}
                  onStart={() => setChoosing(zone)}
                  onStop={() => void garden.stop(zone.number)}
                />
              ))}
            </View>
            {snapshot.waterDays && <WaterChart days={snapshot.waterDays} />}
            <Later snapshot={snapshot} />
          </>
        )}
        {demo}
      </ScrollView>
      {device && (
        // Outside the scrolling part, so that the water can always be stopped.
        <View style={[styles.bottom, { backgroundColor: theme.background, borderColor: theme.border }]}>
          <Failure error={garden.stopAllFailure} />
          <Button
            kind="danger"
            label={garden.stoppingAll ? t("dashboard.stoppingAll") : t("dashboard.stopAll")}
            accessibilityHint={canStop ? undefined : whyNot}
            wide
            busy={garden.stoppingAll}
            disabled={!canStop}
            onPress={() => void garden.stopAll()}
          />
        </View>
      )}
      {choosing && (
        <DurationSheet
          zone={choosing.name}
          onClose={() => setChoosing(undefined)}
          onStart={(minutes) => void garden.start(choosing.number, minutes)}
        />
      )}
    </>
  );
}

function Later({ snapshot: { activity, zones } }: { snapshot: DashboardSnapshot }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  if (!activity) return null;
  return (
    <Card>
      <Text size="lg" bold accessibilityRole="header">
        {t("dashboard.activity")}
      </Text>
      {activity.length === 0 && <Text color="textMuted">{t("dashboard.noActivity")}</Text>}
      {activity.map((run) => {
        const zone = zones.find(({ number }) => number === run.zoneNumber)?.name ?? t("zone.number", { number: run.zoneNumber });
        const { title, detail } = describeActivity(t, run, zone, session?.user.id);
        return (
          <View key={run.id} accessible>
            <Text>{title}</Text>
            <Text size="sm" color="textMuted">
              {detail}
            </Text>
          </View>
        );
      })}
    </Card>
  );
}

/** The final layout without its content, so that nothing jumps when it arrives. */
function Placeholders() {
  const { t } = useTranslation();
  const theme = useTheme();
  const block = { backgroundColor: theme.border, opacity: 0.5, borderRadius: radius.md };
  return (
    <View accessible accessibilityLabel={t("dashboard.loading")} style={styles.zones}>
        {Array.from({ length: 8 }, (_, i) => (
          <View key={i} testID="placeholder" style={[block, styles.placeholder]} />
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: spacing.md, padding: spacing.md },
  zones: { gap: 12 },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: spacing.md },
  badge: { paddingHorizontal: spacing.sm, borderWidth: 1, borderRadius: radius.sm },
  bottom: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1 },
  placeholder: { height: 92 },
});
