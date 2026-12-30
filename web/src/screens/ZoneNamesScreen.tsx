import { errorText, useAuth, useGarden, useSnapshot, useZoneNames, type DashboardSource, type Zone } from "@aqua-eq8/client";
import { useRef, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate } from "react-router";
import { Field } from "../components/Field";
import { Message } from "../components/Message";
import { TopBar } from "../components/TopBar";
import { useVisible } from "../useVisible";

/** The names of all zones. */
export function ZoneNamesScreen() {
  const { t } = useTranslation();
  const { session } = useAuth();
  const { source } = useGarden();
  const { snapshot, error, retry } = useSnapshot(source, useVisible());
  if (session?.account.role === "VIEWER" || (snapshot && !snapshot.device)) return <Navigate to="/garden" replace />;
  return (
    <>
      <TopBar title={t("zoneNames.title")} />
      <main className="page">
        <Link className="text-link" to="/garden">
          {t("common.back")}
        </Link>
        {snapshot ? (
          <Form zones={snapshot.zones} source={source} />
        ) : error ? (
          <Message
            title={t("dashboard.failedTitle")}
            body={errorText(t, error)}
            action={{ label: t("connection.retry"), busy: false, run: retry }}
          />
        ) : (
          <p role="status" className="muted late">
            {t("dashboard.loading")}
          </p>
        )}
      </main>
    </>
  );
}

function Form({ zones, source }: { zones: Zone[]; source: DashboardSource }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const form = useZoneNames(source, zones);
  const inputs = useRef<Record<number, HTMLInputElement | null>>({});

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await form.submit();
    if (result === "saved") void navigate("/garden");
    else if (result) inputs.current[result]?.focus();
  }

  return (
    <>
      <p>{t("zoneNames.intro")}</p>
      <form className="form" onSubmit={(event) => void submit(event)} noValidate>
        {zones.map(({ number, isMaster }) => (
          <Field
            key={number}
            ref={(input) => void (inputs.current[number] = input)}
            label={t("zone.number", { number })}
            hint={isMaster ? t("zoneNames.master") : undefined}
            autoComplete="off"
            value={form.names.get(number) ?? ""}
            error={form.wrong.has(number) ? t("errors.invalid_zone_name") : undefined}
            onChange={(event) => form.change(number, event.target.value)}
            onBlur={() => form.leave(number)}
          />
        ))}
        {form.failure !== undefined && (
          <p role="alert" className="failure">
            {errorText(t, form.failure)}
          </p>
        )}
        <button className="button" aria-disabled={form.busy}>
          {form.busy ? t("zoneNames.busy") : t("zoneNames.submit")}
        </button>
      </form>
    </>
  );
}
