import {
  DEFAULT_DURATION_MINUTES, DEMO_MODES, DURATIONS_MINUTES, describeActivity, errorText, formatControllerWhen, formatTimeLeft, formatWhen,
  isElsewhere, stateIcon, statusText, useAuth, useCountdown, useDashboard, useGarden, zoneIcon,
  type DashboardSnapshot, type DashboardSource, type DemoMode, type ZoneChange, type ZoneView,
} from "@aqua-eq8/client";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Mark } from "../components/Brand";
import { Icon } from "../components/Icon";
import { Message } from "../components/Message";
import { useVisible } from "../useVisible";

/** Where signed-in users land. Development builds can show made-up data instead of the real garden. */
export function DashboardScreen() {
  const { t } = useTranslation();
  const { source, demo: mode, setDemo: setMode } = useGarden();
  const demo = import.meta.env.DEV && (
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
  );
  return (
    <main className="page wide">
      <Garden key={mode ?? "real"} source={source} demo={demo} />
    </main>
  );
}

/** The controller and how it is doing. */
function Header({ snapshot, current }: { snapshot?: DashboardSnapshot; current: boolean }) {
  const { t } = useTranslation();
  const device = snapshot?.device;
  return (
    <header className="topbar device">
      <Mark />
      <div className="names">
        <h1>
          <span className="break">{device?.name ?? t("dashboard.title")}</span>
          {device && <span className={current ? "dot on" : "dot"} aria-hidden="true" />}
        </h1>
        {device && (
          <p className="muted small">
            {device.online === false
              ? t("dashboard.offline")
              : !snapshot.live
                ? t("dashboard.stale", { when: formatWhen(t, snapshot.updatedAt) })
                : device.online
                  ? t("dashboard.online")
                  : t("dashboard.live")}
          </p>
        )}
      </div>
      <nav className="links">
        <Link className="text-link" to="/schedules">
          {t("schedules.title")}
        </Link>
        <Link className="text-link" to="/account">
          {t("account.title")}
        </Link>
      </nav>
    </header>
  );
}

function Next({ nextRun }: { nextRun: DashboardSnapshot["nextRun"] }) {
  const { t } = useTranslation();
  if (nextRun === undefined) return null;
  return (
    <p className="next small">
      {nextRun
        ? `${t("dashboard.next", { when: formatControllerWhen(t, nextRun.startsAt, nextRun.utcOffsetSeconds) })} · ${nextRun.scheduleName}`
        : t("dashboard.noNextRun")}
      {nextRun && isElsewhere(nextRun) && <span className="muted">{` (${t("dashboard.controllerTime")})`}</span>}
    </p>
  );
}

function Garden({ source, demo }: { source: DashboardSource; demo: ReactNode }) {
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
      <>
        <Header current={false} />
        <Message
          title={t("dashboard.failedTitle")}
          body={errorText(t, error)}
          action={{ label: t("connection.retry"), busy: false, run: garden.retry }}
        />
        {demo}
      </>
    );
  }
  if (!snapshot) {
    return (
      <>
        <Header current={false} />
        <Placeholders />
        {demo}
      </>
    );
  }
  if (!snapshot.device) {
    return (
      <>
        <Header current={false} />
        <section className="message">
          <h2>{t("dashboard.emptyTitle")}</h2>
          <p>{t(session?.account.role === "OWNER" ? "dashboard.emptyBodyWeb" : "dashboard.emptyBodyMember")}</p>
        </section>
        {demo}
      </>
    );
  }
  const { online, lastSeenAt } = snapshot.device;
  const offline = online === false;
  return (
    <>
      <p role="status" className="sr-only">
        {said}
      </p>
      <Header snapshot={snapshot} current={current} />
      <Next nextRun={snapshot.nextRun} />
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
      <div className={snapshot.activity ? "columns" : undefined}>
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
        {snapshot.activity && <Activity snapshot={snapshot} />}
      </div>
      {demo}
      {/* Stays on screen, so that the water can always be stopped. */}
      <section className="stopbar">
        {garden.stopAllFailure !== undefined && (
          <p role="alert" className="failure">
            {errorText(t, garden.stopAllFailure)}
          </p>
        )}
        <button
          type="button"
          className="button danger full"
          aria-disabled={!canStop || garden.stoppingAll}
          aria-describedby={canStop ? undefined : "why-not"}
          onClick={() => canStop && void garden.stopAll()}
        >
          {garden.stoppingAll ? t("dashboard.stoppingAll") : t("dashboard.stopAll")}
        </button>
      </section>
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
  const status = statusText(t, zone);
  const running = zone.state !== "off";
  const busy = zone.status === "starting" || zone.status === "stopping";
  const enabled = running ? canStop : current;
  const label = running ? t("zone.stop") : t("zone.start");
  return (
    <li className="zone" data-status={current ? zone.status : "unknown"}>
      <Icon name={zoneIcon(zone)} className="plant" />
      <div className="words">
        <h3 className="break">{zone.name}</h3>
        <p className="status small">
          <Icon name={stateIcon(zone)} className="state" />
          {current || zone.state === "unknown" ? status : t("zone.lastKnown", { status })}
        </p>
        {zone.isMaster && <p className="muted small">{t("zone.masterNote")}</p>}
        {/* No countdown for an old state: nobody knows whether the water still runs. */}
        {!zone.isMaster && current && zone.status === "on" && (
          <p className="left small tabular">{zone.endsAt ? formatTimeLeft(t, seconds) : t("zone.noEnd")}</p>
        )}
        {zone.failure !== undefined && (
          <p role="alert" className="failure small">
            {errorText(t, zone.failure)}
          </p>
        )}
      </div>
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

function Activity({ snapshot: { activity = [], zones } }: { snapshot: DashboardSnapshot }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  return (
    <section className="card aside">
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
        <div className="columns">
          <ul className="zones below-title">
            {Array.from({ length: 8 }, (_, i) => (
              <li key={i} className="zone placeholder" />
            ))}
          </ul>
          <div className="card aside placeholder" style={{ height: "16rem" }} />
        </div>
      </div>
    </>
  );
}
