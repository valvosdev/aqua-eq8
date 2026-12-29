import { radius, spacing } from "@aqua-eq8/client";
import { StyleSheet, View } from "react-native";
import { useTheme } from "../theme/useTheme";
import { Button } from "./Button";
import { Text } from "./Text";

interface Props {
  title: string;
  body: string;
  action: { label: string; busy: boolean; run: () => void };
}

/** Something went wrong, and what to do about it. */
export function Message({ title, body, action }: Props) {
  const theme = useTheme();
  return (
    <View style={[styles.box, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.text}>
        <Text size="lg" bold>
          {title}
        </Text>
        <Text>{body}</Text>
      </View>
      <Button label={action.label} busy={action.busy} onPress={action.run} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.md, padding: spacing.md, borderWidth: 1, borderRadius: radius.md },
  text: { gap: spacing.sm },
});
