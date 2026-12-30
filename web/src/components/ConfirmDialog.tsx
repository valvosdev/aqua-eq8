import { useEffect, useId, useRef } from "react";

interface Props {
  /** Names what is about to go. */
  title: string;
  body: string;
  confirm: string;
  keep: string;
  onConfirm: () => void;
  onClose: () => void;
}

/** Asks before something is deleted. Enter and Escape both keep it. */
export function ConfirmDialog({ title, body, confirm, keep, onConfirm, onClose }: Props) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    keepButton.current?.focus();
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby={`${id}-title`} aria-describedby={`${id}-body`} onClose={onClose}>
      <div className="form">
        <h2 id={`${id}-title`} className="break">
          {title}
        </h2>
        <p id={`${id}-body`}>{body}</p>
        <div className="actions">
          <button type="button" className="button danger" onClick={onConfirm}>
            {confirm}
          </button>
          <button type="button" ref={keepButton} className="button secondary" onClick={() => dialog.current?.close()}>
            {keep}
          </button>
        </div>
      </div>
    </dialog>
  );
}
