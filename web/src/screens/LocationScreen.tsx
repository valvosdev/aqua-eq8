import {
  errorText, groupTimeZones, showTimeZone, useAuth, useGarden, useLocationForm, usePlaces,
  type DashboardSource, type Location, type Places,
} from "@aqua-eq8/client";
import { useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Field } from "../components/Field";
import { Message } from "../components/Message";
import { TopBar } from "../components/TopBar";
import { useVisible } from "../useVisible";

/** One location, or a new one without an id in the address. */
export function LocationScreen() {
  const { t } = useTranslation();
  const { id } = useParams();
  const { session } = useAuth();
  const { source } = useGarden();
  const { places, error, retry } = usePlaces(source, useVisible());
  const location = places?.locations.find((each) => each.id === id);
  if (session?.account.role !== "OWNER" || (places && id && !location)) return <Navigate to="/garden" replace />;
  return (
    <>
      <TopBar title={t(id ? "locations.editTitle" : "locations.newTitle")} />
      <main className="page">
        <Link className="text-link" to="/garden">
          {t("common.back")}
        </Link>
        {places ? (
          <Form key={id} source={source} timeZones={places.timeZones} location={location} />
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

function Form({ source, timeZones, location }: { source: DashboardSource; timeZones: Places["timeZones"]; location?: Location }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const form = useLocationForm(source, timeZones, location);
  const { values } = form;
  const [asking, setAsking] = useState(false);
  const element = useRef<HTMLFormElement>(null);
  const zoneId = useId();
  const busy = form.saving || form.deleting;
  const problem = (field: keyof typeof form.problems) => form.problems[field] && errorText(t, form.problems[field]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await form.submit();
    if (result === "saved") void navigate("/garden");
    else if (result) element.current?.querySelector<HTMLElement>(`[name="${result}"]`)?.focus();
  }

  async function remove() {
    setAsking(false);
    if (await form.remove()) void navigate("/garden");
  }

  return (
    <>
      <form className="form" ref={element} onSubmit={(event) => void submit(event)} noValidate>
        <Field
          label={t("locations.name")}
          hint={t("locations.nameHint")}
          name="name"
          autoComplete="off"
          required
          value={values.name}
          error={problem("name")}
          onChange={(event) => form.change("name", event.target.value)}
          onBlur={() => form.leave("name")}
        />
        <Field
          label={t("locations.address")}
          name="address"
          autoComplete="off"
          value={values.address}
          error={problem("address")}
          onChange={(event) => form.change("address", event.target.value)}
          onBlur={() => form.leave("address")}
        />
        <div className="field">
          <label htmlFor={zoneId}>{t("locations.timeZone")}</label>
          <div className="control">
            <select
              id={zoneId}
              name="timeZone"
              required
              value={values.timeZone}
              aria-invalid={form.problems.timeZone !== undefined}
              aria-describedby={`${zoneId}-note`}
              onChange={(event) => form.change("timeZone", event.target.value)}
              onBlur={() => form.leave("timeZone")}
            >
              {!values.timeZone && <option value="">{t("locations.timeZoneChoose")}</option>}
              {groupTimeZones(timeZones).map(([region, names]) => (
                <optgroup key={region} label={region}>
                  {names.map((name) => (
                    <option key={name} value={name}>
                      {showTimeZone(name)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <p id={`${zoneId}-note`} className={form.problems.timeZone ? "note error" : "note"} aria-live="polite">
            {problem("timeZone")}
          </p>
        </div>
        {form.failure !== undefined && (
          <p role="alert" className="failure">
            {errorText(t, form.failure)}
          </p>
        )}
        <div className="actions">
          <button className="button" aria-disabled={busy}>
            {form.saving ? t("locations.busy") : t("locations.save")}
          </button>
          {location && (
            <button type="button" className="button secondary" aria-disabled={busy} onClick={() => !busy && setAsking(true)}>
              {form.deleting ? t("locations.deleting") : t("locations.delete")}
            </button>
          )}
        </div>
      </form>
      {asking && location && (
        <ConfirmDialog
          title={t("locations.deleteQuestion", { name: location.name })}
          body={t("locations.deleteBody")}
          confirm={t("locations.delete")}
          keep={t("locations.keep")}
          onConfirm={() => void remove()}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}
