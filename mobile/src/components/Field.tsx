import { fontSize, radius, spacing, touchTarget } from "@aqua-eq8/client";
import { useState, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Platform, StyleSheet, TextInput, View, type TextInputInstance, type TextInputProps } from "react-native";
import { useTheme } from "../theme/useTheme";
import { Button } from "./Button";
import { Text } from "./Text";

/** On iOS "new-password" loses typed characters: a hidden field keeps only the last one (seen on iOS 26.5). */
export const newPasswordAutoComplete = Platform.OS === "android" ? "new-password" : undefined;

interface Props extends TextInputProps {
  label: string;
  hint?: string;
  /** Takes the place of the hint. */
  error?: string;
  /** Hides what is typed, with a button to show it. */
  password?: boolean;
  ref?: Ref<TextInputInstance>;
}

export function Field({ label, hint, error, password = false, style, ...input }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [shown, setShown] = useState(false);
  return (
    <View style={styles.field}>
      <View style={styles.labelRow}>
        <Text bold>{label}</Text>
        {password && (
          <Button kind="link" label={shown ? t("fields.hidePassword") : t("fields.showPassword")} onPress={() => setShown(!shown)} />
        )}
      </View>
      <TextInput
        {...input}
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        secureTextEntry={password && !shown}
        style={[
          styles.input,
          { backgroundColor: theme.surface, borderColor: error ? theme.danger : theme.textMuted, color: theme.text },
          style,
        ]}
      />
      {/* Always one line high: a message that appears on leaving a field must not move the button being tapped. */}
      <Text size="sm" color={error ? "danger" : "textMuted"} accessibilityLiveRegion="polite">
        {error ?? hint ?? " "}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.xs },
  labelRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" },
  input: {
    minHeight: touchTarget,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.sm,
    fontSize: fontSize.md,
  },
});
