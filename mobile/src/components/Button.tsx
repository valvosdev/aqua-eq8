import { radius, spacing, touchTarget } from "@aqua-eq8/client";
import { Pressable, StyleSheet } from "react-native";
import { useTheme } from "../theme/useTheme";
import { Text } from "./Text";

interface Props {
  label: string;
  busy?: boolean;
  onPress: () => void;
}

export function Button({ label, busy = false, onPress }: Props) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: theme.primary, opacity: pressed || busy ? 0.7 : 1 }]}
    >
      <Text color="onPrimary" bold>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: "flex-start",
    justifyContent: "center",
    minHeight: touchTarget,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
  },
});
