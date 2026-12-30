import {
  describePlan, errorText, findOverlap, formatClock, formatWhen, isSetUp, spacing, UNCONFIRMED_MS, useAuth, useCountdown, useGarden, useScheduleSwitch,
  useSnapshot,
  type DashboardSnapshot, type DashboardSource, type Schedule,
} from "@aqua-eq8/client";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, Switch, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "../../../components/Button";
import { Card } from "../../../components/Card";
import { Failure } from "../../../components/Failure";
import { Message } from "../../../components/Message";
import { Text } from "../../../components/Text";
import { useTheme } from "../../../theme/useTheme";
import { useVisible } from "../../../useVisible";

/** The controller's four schedules. */
export default function SchedulesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { source } = useGarden();
  const { snapshot, error, retry } = useSnapshot(source, useVisible());
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Button kind="link" label={t("common.back")} onPress={() => router.dismissTo("/dashboard")} />
        <Text size="xl" bold accessibilityRole="header">
          {t("schedules.title")}
        </Text>
        <Text>{t("schedules.intro")}</Text>
        {error ? (
          <Message
            title={t("schedules.failedTitle")}
            body={errorText(t, error)}
            action={{ label: t("connection.retry"), busy: false, run: retry }}
          />
        ) : !snapshot ? (
          <Text color="textMuted">{t("schedules.loading")}</Text>
        ) : !snapshot.device ? (
          <Card>
            <Text size="lg" bold accessibilityRole="header">
              {t("dashboard.emptyTitle")}
            </Text>
            <Text>{t("dashboard.emptyBody")}</Text>
          </Card>
        ) : (
          <List snapshot={snapshot} source={source} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function List({ snapshot, source }: { snapshot: DashboardSnapshot; source: DashboardSource }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const { toggle, busy, failures } = useScheduleSwitch(source);
  const { schedules, live, updatedAt } = snapshot;
  if (!schedules) {
    return (
      <Card>
        <Text>{t("schedules.unavailable")}</Text>
      </Card>
    );
  }
  const canChange = session?.account.role !== "VIEWER";
  return (
    <>
      {!live && <Text color="textMuted">{t("dashboard.stale", { when: formatWhen(t, updatedAt) })}</Text>}
      {schedules.some(({ status, waitingSince }) => status === "waiting" && !waitingSince) && (
        <Card>
          <Text>{t("schedules.neverReported")}</Text>
        </Card>
      )}
      {!canChange && <Text color="textMuted">{t("schedules.viewer")}</Text>}
      {schedules.map((schedule) => (
        <Item
          key={schedule.slot}
          schedule={schedule}
          snapshot={snapshot}
          canChange={canChange}
          busy={busy[schedule.slot] === true}
          failure={failures[schedule.slot]}
          onToggle={() => void toggle(schedule)}
        />
      ))}
    </>
  );
}

interface ItemProps {
  schedule: Schedule;
  snapshot: DashboardSnapshot;
  canChange: boolean;
  busy: boolean;
  failure: unknown;
  onToggle: () => void;
}

function Item({ schedule, snapshot, canChange, busy, failure, onToggle }: ItemProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const { slot, name, isActive } = schedule;
  const number = t("schedules.number", { slot });
  const open = () => router.push({ pathname: "/schedules/[slot]", params: { slot } });
  if (!isSetUp(schedule)) {
    return (
      <Card>
        <Text size="lg" bold accessibilityRole="header">
          {number}
        </Text>
        <Text color="textMuted">{t("schedules.notSetUp")}</Text>
        <Waiting schedule={schedule} />
        {canChange && (
          <Button kind="secondary" label={t("schedules.setUp")} accessibilityLabel={t("schedules.setUpNamed", { slot })} onPress={open} />
        )}
      </Card>
    );
  }
  const { when, zones, total } = describePlan(t, schedule, snapshot.zones);
  const overlap = findOverlap(schedule, slot, snapshot.schedules ?? []);
  return (
    <Card>
      <View style={styles.top}>
        <View style={styles.name}>
          <Text size="sm" color="textMuted">
            {number}
          </Text>
          <Text size="lg" bold accessibilityRole="header">
            {name}
          </Text>
        </View>
        {canChange && (
          <Switch
            accessibilityLabel={t("schedules.switch", { name })}
            value={isActive}
            disabled={busy}
            onValueChange={onToggle}
            trackColor={{ true: theme.primary, false: theme.border }}
          />
        )}
      </View>
      <Text>{when}</Text>
      <Text>{zones}</Text>
      <Text color="textMuted">{total}</Text>
      {!isActive && !canChange && <Text color="textMuted">{t("schedules.isOff")}</Text>}
      {overlap?.skipped === "this" && (
        <Text style={[styles.warning, { borderColor: theme.danger }]}>
          {t("schedules.skipped", { name: overlap.other.name, time: formatClock(schedule.startTime!) })}
        </Text>
      )}
      <Waiting schedule={schedule} />
      <Failure error={failure} />
      {canChange && (
        <Button kind="secondary" label={t("schedules.change")} accessibilityLabel={t("schedules.changeNamed", { name })} onPress={open} />
      )}
    </Card>
  );
}

/** Whether the controller has the schedule. Nothing if it has. */
function Waiting({ schedule: { status, waitingSince } }: { schedule: Schedule }) {
  const { t } = useTranslation();
  const left = useCountdown(waitingSince ? Date.parse(waitingSince) + UNCONFIRMED_MS : 0);
  if (status === "saved" || !waitingSince) return null;
  return (
    <Text size="sm" color="textMuted" accessibilityLiveRegion="polite">
      {t(left > 0 ? "schedules.waiting" : "schedules.unconfirmed")}
    </Text>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: spacing.md, padding: spacing.md },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md },
  name: { flexShrink: 1 },
  warning: { paddingLeft: spacing.sm, borderLeftWidth: 3 },
});
