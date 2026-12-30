import { spacing } from "@aqua-eq8/client";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import type { Edge } from "react-native-safe-area-context";
import { useTheme } from "../theme/useTheme";
import { Icon } from "./Icon";
import { Text } from "./Text";

/** For the `SafeAreaView` of screens with the menu below them, which already stays clear of the phone's lower edge. */
export const ABOVE_MENU: Edge[] = ["top", "left", "right"];

/** The entries, by the name of their route. */
const ITEMS = { dashboard: "home", garden: "garden", schedules: "schedule", profile: "profile" } as const;

/** Leads to the main parts of the app. A second tap goes to the first page of the part. */
export function MainMenu({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View style={[styles.around, { backgroundColor: theme.background, paddingBottom: Math.max(insets.bottom - 12, spacing.sm) }]}>
      <View role="tablist" accessibilityLabel={t("menu.label")} style={[styles.menu, { backgroundColor: theme.menu }]}>
        {state.routes.map((route, i) => {
          const item = ITEMS[route.name as keyof typeof ITEMS];
          const here = i === state.index;
          const color = here ? "onMenuActive" : "onMenu";
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityLabel={t(`menu.${item}`)}
              accessibilityState={{ selected: here }}
              onPress={() => {
                const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
                if (!here && !event.defaultPrevented) navigateToTab(route.key);
              }}
              style={({ pressed }) => [styles.item, here && { backgroundColor: theme.menuActive }, pressed && styles.pressed]}
            >
              <Icon name={item} size={24} color={theme[color]} />
              {/* There is no room for the largest text sizes. */}
              <Text size="sm" bold={here} color={color} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                {t(`menu.${item}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  around: { alignItems: "center", paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  menu: { flexDirection: "row", width: "100%", maxWidth: 480, padding: 6, borderRadius: 38 },
  item: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2, minHeight: 60, borderRadius: 32 },
  pressed: { opacity: 0.7 },
});
