import { radius, spacing, touchTarget } from "@aqua-eq8/client";
import { Pressable, StyleSheet } from "react-native";
import { useTheme } from "../theme/useTheme";
import { Text } from "./Text";

interface Props {
  label: string;
  busy?: boolean;
  /** Not possible right now, such as during a countdown. The label says why. */
  disabled?: boolean;
  /** The chosen one of several. */
  selected?: boolean;
  /** `secondary` has an outline, `link` is only text, `danger` stops something. */
  kind?: "primary" | "secondary" | "link" | "danger";
  /** What a screen reader says, when the label alone isn't clear. It should contain the label. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** As wide as its container, and higher: the main thing to do on a screen. */
  wide?: boolean;
  /** The words at the top of the touch area, close to what is above. */
  top?: boolean;
  onPress: () => void;
}

export function Button({ label, busy = false, disabled = false, selected, kind = "primary", accessibilityLabel, accessibilityHint, wide = false, top = false, onPress }: Props) {
  const theme = useTheme();
  const filled = kind === "primary" || kind === "danger";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ busy, disabled: busy || disabled, selected }}
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        filled && !disabled && { backgroundColor: kind === "danger" ? theme.danger : theme.primary },
        (kind === "secondary" || (filled && disabled)) && { borderWidth: 1, borderColor: theme.border },
        selected && { borderWidth: 2, borderColor: theme.primary },
        wide && styles.wide,
        kind === "link" && styles.link,
        top && styles.top,
        { opacity: pressed || busy ? 0.7 : 1 },
      ]}
    >
      <Text color={disabled ? "textMuted" : kind === "primary" ? "onPrimary" : kind === "danger" ? "onDanger" : "primary"} bold>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: "flex-start",
    alignItems: "center",
    justifyContent: "center",
    minHeight: touchTarget,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
  },
  link: { paddingHorizontal: 0 },
  top: { justifyContent: "flex-start" },
  wide: { alignSelf: "stretch", minHeight: 52 },
});
