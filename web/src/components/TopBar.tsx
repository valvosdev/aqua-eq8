import { describeControllers, useGardenSnapshot } from "@aqua-eq8/client";
import { useTranslation } from "react-i18next";
import { Mark } from "./Brand";

/** Above every page for signed-in users: where I am, and how many controllers are online. */
export function TopBar({ title }: { title: string }) {
  const { t } = useTranslation();
  const { snapshot, error } = useGardenSnapshot();
  const { text, tone } = describeControllers(t, snapshot, error);
  return (
    <header className="bar-top">
      <div>
        <Mark />
        <div className="names">
          <h1>{title}</h1>
          <p className="muted small">
            {/* Decoration: the words say the same. */}
            {tone && <span className={`dot ${tone}`} aria-hidden="true" />}
            {text}
          </p>
        </div>
      </div>
    </header>
  );
}
