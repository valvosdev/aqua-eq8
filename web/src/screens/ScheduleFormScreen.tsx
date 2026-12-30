import {
  describeDays, errorText, findOverlap, formatClock, formatDuration, isSetUp, maxMinutes, totalSeconds, useAuth, useGarden, useScheduleForm, useSnapshot,
  WEEK, zoneName,
  type DashboardSnapshot, type DashboardSource, type Schedule,
} from "@aqua-eq8/client";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { Field } from "../components/Field";
import { Message } from "../components/Message";
import { TopBar } from "../components/TopBar";
import { useVisible } from "../useVisible";

/** Sets up or changes one schedule. */
export function ScheduleFormScreen() {
  const { t } = useTranslation();
  const slot = Number(useParams().slot);
  const { session } = useAuth();
  const { source } = useGarden();
  const { snapshot, error, retry } = useSnapshot(source, useVisible());
  const schedule = snapshot?.schedules?.find((each) => each.slot === slot);
  if (session?.account.role === "VIEWER" || (snapshot && !schedule)) return <Navigate to="/schedules" replace />;
  return (
    <>
      <TopBar title={t("schedules.number", { slot })} />
      <main className="page">
        <Link className="text-link" to="/schedules">
          {t("common.back")}
        </Link>
        {snapshot && schedule ? (
          <Form key={slot} schedule={schedule} snapshot={snapshot} source={source} />
        ) : error ? (
          <Message
            title={t("schedules.failedTitle")}
            body={errorText(t, error)}
            action={{ label: t("connection.retry"), busy: false, run: retry }}
          />
        ) : (
          <p role="status" className="muted late">
            {t("schedules.loading")}
          </p>
        )}
      </main>
    </>
  );
}

