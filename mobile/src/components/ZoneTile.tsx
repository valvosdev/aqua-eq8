import { errorText, formatTimeLeft, radius, spacing, stateIcon, statusText, useCountdown, zoneIcon, type ZoneView } from "@aqua-eq8/client";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { useTheme } from "../theme/useTheme";
import { Button } from "./Button";
import { Icon } from "./Icon";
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

/** A zone, with a button of its own: touching the card by accident must not open a valve. */
export function ZoneTile({ zone, current, canStop, whyNot, onStart, onStop }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const seconds = useCountdown(zone.endsAt ? Date.parse(zone.endsAt) : 0);
  const status = statusText(t, zone);
  const running = zone.state !== "off";
  const enabled = running ? canStop : current;
  const wet = current && zone.status === "on";
  const busy = zone.status === "starting" || zone.status === "stopping";
  return (
    <View style={[styles.tile, { backgroundColor: wet ? theme.waterSoft : theme.soft, borderColor: wet ? theme.water : theme.border }]}>
      <Icon name={zoneIcon(zone)} size={44} color={theme.primary} />
      <View style={styles.words}>
        <Text bold accessibilityRole="header">
          {zone.name}
        </Text>
        <View style={styles.status}>
          <Icon name={stateIcon(zone)} size={16} color={wet ? theme.water : theme.textMuted} />
          <Text size="sm" color={wet ? "text" : "textMuted"} style={styles.word}>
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
          <Text size="sm" bold color="water" style={styles.tabular}>
            {zone.endsAt ? formatTimeLeft(t, seconds) : t("zone.noEnd")}
          </Text>
        )}
        {zone.failure !== undefined && (
          <Text size="sm" color="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {errorText(t, zone.failure)}
          </Text>
        )}
      </View>
      {!zone.isMaster && (
        <Button
          kind="secondary"
          label={running ? t("zone.stop") : t("zone.start")}
          accessibilityLabel={running ? t("zone.stopNamed", { zone: zone.name }) : t("zone.startNamed", { zone: zone.name })}
          accessibilityHint={enabled ? undefined : whyNot}
          busy={busy}
          disabled={!enabled}
          onPress={running ? onStop : onStart}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 92, padding: spacing.md, borderWidth: 1.5, borderRadius: radius.md },
  words: { flex: 1, gap: 2 },
  status: { flexDirection: "row", alignItems: "center", gap: 6 },
  word: { flexShrink: 1 },
  tabular: { fontVariant: ["tabular-nums"] },
});
