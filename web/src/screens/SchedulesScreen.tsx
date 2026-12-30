import {
  describePlan, errorText, findOverlap, formatClock, formatWhen, isSetUp, showTimeZone, UNCONFIRMED_MS, useAuth, useCountdown, useGarden, useScheduleSwitch,
  useSnapshot,
  type DashboardSnapshot, type DashboardSource, type Schedule,
} from "@aqua-eq8/client";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Message } from "../components/Message";
import { TopBar } from "../components/TopBar";
import { useVisible } from "../useVisible";

/** The controller's four schedules. */
export function SchedulesScreen() {
  const { t } = useTranslation();
  const { source } = useGarden();
  const { snapshot, error, retry } = useSnapshot(source, useVisible());
  return (
    <>
      <TopBar title={t("schedules.title")} />
      <main className="page medium">
        <p>{t("schedules.intro")}</p>
        {error ? (
          <Message
            title={t("schedules.failedTitle")}
            body={errorText(t, error)}
            action={{ label: t("connection.retry"), busy: false, run: retry }}
          />
        ) : !snapshot ? (
          <Placeholders />
        ) : !snapshot.device ? (
          <section className="message">
            <h2>{t("dashboard.emptyTitle")}</h2>
            <p>{t("dashboard.emptyBody")}</p>
          </section>
        ) : (
          <List snapshot={snapshot} source={source} />
        )}
      </main>
    </>
  );
}

function List({ snapshot, source }: { snapshot: DashboardSnapshot; source: DashboardSource }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const { toggle, busy, failures } = useScheduleSwitch(source);
  const { schedules, live, updatedAt } = snapshot;
  if (!schedules) return <p className="message">{t("schedules.unavailable")}</p>;
  const canChange = session?.account.role !== "VIEWER";
  return (
    <>
      {snapshot.device?.location && (
        <p className="muted break">
          {t("schedules.timeZone", { location: snapshot.device.location.name, timeZone: showTimeZone(snapshot.device.location.timeZone) })}
        </p>
      )}
      {!live && (
        <p role="status" className="muted">
          {t("dashboard.stale", { when: formatWhen(t, updatedAt) })}
        </p>
      )}
      {schedules.some(({ status, waitingSince }) => status === "waiting" && !waitingSince) && (
        <p className="message">{t("schedules.neverReported")}</p>
      )}
      {!canChange && <p className="muted">{t("schedules.viewer")}</p>}
      <ul className="rows">
        {schedules.map((schedule) => (
          <Row
            key={schedule.slot}
            schedule={schedule}
            snapshot={snapshot}
            canChange={canChange}
            busy={busy[schedule.slot] === true}
            failure={failures[schedule.slot]}
            onToggle={() => void toggle(schedule)}
          />
        ))}
      </ul>
    </>
  );
}

interface RowProps {
  schedule: Schedule;
  snapshot: DashboardSnapshot;
  canChange: boolean;
  busy: boolean;
  failure: unknown;
  onToggle: () => void;
}

function Row({ schedule, snapshot, canChange, busy, failure, onToggle }: RowProps) {
  const { t } = useTranslation();
  const { slot, name, isActive } = schedule;
  const number = t("schedules.number", { slot });
  const path = `/schedules/${slot}`;
  if (!isSetUp(schedule)) {
    return (
      <li className="row">
        <div>
          <h2>{number}</h2>
          <p className="muted">{t("schedules.notSetUp")}</p>
          <Waiting schedule={schedule} />
        </div>
        {canChange && (
          <Link className="button secondary" to={path} aria-label={t("schedules.setUpNamed", { slot })}>
            {t("schedules.setUp")}
          </Link>
        )}
      </li>
    );
  }
  const { when, zones, total } = describePlan(t, schedule, snapshot.zones);
  const overlap = findOverlap(schedule, slot, snapshot.schedules ?? []);
  return (
    <li className="row">
      <div>
        <p className="muted small">{number}</p>
        <h2 className="break">{name}</h2>
        <p>{when}</p>
        <p>{zones}</p>
        <p className="muted">{total}</p>
        {!isActive && !canChange && <p className="muted">{t("schedules.isOff")}</p>}
        {overlap?.skipped === "this" && (
          <p className="warning">
            {t("schedules.skipped", { name: overlap.other.name, time: formatClock(schedule.startTime!) })}
          </p>
        )}
        <Waiting schedule={schedule} />
        {failure !== undefined && (
          <p role="alert" className="failure">
            {errorText(t, failure)}
          </p>
        )}
      </div>
      {canChange && (
        <div className="row-actions">
          <button
            type="button"
            role="switch"
            className="switch"
            aria-checked={isActive}
            aria-label={t("schedules.switch", { name })}
            aria-disabled={busy}
            onClick={() => !busy && onToggle()}
          />
          <Link className="button secondary" to={path} aria-label={t("schedules.changeNamed", { name })}>
            {t("schedules.change")}
          </Link>
        </div>
      )}
    </li>
  );
}

/** Whether the controller has the schedule. Nothing if it has. */
function Waiting({ schedule: { status, waitingSince } }: { schedule: Schedule }) {
  const { t } = useTranslation();
  const left = useCountdown(waitingSince ? Date.parse(waitingSince) + UNCONFIRMED_MS : 0);
  const text = status === "waiting" && waitingSince ? t(left > 0 ? "schedules.waiting" : "schedules.unconfirmed") : "";
  return (
    <p role="status" className="muted small">
      {text}
    </p>
  );
}

function Placeholders() {
  const { t } = useTranslation();
  return (
    <>
      <p role="status" className="sr-only">
        {t("schedules.loading")}
      </p>
      <ul className="rows" aria-hidden="true">
        {[1, 2, 3, 4].map((slot) => (
          <li key={slot} className="row">
            <div className="placeholder" style={{ height: "5rem" }} />
          </li>
        ))}
      </ul>
    </>
  );
}
