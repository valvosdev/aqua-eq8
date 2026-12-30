import { errorText, showTimeZone, useAuth, useGarden, useMove, usePlaces, useSnapshot, type Location } from "@aqua-eq8/client";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate } from "react-router";
import { Message } from "../components/Message";
import { TopBar } from "../components/TopBar";
import { useVisible } from "../useVisible";

/** Says where the controller stands. */
export function MoveScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { session } = useAuth();
  const { source } = useGarden();
  const visible = useVisible();
  const { snapshot } = useSnapshot(source, visible);
  const { places, error, retry } = usePlaces(source, visible);
  const { move, busy, failure } = useMove(source);
  const device = snapshot?.device;
  if (session?.account.role !== "OWNER" || device === null) return <Navigate to="/garden" replace />;

  async function choose(to: Location) {
    if (!busy && (await move(to))) void navigate("/garden");
  }

  return (
    <>
      <TopBar title={t("locations.moveTitle")} />
      <main className="page medium">
        <Link className="text-link" to="/garden">
          {t("common.back")}
        </Link>
        {places && device ? (
          <>
            <p className="break">{t("locations.moveIntro", { name: device.name })}</p>
            <ul className="rows">
              {places.locations.map((each) => (
                <li key={each.id} className="place">
                  <div>
                    <p className="break">
                      <strong>{each.name}</strong>
                    </p>
                    <p className="muted small">{showTimeZone(each.timeZone)}</p>
                  </div>
                  {each.id === device.location?.id ? (
                    <p>{t("locations.isHere")}</p>
                  ) : (
                    <button
                      type="button"
                      className="button secondary"
                      aria-disabled={busy}
                      aria-label={t("locations.chooseNamed", { name: each.name })}
                      onClick={() => void choose(each)}
                    >
                      {t("locations.choose")}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {failure !== undefined && (
              <p role="alert" className="failure">
                {errorText(t, failure)}
              </p>
            )}
            <Link className="text-link" to="/garden/locations/new">
              {t("locations.add")}
            </Link>
          </>
        ) : error ? (
          <Message title={t("locations.failedTitle")} body={errorText(t, error)} action={{ label: t("connection.retry"), busy: false, run: retry }} />
        ) : (
          <p role="status" className="muted late">
            {t("locations.loading")}
          </p>
        )}
      </main>
    </>
  );
}
