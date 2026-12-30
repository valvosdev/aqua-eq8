import { useAuth } from "@aqua-eq8/client";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/Button";
import { Failure } from "../../components/Failure";
import { MenuScreen } from "../../components/MenuScreen";
import { Text } from "../../components/Text";

/** Who is signed in, and the way out. */
export default function ProfileScreen() {
  const { t } = useTranslation();
  const { session, signOut } = useAuth();
  const [leaving, setLeaving] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  if (!session) return null;

  async function leave() {
    setLeaving(true);
    setFailure(undefined);
    try {
      await signOut();
    } catch (error) {
      setFailure(error);
      setLeaving(false);
    }
  }

  return (
    <MenuScreen title={t("account.title")}>
      <Text bold>{session.user.name}</Text>
      <Text>{t("account.signedInAs", { email: session.user.email })}</Text>
      <Failure error={failure} />
      <Button
        kind="secondary"
        label={leaving ? t("account.signingOut") : t("account.signOut")}
        busy={leaving}
        onPress={() => void leave()}
      />
    </MenuScreen>
  );
}
