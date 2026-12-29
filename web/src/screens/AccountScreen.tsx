import { errorText, useAuth } from "@aqua-eq8/client";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

/** Who is signed in, and the way out. */
export function AccountScreen() {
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
      <Link className="text-link" to="/dashboard">
        {t("common.back")}
      </Link>
      <h1>{t("account.title")}</h1>
      <p className="break">{session.user.name}</p>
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
  );
}
