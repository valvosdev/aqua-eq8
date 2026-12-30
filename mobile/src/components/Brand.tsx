import { fontSize, spacing } from "@aqua-eq8/client";
import { useTranslation } from "react-i18next";
import { Image, StyleSheet, useColorScheme, View } from "react-native";
import dark from "../../assets/mark-dark.png";
import light from "../../assets/mark.png";
import { Text } from "./Text";

/** The logo alone. Decoration: the name is always next to it. */
export function Mark({ width }: { width: number }) {
  const source = useColorScheme() === "dark" ? dark : light;
  return <Image source={source} style={{ width, height: (width * 740) / 764 }} accessible={false} accessibilityElementsHidden importantForAccessibility="no" />;
}

/** Logo, name, tagline and motto, at the top of the screens before logging in. `title` is for screen readers: the button says it too. */
export function Brand({ title }: { title: string }) {
  const { t } = useTranslation();
  const name = t("app.brand");
  return (
    <View style={styles.brand}>
      <Mark width={96} />
      <Text size="brand" bold style={styles.name} accessibilityRole="header" accessibilityLabel={`${name}: ${title}`}>
        {name}
      </Text>
      <Text color="textMuted" style={styles.center}>
        {t("app.tagline")}
      </Text>
      <Text size="sm" color="primary" style={[styles.center, styles.motto]}>
        {t("app.motto")}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  brand: { alignItems: "center", paddingTop: spacing.xl, paddingBottom: spacing.md },
  name: { marginTop: spacing.md, letterSpacing: -0.5, lineHeight: fontSize.brand * 1.25, textAlign: "center" },
  center: { textAlign: "center" },
  motto: { marginTop: spacing.xs },
});
