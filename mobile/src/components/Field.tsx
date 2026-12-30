import { fontSize, radius, spacing } from "@aqua-eq8/client";
import { useState, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Platform, Pressable, StyleSheet, TextInput, View, type TextInputInstance, type TextInputProps } from "react-native";
import { useTheme } from "../theme/useTheme";
import { Icon } from "./Icon";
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
  /** Shown right below the field, beside its hint. */
  action?: ReactNode;
  ref?: Ref<TextInputInstance>;
}

/** Fields below each other. The line each keeps free for a message is space enough between them. */
export function Fields({ children }: { children: ReactNode }) {
  return <View>{children}</View>;
}

export function Field({ label, hint, error, password = false, action, style, ...input }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [shown, setShown] = useState(false);
  return (
    <View style={styles.field}>
      <Text>{label}</Text>
      <View>
        <TextInput
          {...input}
          placeholderTextColor={theme.textMuted}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          secureTextEntry={password && !shown}
          style={[
            styles.input,
            { backgroundColor: theme.surface, borderColor: error ? theme.danger : theme.fieldBorder, color: theme.text },
            password && styles.withToggle,
            style,
          ]}
        />
        {password && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shown ? t("fields.hidePassword") : t("fields.showPassword")}
            onPress={() => setShown(!shown)}
            style={({ pressed }) => [styles.toggle, { opacity: pressed ? 0.5 : 1 }]}
          >
            <Icon name={shown ? "hide" : "show"} size={24} color={theme.textMuted} />
          </Pressable>
        )}
      </View>
      {/* Always one line high: a message that appears on leaving a field must not move the button being tapped. */}
      <View style={styles.below}>
        <Text size="sm" color={error ? "danger" : "textMuted"} accessibilityLiveRegion="polite" style={styles.note}>
          {error ?? hint ?? " "}
        </Text>
        {action}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.xs },
  below: { flexDirection: "row", columnGap: spacing.md },
  note: { flex: 1 },
  withToggle: { paddingRight: 52 },
  toggle: { position: "absolute", top: 0, bottom: 0, right: 0, width: 50, alignItems: "center", justifyContent: "center" },
  input: {
    minHeight: 50,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.sm,
    fontSize: fontSize.md,
  },
});
