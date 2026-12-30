import { useAuth } from "@aqua-eq8/client";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Button } from "./Button";
import { Card } from "./Card";
import { Text } from "./Text";

/** For an account without a controller: what to do about it. */
export function NoController() {
  const { t } = useTranslation();
  const router = useRouter();
  const isOwner = useAuth().session?.account.role === "OWNER";
  return (
    <Card>
      <Text size="lg" bold accessibilityRole="header">
        {t("dashboard.emptyTitle")}
      </Text>
      <Text>{t(isOwner ? "dashboard.emptyBody" : "dashboard.emptyBodyMember")}</Text>
      {isOwner && <Button label={t("setup.add")} onPress={() => router.navigate("/garden/setup", { withAnchor: true })} />}
    </Card>
  );
}
