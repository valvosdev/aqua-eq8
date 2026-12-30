import { useAuth } from "@aqua-eq8/client";
import { useTranslation } from "react-i18next";

/** For an account without a controller: what to do about it. */
export function NoController() {
  const { t } = useTranslation();
  const isOwner = useAuth().session?.account.role === "OWNER";
  return (
    <section className="message">
      <h2>{t("dashboard.emptyTitle")}</h2>
      <p>{t(isOwner ? "dashboard.emptyBodyWeb" : "dashboard.emptyBodyMember")}</p>
    </section>
  );
}
