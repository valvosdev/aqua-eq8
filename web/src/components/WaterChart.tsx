import { describeWaterDays, type WaterDay } from "@aqua-eq8/client";
import { useTranslation } from "react-i18next";

/** How much was watered on each of the last days. */
export function WaterChart({ days }: { days: WaterDay[] }) {
  const { t } = useTranslation();
  const { total, bars } = describeWaterDays(t, days);
  const isDry = bars.every(({ minutes }) => minutes === 0);
  return (
    <section className="card">
      <h2>{t("dashboard.water")}</h2>
      <p className={isDry ? "muted" : undefined}>{isDry ? total : <strong>{total}</strong>}</p>
      {!isDry && (
        <>
          <ul className="bars">
            {bars.map(({ date, label, minutes, height, text }) => (
              <li key={date} title={text}>
                <span className="sr-only">{text}</span>
                <span aria-hidden="true">{minutes > 0 && minutes}</span>
                <span className="bar" aria-hidden="true" style={{ height: minutes > 0 ? `max(3px, ${height * 6}rem)` : 0 }} />
                <span className="day" aria-hidden="true">
                  {label}
                </span>
              </li>
            ))}
          </ul>
          <p className="muted small">{t("dashboard.waterMinutes")}</p>
        </>
      )}
    </section>
  );
}
