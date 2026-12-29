import { useTranslation } from "react-i18next";
import { Link } from "react-router";

export function NotFoundScreen() {
  const { t } = useTranslation();
  return (
    <main className="page">
      <h1>{t("notFound.title")}</h1>
      <p>
        <Link to="/">{t("notFound.home")}</Link>
      </p>
    </main>
  );
}
