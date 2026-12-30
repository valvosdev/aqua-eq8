import { useId, useState, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  /** Takes the place of the hint. */
  error?: string;
  /** Shown right below the field, beside its hint. */
  action?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}

export function Field({ label, hint, error, action, type, className = "", ...input }: Props) {
  const { t } = useTranslation();
  const id = useId();
  const [shown, setShown] = useState(false);
  const isPassword = type === "password";
  const toggle = shown ? t("fields.hidePassword") : t("fields.showPassword");
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="control">
        <input
          {...input}
          id={id}
          type={isPassword && shown ? "text" : type}
          className={isPassword ? `${className} with-toggle` : className}
          aria-invalid={error !== undefined}
          aria-describedby={`${id}-note`}
        />
        {isPassword && (
          <button
            type="button"
            className="toggle"
            aria-label={toggle}
            title={toggle}
            onMouseDown={(event) => event.preventDefault()} // stay in the field, so it isn't checked yet
            onClick={() => setShown(!shown)}
          >
            <Icon name={shown ? "hide" : "show"} className="eye" />
          </button>
        )}
      </div>
      <div className="below">
        <p id={`${id}-note`} className={error ? "note error" : "note"} aria-live="polite">
          {error ?? hint}
        </p>
        {action}
      </div>
    </div>
  );
}
