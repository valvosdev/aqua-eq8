import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useApi } from "../api";
import { Message } from "../components/Message";

export function StartScreen() {
  const { t } = useTranslation();
  const api = useApi();
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => api.health().then(() => true),
    retry: false,
    networkMode: "always", // a server on the local network answers without internet
  });

  return (
    <main className="page">
      <p className="brand">{t("app.name")}</p>
      <h1>{t("start.title")}</h1>
      <p>{t("start.body")}</p>
      <div className="actions">
        <Link className="button" to="/sign-in">
          {t("start.signIn")}
        </Link>
        <Link className="button secondary" to="/sign-up">
          {t("start.createAccount")}
        </Link>
      </div>
      {health.isError ? (
        <Message
          title={t("connection.failedTitle")}
          body={t("connection.failedBody")}
          action={{ label: t("connection.retry"), busy: health.isFetching, run: () => void health.refetch() }}
        />
      ) : (
        <p role="status" className="muted">
          {health.isPending ? t("connection.checking") : t("start.connected")}
        </p>
      )}
    </main>
  );
}
