import {
  DEMO_MODES, describeActivity, errorText, formatControllerWhen, formatWhen, isElsewhere, radius, spacing, useAuth, useDashboard, useGarden,
  type DashboardSnapshot, type DashboardSource, type DemoMode, type ZoneChange, type ZoneView,
} from "@aqua-eq8/client";
import { useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { DurationSheet } from "../../components/DurationSheet";
import { Failure } from "../../components/Failure";
import { Message } from "../../components/Message";
import { Text } from "../../components/Text";
import { ZoneTile } from "../../components/ZoneTile";
import { useTheme } from "../../theme/useTheme";
import { useVisible } from "../../useVisible";

/** Where signed-in users land. Development builds can show made-up data instead of the real garden. */
export default function DashboardScreen() {
  const { source, demo: mode, setDemo: setMode } = useGarden();
  return (
    <SafeAreaView style={styles.screen}>
      <Garden key={mode ?? "real"} source={source} top={<Top mode={mode} onMode={setMode} />} />
    </SafeAreaView>
  );
}

function Top({ mode, onMode }: { mode?: DemoMode; onMode: (mode?: DemoMode) => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  return (
    <>
      <View style={styles.row}>
        <Text color="primary" bold>
          {t("app.name")}
        </Text>
        <View style={styles.links}>
          <Button kind="link" label={t("schedules.title")} onPress={() => router.push("/schedules")} />
          <Button kind="link" label={t("account.title")} onPress={() => router.push("/account")} />
        </View>
      </View>
      <Text size="xl" bold accessibilityRole="header">
        {t("dashboard.title")}
      </Text>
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

function Garden({ source, top }: { source: DashboardSource; top: ReactNode }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { session } = useAuth();
  const router = useRouter();
  const isOwner = session?.account.role === "OWNER";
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
        {top}
        {error && (
          <Message
            title={t("dashboard.failedTitle")}
            body={errorText(t, error)}
            action={{ label: t("connection.retry"), busy: false, run: garden.retry }}
          />
        )}
        {!error && !snapshot && <Placeholders />}
        {!error && snapshot && !device && (
          <Card>
            <Text size="lg" bold accessibilityRole="header">
              {t("dashboard.emptyTitle")}
            </Text>
            <Text>{t(isOwner ? "dashboard.emptyBody" : "dashboard.emptyBodyMember")}</Text>
            {isOwner && <Button label={t("setup.add")} onPress={() => router.push("/setup")} />}
          </Card>
        )}
        {device && snapshot && (
          <>
            <View>
              <Text size="lg" bold accessibilityRole="header">
                {device.name}
              </Text>
              <View style={styles.online}>
                <View
                  style={[
                    styles.dot,
                    { borderColor: current ? theme.primary : theme.textMuted, backgroundColor: current ? theme.primary : "transparent" },
                  ]}
                />
                <Text color={current ? "text" : "textMuted"} style={styles.words}>
                  {device.online === false
                    ? t("dashboard.offline")
                    : !snapshot.live
                      ? t("dashboard.stale", { when: formatWhen(t, snapshot.updatedAt) })
                      : device.online
                        ? t("dashboard.online")
                        : t("dashboard.live")}
                </Text>
              </View>
              {/* A controller that doesn't say whether it is online: then its last report is all there is to know. */}
              {device.online === null && (
                <Text size="sm" color="textMuted">
                  {!snapshot.live
                    ? t("dashboard.staleNote")
                    : device.lastSeenAt
                      ? t("dashboard.lastReport", { when: formatWhen(t, device.lastSeenAt) })
                      : t("dashboard.noReport")}
                </Text>
              )}
            </View>
            {device.online === false && (
              <Card>
                {device.lastSeenAt && <Text bold>{t("dashboard.lastSeen", { when: formatWhen(t, device.lastSeenAt) })}</Text>}
                <Text>{t("dashboard.offlineNote")}</Text>
              </Card>
            )}
            <View style={styles.wrap}>
              {session?.account.role !== "VIEWER" && (
                <Button kind="link" label={t("zoneNames.open")} onPress={() => router.push("/zones")} />
              )}
              {isOwner && <Button kind="link" label={t("setup.again")} onPress={() => router.push("/setup")} />}
            </View>
            <Grid>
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
            </Grid>
            <Later snapshot={snapshot} />
          </>
        )}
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

function Later({ snapshot: { nextRun, activity, zones } }: { snapshot: DashboardSnapshot }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  return (
    <>
      {nextRun !== undefined && (
        <Card>
          <Text size="lg" bold accessibilityRole="header">
            {t("dashboard.nextRun")}
          </Text>
          {nextRun ? (
            <>
              <Text bold>{formatControllerWhen(t, nextRun.startsAt, nextRun.utcOffsetSeconds)}</Text>
              <Text>{nextRun.scheduleName}</Text>
              {isElsewhere(nextRun) && (
                <Text size="sm" color="textMuted">
                  {t("dashboard.controllerTime")}
                </Text>
              )}
            </>
          ) : (
            <Text color="textMuted">{t("dashboard.noNextRun")}</Text>
          )}
        </Card>
      )}
      {activity && (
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
      )}
    </>
  );
}

/** Two columns. Tiles in a row are equally high. */
function Grid({ children }: { children: ReactNode[] }) {
  const rows = Array.from({ length: Math.ceil(children.length / 2) }, (_, i) => children.slice(i * 2, i * 2 + 2));
  return rows.map((row, i) => (
    <View key={i} style={styles.gridRow}>
      {row}
      {row.length === 1 && <View style={styles.screen} />}
    </View>
  ));
}

/** The final layout without its content, so that nothing jumps when it arrives. */
function Placeholders() {
  const { t } = useTranslation();
  const theme = useTheme();
  const block = { backgroundColor: theme.border, opacity: 0.5, borderRadius: radius.md };
  return (
    <View accessible accessibilityLabel={t("dashboard.loading")} style={styles.placeholders}>
      <View style={[block, styles.placeholderName]} />
      <Grid>
        {Array.from({ length: 8 }, (_, i) => (
          <View key={i} testID="placeholder" style={[block, styles.placeholderTile]} />
        ))}
      </Grid>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: spacing.md, padding: spacing.md },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: spacing.md },
  badge: { paddingHorizontal: spacing.sm, borderWidth: 1, borderRadius: radius.sm },
  online: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  words: { flexShrink: 1 },
  dot: { width: 10, height: 10, borderWidth: 2, borderRadius: 5 },
  gridRow: { flexDirection: "row", gap: spacing.md },
  links: { flexDirection: "row", gap: spacing.md },
  bottom: { gap: spacing.sm, padding: spacing.md, borderTopWidth: 1 },
  placeholders: { gap: spacing.md },
  placeholderName: { width: 160, height: 50 },
  placeholderTile: { flex: 1, height: 190 },
});