function Form({ schedule, snapshot: { zones, schedules = [] }, source }: { schedule: Schedule; snapshot: DashboardSnapshot; source: DashboardSource }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const form = useScheduleForm(source, schedule, zones);
  const { values, problems, plan } = form;
  const [clearing, setClearing] = useState(false);
  const element = useRef<HTMLFormElement>(null);
  const ids = { days: useId(), steps: useId() };
  const { slot } = schedule;
  const [wasSetUp] = useState(isSetUp(schedule));
  const busy = form.saving || form.clearing;
  const overlap = findOverlap(plan, slot, schedules);
  const problem = (field: keyof typeof problems) => problems[field] && errorText(t, problems[field]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await form.submit();
    if (result === "saved") void navigate("/schedules");
    else if (result) {
      const name = typeof result === "object" ? `minutes-${result.step}` : result;
      const target = element.current?.querySelector<HTMLElement>(`[name="${name}"], [data-first="${name}"]`);
      target?.focus();
    }
  }

  async function clear() {
    setClearing(false);
    if ((await form.clear()) === "saved") void navigate("/schedules");
  }

  return (
    <>
      {form.hasButton && <p className="muted">{t("scheduleForm.button")}</p>}
      <form className="form" ref={element} onSubmit={(event) => void submit(event)} noValidate>
        <Field
          label={t("scheduleForm.name")}
          hint={t("scheduleForm.nameHint")}
          name="name"
          autoComplete="off"
          required
          value={values.name}
          error={problem("name")}
          onChange={(event) => form.changeName(event.target.value)}
          onBlur={() => form.leave("name")}
        />
        <Field
          label={t("scheduleForm.startTime")}
          hint={t(form.hasButton ? "scheduleForm.startTimeHintButton" : "scheduleForm.startTimeHint")}
          name="startTime"
          type="time"
          required={!form.hasButton}
          value={values.startTime}
          error={problem("startTime")}
          onChange={(event) => form.changeStartTime(event.target.value)}
          onBlur={() => form.leave("startTime")}
        />
        <fieldset aria-describedby={ids.days}>
          <legend>{t("scheduleForm.days")}</legend>
          <div className="chips">
            {WEEK.map((day, i) => (
              <label key={day} className="chip">
                <input
                  type="checkbox"
                  data-first={i === 0 ? "days" : undefined}
                  aria-label={t(`days.long.${day}`)}
                  checked={values.days.includes(day)}
                  onChange={() => form.toggleDay(day)}
                />
                {t(`days.short.${day}`)}
              </label>
            ))}
          </div>
          <p id={ids.days} className={problems.days ? "note error" : "note"} aria-live="polite">
            {problem("days") ?? (values.days.length > 0 && describeDays(t, values.days))}
          </p>
        </fieldset>
        <fieldset aria-describedby={ids.steps}>
          <legend>{t("scheduleForm.zones")}</legend>
          <p className="muted small">{t("scheduleForm.zonesHint")}</p>
          {values.steps.length > 0 && (
            <ol className="rows steps">
              {values.steps.map((step, i) => {
                const zone = zoneName(t, zones, step.zoneNumber);
                const wrong = form.wrongSteps.has(step.id);
                return (
                  <li key={step.id} className="step">
                    <span className="step-name break">{zone}</span>
                    <span className="step-minutes">
                      <input
                        name={`minutes-${step.id}`}
                        inputMode="numeric"
                        autoComplete="off"
                        aria-label={t("scheduleForm.minutes", { zone })}
                        aria-invalid={wrong}
                        aria-describedby={wrong ? `step-${step.id}-note` : undefined}
                        value={step.minutes}
                        onChange={(event) => form.changeMinutes(step.id, event.target.value)}
                        onBlur={() => form.leaveStep(step)}
                      />{" "}
                      {t("scheduleForm.minutesShort")}
                    </span>
                    <span className="step-actions">
                      {i > 0 && (
                        <button type="button" className="link" aria-label={t("scheduleForm.moveUpNamed", { zone })} onClick={() => form.moveUp(step.id)}>
                          {t("scheduleForm.moveUp")}
                        </button>
                      )}
                      <button type="button" className="link" aria-label={t("scheduleForm.removeNamed", { zone })} onClick={() => form.removeStep(step.id)}>
                        {t("scheduleForm.remove")}
                      </button>
                    </span>
                    {wrong && (
                      <span id={`step-${step.id}-note`} className="failure small step-note">
                        {t("errors.schedule_minutes_invalid", { count: maxMinutes(zones, step.zoneNumber) })}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          <p id={ids.steps} className={problems.steps ? "note error" : "note"} aria-live="polite">
            {problem("steps") ??
              (form.full ? t("scheduleForm.full") : plan.steps.length > 0 && t("scheduleForm.total", { duration: formatDuration(t, totalSeconds(plan) * 1000) }))}
          </p>
          {!form.full && (
            <div className="chips" role="group" aria-label={t("scheduleForm.add")}>
              {zones
                .filter((zone) => !zone.isMaster)
                .map((zone, i) => (
                  <button
                    key={zone.number}
                    type="button"
                    className="chip"
                    data-first={i === 0 ? "steps" : undefined}
                    aria-label={t("scheduleForm.addNamed", { zone: zone.name })}
                    onClick={() => form.addZone(zone.number)}
                  >
                    {`+ ${zone.name}`}
                  </button>
                ))}
            </div>
          )}
        </fieldset>
        <Field
          label={t("scheduleForm.pause")}
          name="pause"
          inputMode="numeric"
          autoComplete="off"
          value={values.pause}
          error={problem("pause")}
          onChange={(event) => form.changePause(event.target.value)}
          onBlur={() => form.leave("pause")}
        />
        <div aria-live="polite">
          {overlap && (
            <p className="warning">
              {overlap.skipped === "this"
                ? t("scheduleForm.overlapThis", { name: overlap.other.name, time: formatClock(plan.startTime!) })
                : t("scheduleForm.overlapOther", { name: overlap.other.name, time: formatClock(overlap.other.startTime!) })}
            </p>
          )}
        </div>
        {form.failure !== undefined && (
          <p role="alert" className="failure">
            {errorText(t, form.failure)}
          </p>
        )}
        <div className="actions">
          <button className="button" aria-disabled={busy}>
            {form.saving ? t("scheduleForm.busy") : t("scheduleForm.save")}
          </button>
          {wasSetUp && (
            <button type="button" className="button secondary" aria-disabled={busy} onClick={() => !busy && setClearing(true)}>
              {form.clearing ? t("scheduleForm.clearing") : t("scheduleForm.clear")}
            </button>
          )}
        </div>
      </form>
      {clearing && <ClearDialog name={schedule.name} onClear={() => void clear()} onClose={() => setClearing(false)} />}
    </>
  );
}

function ClearDialog({ name, onClear, onClose }: { name: string; onClear: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    keep.current?.focus();
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby="clear-title" aria-describedby="clear-body" onClose={onClose}>
      <div className="form">
        <h2 id="clear-title" className="break">
          {t("scheduleForm.clearQuestion", { name })}
        </h2>
        <p id="clear-body">{t("scheduleForm.clearBody")}</p>
        <div className="actions">
          <button type="button" className="button danger" onClick={onClear}>
            {t("scheduleForm.clear")}
          </button>
          <button type="button" ref={keep} className="button secondary" onClick={() => dialog.current?.close()}>
            {t("scheduleForm.keep")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
