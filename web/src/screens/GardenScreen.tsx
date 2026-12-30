import {
  describeConnection, errorText, formatWhen, showTimeZone, useAuth, useGarden, usePlaces, useSnapshot,
  type DashboardSnapshot, type DashboardSource,
} from "@aqua-eq8/client";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Message } from "../components/Message";
import { NoController } from "../components/NoController";
import { TopBar } from "../components/TopBar";
import { useVisible } from "../useVisible";

/** The controller, its zones and the locations: what is set up once, and not needed every day. */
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
        {snapshot && !error && <Locations source={source} />}
      </main>
    </>
  );
}

function Controller({ snapshot, device }: { snapshot: DashboardSnapshot; device: NonNullable<DashboardSnapshot["device"]> }) {
  const { t } = useTranslation();
  const role = useAuth().session?.account.role;
  return (
    <section className="card">
      <h2 className="break">{device.name}</h2>
      <p>{describeConnection(t, snapshot)}</p>
      <p className="muted small">
        {device.lastSeenAt ? t("dashboard.lastReport", { when: formatWhen(t, device.lastSeenAt) }) : t("dashboard.noReport")}
      </p>
      {device.location ? (
        <p className="muted small break">{t("garden.at", { location: device.location.name })}</p>
      ) : (
        role === "OWNER" && <p className="small">{t("garden.noLocation")}</p>
      )}
      {device.location && device.clockWaiting && <p className="small">{t("garden.clockWaiting")}</p>}
      <p className="muted small">{t("garden.zones", { count: snapshot.zones.length })}</p>
      <div className="actions">
        {role !== "VIEWER" && (
          <Link className="text-link" to="/garden/zones">
            {t("zoneNames.open")}
          </Link>
        )}
        {role === "OWNER" && (
          <Link className="text-link" to="/garden/move">
            {t(device.location ? "garden.move" : "garden.setLocation")}
          </Link>
        )}
      </div>
    </section>
  );
}

function Locations({ source }: { source: DashboardSource }) {
  const { t } = useTranslation();
  const isOwner = useAuth().session?.account.role === "OWNER";
  const { places, error, retry } = usePlaces(source, useVisible());
  return (
    <section aria-labelledby="locations" className="stack">
      <h2 id="locations">{t("locations.title")}</h2>
      <p className="muted">{t("locations.intro")}</p>
      {error ? (
        <Message title={t("locations.failedTitle")} body={errorText(t, error)} action={{ label: t("connection.retry"), busy: false, run: retry }} />
      ) : !places ? (
        <p role="status" className="muted late">
          {t("locations.loading")}
        </p>
      ) : (
        <>
          {places.locations.length === 0 ? (
            <p>{t("locations.none")}</p>
          ) : (
            <ul className="rows">
              {places.locations.map(({ id, name, address, timeZone }) => (
                <li key={id} className="place">
                  <div>
                    <p className="break">
                      <strong>{name}</strong>
                    </p>
                    {address && <p className="break">{address}</p>}
                    <p className="muted small">{showTimeZone(timeZone)}</p>
                  </div>
                  {isOwner && (
                    <Link className="text-link" to={`/garden/locations/${id}`} aria-label={t("locations.changeNamed", { name })}>
                      {t("locations.change")}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
          {isOwner && (
            <Link className="text-link" to="/garden/locations/new">
              {t("locations.add")}
            </Link>
          )}
        </>
      )}
    </section>
  );
}
