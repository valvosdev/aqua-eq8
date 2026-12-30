import {
  DEFAULT_DURATION_MINUTES, DEMO_MODES, DURATIONS_MINUTES, describeActivity, errorText, formatControllerWhen, formatCountdown, formatWhen,
  isElsewhere, useAuth, useCountdown, useDashboard, useGarden,
  type DashboardSnapshot, type DashboardSource, type DemoMode, type ZoneChange, type ZoneView,
} from "@aqua-eq8/client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Message } from "../components/Message";
import { useVisible } from "../useVisible";

/** Where signed-in users land. Development builds can show made-up data instead of the real garden. */
export function DashboardScreen() {
  const { t } = useTranslation();
  const { source, demo: mode, setDemo: setMode } = useGarden();
  return (
    <main className="page wide">
      <header className="topbar">
        <p className="brand">{t("app.name")}</p>
        <nav className="links">
          <Link className="text-link" to="/schedules">
            {t("schedules.title")}
          </Link>
          <Link className="text-link" to="/account">
            {t("account.title")}
          </Link>
        </nav>
      </header>
      <h1>{t("dashboard.title")}</h1>
      {import.meta.env.DEV && (
        <div className="demo">
          {mode && (
            <p>
              <strong className="badge">{t("demo.label")}</strong> {t("demo.body")}
            </p>
          )}
          <label>
            {t("demo.state")}{" "}
            <select value={mode ?? ""} onChange={(event) => setMode((event.target.value || undefined) as DemoMode | undefined)}>
              <option value="">{t("demo.modes.off")}</option>
              {DEMO_MODES.map((each) => (
                <option key={each} value={each}>
                  {t(`demo.modes.${each}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <Garden key={mode ?? "real"} source={source} />
    </main>
  );
}

function Garden({ source }: { source: DashboardSource }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const [said, setSaid] = useState("");
  const say = (changes: ZoneChange[]) =>
    setSaid(changes.map(({ zone, status }) => t("zone.changed", { zone, status: t(`zone.status.${status}`) })).join(". "));
  const garden = useDashboard(source, say, useVisible());
  const [choosing, setChoosing] = useState<ZoneView>();
  const { snapshot, error, zones, current, canStop } = garden;

  if (error) {
    return (
      <Message
        title={t("dashboard.failedTitle")}
        body={errorText(t, error)}
        action={{ label: t("connection.retry"), busy: false, run: garden.retry }}
      />
    );
  }
  if (!snapshot) return <Placeholders />;
  if (!snapshot.device) {
    return (
      <section className="message">
        <h2>{t("dashboard.emptyTitle")}</h2>
        <p>{t(session?.account.role === "OWNER" ? "dashboard.emptyBodyWeb" : "dashboard.emptyBodyMember")}</p>
      </section>
    );
  }
  const { name, online, lastSeenAt } = snapshot.device;
  const offline = online === false;
  const hasAside = snapshot.nextRun !== undefined || snapshot.activity !== undefined;
  return (
    <>
      <p role="status" className="sr-only">
        {said}
      </p>
      <section className="device" aria-label={name}>
        <div>
          <h2>{name}</h2>
          <p className={current ? "online" : "muted"}>
            <span className="dot" aria-hidden="true" />
            {offline
              ? t("dashboard.offline")
              : !snapshot.live
                ? t("dashboard.stale", { when: formatWhen(t, snapshot.updatedAt) })
                : online
                  ? t("dashboard.online")
                  : t("dashboard.live")}
          </p>
          {/* A controller that doesn't say whether it is online: then its last report is all there is to know. */}
          {online === null && (
            <p className="muted small" id={snapshot.live ? undefined : "why-not"}>
              {!snapshot.live
                ? t("dashboard.staleNote")
                : lastSeenAt
                  ? t("dashboard.lastReport", { when: formatWhen(t, lastSeenAt) })
                  : t("dashboard.noReport")}
            </p>
          )}
        </div>
        <button
          type="button"
          className="button danger"
          aria-disabled={!canStop || garden.stoppingAll}
          aria-describedby={canStop ? undefined : "why-not"}
          onClick={() => canStop && void garden.stopAll()}
        >
          {garden.stoppingAll ? t("dashboard.stoppingAll") : t("dashboard.stopAll")}
        </button>
        {garden.stopAllFailure !== undefined && (
          <p role="alert" className="failure">
            {errorText(t, garden.stopAllFailure)}
          </p>
        )}
      </section>
      {offline && (
        <section className="message" id="why-not">
          {lastSeenAt && (
            <p>
              <strong>{t("dashboard.lastSeen", { when: formatWhen(t, lastSeenAt) })}</strong>
            </p>
          )}
          <p>{t("dashboard.offlineNote")}</p>
        </section>
      )}
      <div className={hasAside ? "columns" : undefined}>
        <section aria-labelledby="zones">
          <div className="topbar">
            <h2 id="zones">{t("dashboard.zones")}</h2>
            {session?.account.role !== "VIEWER" && (
              <Link className="text-link" to="/zones">
                {t("zoneNames.open")}
              </Link>
            )}
          </div>
          <ul className="zones">
            {zones.map((zone) => (
              <ZoneTile
                key={zone.number}
                zone={zone}
                current={current}
                canStop={canStop}
                onStart={() => setChoosing(zone)}
                onStop={() => void garden.stop(zone.number)}
              />
            ))}
          </ul>
        </section>
        {hasAside && <Aside snapshot={snapshot} />}
      </div>
      {choosing && (
        <DurationDialog
          zone={choosing.name}
          onClose={() => setChoosing(undefined)}
          onStart={(minutes) => void garden.start(choosing.number, minutes)}
        />
      )}
    </>
  );
}

interface TileProps {
  zone: ZoneView;
  /** False: the state is only the last known one, and the zone can't be started. */
  current: boolean;
  canStop: boolean;
  onStart: () => void;
  onStop: () => void;
}

function ZoneTile({ zone, current, canStop, onStart, onStop }: TileProps) {
  const { t } = useTranslation();
  const seconds = useCountdown(zone.endsAt ? Date.parse(zone.endsAt) : 0);
  const status = t(`zone.status.${zone.status}`);
  const running = zone.state !== "off";
  const busy = zone.status === "starting" || zone.status === "stopping";
  const number = t("zone.number", { number: zone.number });
  const named = zone.name !== number;
  const enabled = running ? canStop : current;
  const label = running ? t("zone.stop") : t("zone.start");
  return (
    <li className="zone" data-status={current ? zone.status : "unknown"}>
      {(named || zone.isMaster) && (
        <p className="muted small">
          {named && number} {zone.isMaster && <span className="badge">{t("zone.master")}</span>}
        </p>
      )}
      <h3 className="break">{zone.name}</h3>
      <p className="status">
        <span className="drop" aria-hidden="true" />
        {current || zone.state === "unknown" ? status : t("zone.lastKnown", { status })}
      </p>
      {/* No countdown for an old state: nobody knows whether the water still runs. */}
      <p className="muted small tabular">
        {zone.isMaster
          ? t("zone.masterNote")
          : current && zone.status === "on" && (zone.endsAt ? t("zone.timeLeft", { time: formatCountdown(seconds) }) : t("zone.noEnd"))}
      </p>
      {zone.failure !== undefined && (
        <p role="alert" className="failure small">
          {errorText(t, zone.failure)}
        </p>
      )}
      {!zone.isMaster && (
        <button
          type="button"
          className="button secondary"
          aria-label={running ? t("zone.stopNamed", { zone: zone.name }) : t("zone.startNamed", { zone: zone.name })}
          aria-disabled={!enabled || busy}
          aria-describedby={enabled ? undefined : "why-not"}
          onClick={() => enabled && !busy && (running ? onStop() : onStart())}
        >
          {label}
        </button>
      )}
    </li>
  );
}

function Aside({ snapshot: { nextRun, activity, zones } }: { snapshot: DashboardSnapshot }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  return (
    <div className="aside">
      {nextRun !== undefined && (
        <section className="card">
          <h2>{t("dashboard.nextRun")}</h2>
          {nextRun ? (
            <p>
              <strong>{formatControllerWhen(t, nextRun.startsAt, nextRun.utcOffsetSeconds)}</strong>
              <br />
              {nextRun.scheduleName}
              {isElsewhere(nextRun) && (
                <>
                  <br />
                  <span className="muted small">{t("dashboard.controllerTime")}</span>
                </>
              )}
            </p>
          ) : (
            <p className="muted">{t("dashboard.noNextRun")}</p>
          )}
        </section>
      )}
      {activity && (
        <section className="card">
          <h2>{t("dashboard.activity")}</h2>
          {activity.length === 0 && <p className="muted">{t("dashboard.noActivity")}</p>}
          <ul className="activity">
            {activity.map((run) => {
              const zone = zones.find(({ number }) => number === run.zoneNumber)?.name ?? t("zone.number", { number: run.zoneNumber });
              const { title, detail } = describeActivity(t, run, zone, session?.user.id);
              return (
                <li key={run.id}>
                  {title}
                  <br />
                  <span className="muted small">{detail}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

interface DialogProps {
  zone: string;
  onStart: (minutes: number) => void;
  onClose: () => void;
}

function DurationDialog({ zone, onStart, onClose }: DialogProps) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [minutes, setMinutes] = useState<number>(DEFAULT_DURATION_MINUTES);
  useEffect(() => {
    dialog.current?.showModal();
    // The browser would take the first choice, not the chosen one.
    dialog.current?.querySelector<HTMLInputElement>("input:checked")?.focus();
  }, []);

  function start(event: FormEvent) {
    event.preventDefault();
    dialog.current?.close(); // gives the focus back to the zone's button
    onStart(minutes);
  }

  return (
    <dialog ref={dialog} aria-labelledby="duration-title" onClose={onClose}>
      <form onSubmit={start}>
        <h2 id="duration-title">{t("duration.title", { zone })}</h2>
        <fieldset>
          <legend>{t("duration.question")}</legend>
          {DURATIONS_MINUTES.map((each) => (
            <label key={each} className="choice">
              <input type="radio" name="minutes" value={each} checked={each === minutes} onChange={() => setMinutes(each)} />
              {t("duration.minutes", { minutes: each })}
            </label>
          ))}
        </fieldset>
        <div className="actions">
          <button className="button">{t("duration.start")}</button>
          <button type="button" className="button secondary" onClick={() => dialog.current?.close()}>
            {t("duration.cancel")}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** The final layout without its content, so that nothing jumps when it arrives. */
function Placeholders() {
  const { t } = useTranslation();
  return (
    <>
      <p role="status" className="sr-only">
        {t("dashboard.loading")}
      </p>
      <div aria-hidden="true" data-testid="placeholders">
        <div className="device">
          <div className="placeholder" style={{ width: "10rem", height: "4.5rem" }} />
        </div>
        <div className="columns">
          <ul className="zones below-title">
            {Array.from({ length: 8 }, (_, i) => (
              <li key={i} className="zone placeholder" />
            ))}
          </ul>
          <div className="aside">
            <div className="card placeholder" style={{ height: "16rem" }} />
          </div>
        </div>
      </div>
    </>
  );
}
