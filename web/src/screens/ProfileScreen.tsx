import { errorText, useAuth } from "@aqua-eq8/client";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { TopBar } from "../components/TopBar";

/** Who is signed in, and the way out. */
export function ProfileScreen() {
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
    <>
      <TopBar title={t("account.title")} />
      <main className="page">
        <p className="break"><strong>{session.user.name}</strong></p>
        <p className="break">{t("account.signedInAs", { email: session.user.email })}</p>
        {failure !== undefined && (
          <p role="alert" className="failure">
            {errorText(t, failure)}
          </p>
        )}
        <button type="button" className="button secondary" aria-disabled={leaving} onClick={() => void leave()}>
          {leaving ? t("account.signingOut") : t("account.signOut")}
        </button>
      </main>
    </>
  );
}
