import { errorText, useAuth } from "@aqua-eq8/client";
import { useState } from "react";
import { useTranslation } from "react-i18next";

/** Where signed-in users land. The dashboard itself is US-04. */
export function DashboardScreen() {
  const { t } = useTranslation();
  const { session, signOut } = useAuth();
  const [leaving, setLeaving] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  if (!session) return null;

  async function leave() {
    if (leaving) return;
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
    <main className="page">
      <p className="brand">{t("app.name")}</p>
      <h1 className="break">{t("home.welcome", { name: session.user.name })}</h1>
      <p className="break">{t("home.signedInAs", { email: session.user.email })}</p>
      {failure !== undefined && (
        <p role="alert" className="failure">
          {errorText(t, failure)}
        </p>
      )}
      <button type="button" className="button secondary" aria-disabled={leaving} onClick={() => void leave()}>
        {leaving ? t("home.signingOut") : t("home.signOut")}
      </button>
    </main>
  );
}
