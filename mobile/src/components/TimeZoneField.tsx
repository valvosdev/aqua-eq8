import { findTimeZones, radius, showTimeZone, spacing } from "@aqua-eq8/client";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, KeyboardAvoidingView, Modal, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/useTheme";
import { Button } from "./Button";
import { Field } from "./Field";
import { Text } from "./Text";

interface Props {
  value: string;
  timeZones: string[];
  error?: string;
  onChange: (name: string) => void;
}

/** A dropdown with a search. */
export function TimeZoneField({ value, timeZones, error, onChange }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const label = t("locations.timeZone");
  const shown = value ? showTimeZone(value) : t("locations.timeZoneChoose");
  return (
    <View style={styles.field}>
      <Text>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}`}
        accessibilityHint={error}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.control,
          { backgroundColor: theme.surface, borderColor: error ? theme.danger : theme.fieldBorder, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <Text color={value ? "text" : "textMuted"} style={styles.value}>
          {shown}
        </Text>
        <View style={[styles.arrow, { borderColor: theme.textMuted }]} />
      </Pressable>
      <Text size="sm" color="danger" accessibilityLiveRegion="polite">
        {error ?? " "}
      </Text>
      {open && (
        <List
          value={value}
          timeZones={timeZones}
          onClose={() => setOpen(false)}
          onChoose={(name) => {
            onChange(name);
            setOpen(false);
          }}
        />
      )}
    </View>
  );
}

interface ListProps {
  value: string;
  timeZones: string[];
  onChoose: (name: string) => void;
  onClose: () => void;
}

/** Above the page, so that the keyboard doesn't cover the names. */
function List({ value, timeZones, onChoose, onClose }: ListProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const rowHeight = Math.max(44, 22 * useWindowDimensions().fontScale + spacing.md);
  const [search, setSearch] = useState("");
  const isSearch = search.trim() !== "";
  const names = isSearch ? findTimeZones(timeZones, search, 50) : timeZones;
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={[styles.screen, { paddingTop: insets.top + spacing.md }]}>
        <Pressable accessible={false} style={[StyleSheet.absoluteFill, styles.shade]} onPress={onClose} />
        <View
          accessibilityViewIsModal
          style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, marginBottom: insets.bottom + spacing.md }]}
        >
          <Field
            label={t("locations.timeZoneSearch")}
            hint={t(names.length === 0 ? "locations.timeZoneNone" : "locations.timeZoneHint")}
            autoFocus
            autoComplete="off"
            autoCorrect={false}
            value={search}
            onChangeText={setSearch}
          />
          <FlatList
            key={search} // another search starts at the top
            style={styles.list}
            data={names}
            keyExtractor={(name) => name}
            keyboardShouldPersistTaps="handled"
            getItemLayout={(_, index) => ({ length: rowHeight, offset: rowHeight * index, index })}
            initialScrollIndex={isSearch ? 0 : Math.max(0, names.indexOf(value))}
            renderItem={({ item: name }) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: name === value }}
                onPress={() => onChoose(name)}
                style={({ pressed }) => [
                  styles.row,
                  { height: rowHeight, borderColor: theme.border },
                  (pressed || name === value) && { backgroundColor: theme.background },
                ]}
              >
                <Text bold={name === value} numberOfLines={1}>
                  {showTimeZone(name)}
                </Text>
              </Pressable>
            )}
          />
          <Button kind="link" label={t("locations.timeZoneClose")} onPress={onClose} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.xs },
  control: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.sm,
  },
  value: { flex: 1 },
  arrow: { width: 9, height: 9, marginTop: -4, borderRightWidth: 2, borderBottomWidth: 2, transform: [{ rotate: "45deg" }] },
  screen: { flex: 1, paddingHorizontal: spacing.md },
  shade: { backgroundColor: "rgba(0, 0, 0, 0.5)" },
  card: { flexShrink: 1, maxHeight: 480, gap: spacing.sm, padding: spacing.md, borderWidth: 1, borderRadius: radius.md },
  list: { flexGrow: 0, flexShrink: 1 },
  row: { justifyContent: "center", paddingHorizontal: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
});
