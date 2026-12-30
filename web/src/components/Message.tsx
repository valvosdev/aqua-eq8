interface Props {
  title: string;
  body: string;
  action: { label: string; busy: boolean; run: () => void };
}

/** Something went wrong, and what to do about it. */
export function Message({ title, body, action }: Props) {
  return (
    <section role="alert" className="message">
      <h2>{title}</h2>
      <p>{body}</p>
      <button type="button" className="button" aria-disabled={action.busy} onClick={() => !action.busy && action.run()}>
        {action.label}
      </button>
    </section>
  );
}
