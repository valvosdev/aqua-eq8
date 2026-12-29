import { radius, spacing, touchTarget } from "@aqua-eq8/client";
import { Pressable, StyleSheet } from "react-native";
import { useTheme } from "../theme/useTheme";
import { Text } from "./Text";

interface Props {
  label: string;
  busy?: boolean;
  /** Not possible right now, such as during a countdown. The label says why. */
  disabled?: boolean;
  /** `secondary` has an outline, `link` is only text. */
  kind?: "primary" | "secondary" | "link";
  onPress: () => void;
}

export function Button({ label, busy = false, disabled = false, kind = "primary", onPress }: Props) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy, disabled: busy || disabled }}
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        kind === "primary" && !disabled && { backgroundColor: theme.primary },
        (kind === "secondary" || (kind === "primary" && disabled)) && { borderWidth: 1, borderColor: theme.border },
        kind === "link" && styles.link,
        { opacity: pressed || busy ? 0.7 : 1 },
      ]}
    >
      <Text color={disabled ? "textMuted" : kind === "primary" ? "onPrimary" : "primary"} bold>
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
  link: { paddingHorizontal: 0 },
});
