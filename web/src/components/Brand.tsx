import { useTranslation } from "react-i18next";

const LEAF = "M167 370C300 360 480 420 467 682C300 690 160 600 167 370Z";
const VEIN = "M292 487C400 560 505 690 512 857";
const DROP = "M512 165C512 165 597 270 597 332A85 85 0 0 1 427 332C427 270 512 165 512 165Z";

/** The logo alone, as in brand/mark.svg but in the theme's colours. Decoration: the name is always next to it. */
export function Mark({ className = "mark" }: { className?: string }) {
  const half = (
    <>
      <path d={LEAF} />
      <path d={VEIN} />
    </>
  );
  return (
    <svg className={className} viewBox="130 141 764 740" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="24" strokeLinecap="round" strokeLinejoin="round">
        {half}
        <g transform="matrix(-1 0 0 1 1024 0)">{half}</g>
      </g>
      <path className="mark-drop" d={DROP} />
    </svg>
  );
}

/** Logo, name, tagline and motto, at the top of the pages before logging in. `title` is for screen readers. */
export function Brand({ title }: { title: string }) {
  const { t } = useTranslation();
  return (
    <header className="hero">
      <Mark />
      <h1 className="wordmark">
        {t("app.brand")}
        <span className="sr-only">{`: ${title}`}</span>
      </h1>
      <p className="muted">{t("app.tagline")}</p>
      <p className="motto small">{t("app.motto")}</p>
    </header>
  );
}

/** One line with logo and name, above a page's own title. */
export function BrandLine() {
  const { t } = useTranslation();
  return (
    <p className="brand">
      <Mark /> {t("app.brand")}
    </p>
  );
}
