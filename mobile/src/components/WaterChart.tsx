import { describeWaterDays, spacing, type WaterDay } from "@aqua-eq8/client";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { useTheme } from "../theme/useTheme";
import { Card } from "./Card";
import { Text } from "./Text";

const HEIGHT = 96;

/** How much was watered on each of the last days. */
export function WaterChart({ days }: { days: WaterDay[] }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { total, bars } = describeWaterDays(t, days);
  const isDry = bars.every(({ minutes }) => minutes === 0);
  return (
    <Card>
      <Text size="lg" bold accessibilityRole="header">
        {t("dashboard.water")}
      </Text>
      <Text color={isDry ? "textMuted" : "text"} bold={!isDry}>
        {total}
      </Text>
      {!isDry && (
        <>
          <View accessible accessibilityRole="image" accessibilityLabel={bars.map(({ text }) => text).join(". ")} style={styles.bars}>
            {bars.map(({ date, label, minutes, height }) => (
              <View key={date} style={styles.day}>
                {minutes > 0 && (
                  <Text size="sm" color="textMuted" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                    {minutes}
                  </Text>
                )}
                <View style={[styles.bar, { height: Math.max(height * HEIGHT, minutes > 0 ? 3 : 0), backgroundColor: theme.water }]} />
                <View style={[styles.line, { backgroundColor: theme.border }]} />
                <Text size="sm" color="textMuted" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                  {label}
                </Text>
              </View>
            ))}
          </View>
          <Text size="sm" color="textMuted">
            {t("dashboard.waterMinutes")}
          </Text>
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  bars: { flexDirection: "row", alignItems: "flex-end", marginTop: spacing.sm },
  day: { flex: 1, alignItems: "center" },
  bar: { width: 20, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  line: { width: "100%", height: 1, marginBottom: spacing.xs },
});
