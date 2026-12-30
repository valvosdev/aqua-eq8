import { describeControllers, spacing, useGardenSnapshot, type ControllersTone } from "@aqua-eq8/client";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { useTheme } from "../theme/useTheme";
import { Mark } from "./Brand";
import { Text } from "./Text";

/** Above every screen for signed-in users: where I am, and how many controllers are online. */
export function TopBar({ title }: { title: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { snapshot, error } = useGardenSnapshot();
  const { text, tone } = describeControllers(t, snapshot, error);
  return (
    <View style={[styles.bar, { borderColor: theme.border }]}>
      <Mark width={40} />
      <View style={styles.words}>
        <Text size="lg" bold accessibilityRole="header" numberOfLines={2}>
          {title}
        </Text>
        <View style={styles.status}>
          {tone && <Dot tone={tone} />}
          <Text size="sm" color="textMuted" style={styles.text}>
            {text}
          </Text>
        </View>
      </View>
    </View>
  );
}

/** Decoration: the words next to it say the same. */
function Dot({ tone }: { tone: ControllersTone }) {
  const theme = useTheme();
  const [fill, edge] = {
    online: [theme.online, theme.online],
    warning: [theme.warning, theme.warningEdge],
    alarm: [theme.alarm, theme.alarm],
    unknown: ["transparent", theme.textMuted],
  }[tone];
  return <View testID={`dot-${tone}`} style={[styles.dot, { backgroundColor: fill, borderColor: edge }]} />;
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 72, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1 },
  words: { flex: 1 },
  status: { flexDirection: "row", alignItems: "center", gap: 6 },
  text: { flexShrink: 1 },
  dot: { width: 12, height: 12, borderWidth: 2, borderRadius: 6 },
});
