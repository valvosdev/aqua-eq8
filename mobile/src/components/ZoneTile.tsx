import { errorText, formatCountdown, radius, spacing, useCountdown, type ZoneView } from "@aqua-eq8/client";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { useTheme } from "../theme/useTheme";
import { Button } from "./Button";
import { Text } from "./Text";

interface Props {
  zone: ZoneView;
  /** False: the state is only the last known one, and the zone can't be started. */
  current: boolean;
  canStop: boolean;
  /** For screen readers: why the button is disabled. */
  whyNot: string;
  onStart: () => void;
  onStop: () => void;
}

export function ZoneTile({ zone, current, canStop, whyNot, onStart, onStop }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const seconds = useCountdown(zone.endsAt ? Date.parse(zone.endsAt) : 0);
  const status = t(`zone.status.${zone.status}`);
  const running = zone.state !== "off";
  const number = t("zone.number", { number: zone.number });
  const enabled = running ? canStop : current;
  const wet = current && zone.status === "on";
  const busy = zone.status === "starting" || zone.status === "stopping";
  return (
    <View style={[styles.tile, { backgroundColor: theme.surface, borderColor: wet ? theme.water : theme.border }]}>
      <View style={styles.top}>
        {zone.name !== number && (
          <Text size="sm" color="textMuted">
            {number}
          </Text>
        )}
        {zone.isMaster && (
          <Text size="sm" bold>
            {t("zone.master")}
          </Text>
        )}
      </View>
      <Text bold accessibilityRole="header">
        {zone.name}
      </Text>
      <View style={styles.status}>
        {/* A drop: empty when off, full when water runs. */}
        <View
          style={[
            styles.drop,
            { borderColor: wet || zone.status === "waiting" ? theme.water : theme.textMuted, backgroundColor: wet ? theme.water : "transparent" },
          ]}
        />
        <Text bold color={wet ? "water" : "text"} style={styles.word}>
          {current || zone.state === "unknown" ? status : t("zone.lastKnown", { status })}
        </Text>
      </View>
      {zone.isMaster && (
        <Text size="sm" color="textMuted">
          {t("zone.masterNote")}
        </Text>
      )}
      {/* No countdown for an old state: nobody knows whether the water still runs. */}
      {wet && !zone.isMaster && (
        <Text size="sm" color="textMuted" style={styles.tabular}>
          {zone.endsAt ? t("zone.timeLeft", { time: formatCountdown(seconds) }) : t("zone.noEnd")}
        </Text>
      )}
      {zone.failure !== undefined && (
        <Text size="sm" color="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {errorText(t, zone.failure)}
        </Text>
      )}
      {!zone.isMaster && (
        <View style={styles.button}>
          <Button
            kind="secondary"
            wide
            label={running ? t("zone.stop") : t("zone.start")}
            accessibilityLabel={running ? t("zone.stopNamed", { zone: zone.name }) : t("zone.startNamed", { zone: zone.name })}
            accessibilityHint={enabled ? undefined : whyNot}
            busy={busy}
            disabled={!enabled}
            onPress={running ? onStop : onStart}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, gap: spacing.xs, minHeight: 190, padding: spacing.md, borderWidth: 2, borderRadius: radius.md },
  top: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  status: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  drop: { width: 12, height: 12, borderWidth: 2, borderRadius: 6, borderTopLeftRadius: 0, transform: [{ rotate: "45deg" }] },
  word: { flexShrink: 1 },
  tabular: { fontVariant: ["tabular-nums"] },
  button: { marginTop: "auto", paddingTop: spacing.sm },
});
