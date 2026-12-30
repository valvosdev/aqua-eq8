import { describeConnection, errorText, formatWhen, useAuth, useGarden, useSnapshot, type DashboardSnapshot } from "@aqua-eq8/client";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Message } from "../components/Message";
import { NoController } from "../components/NoController";
import { TopBar } from "../components/TopBar";
import { useVisible } from "../useVisible";

/** The controller and its zones: what is set up once, and not needed every day. */
export function GardenScreen() {
  const { t } = useTranslation();
  const { source } = useGarden();
  const { snapshot, error, retry } = useSnapshot(source, useVisible());
  return (
    <>
      <TopBar title={t("garden.title")} />
      <main className="page medium">
        {error ? (
          <Message
            title={t("dashboard.failedTitle")}
            body={errorText(t, error)}
            action={{ label: t("connection.retry"), busy: false, run: retry }}
          />
        ) : !snapshot ? (
          <p role="status" className="muted late">
            {t("dashboard.loading")}
          </p>
        ) : snapshot.device ? (
          <Controller snapshot={snapshot} device={snapshot.device} />
        ) : (
          <NoController />
        )}
      </main>
    </>
  );
}

function Controller({ snapshot, device }: { snapshot: DashboardSnapshot; device: NonNullable<DashboardSnapshot["device"]> }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  return (
    <section className="card">
      <h2 className="break">{device.name}</h2>
      <p>{describeConnection(t, snapshot)}</p>
      <p className="muted small">
        {device.lastSeenAt ? t("dashboard.lastReport", { when: formatWhen(t, device.lastSeenAt) }) : t("dashboard.noReport")}
      </p>
      <p className="muted small">{t("garden.zones", { count: snapshot.zones.length })}</p>
      {session?.account.role !== "VIEWER" && (
        <Link className="text-link" to="/garden/zones">
          {t("zoneNames.open")}
        </Link>
      )}
    </section>
  );
}
