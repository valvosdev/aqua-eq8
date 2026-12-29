import { useAuth } from "@aqua-eq8/client";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, Outlet, useLocation } from "react-router";
import { Message } from "./Message";

/** Waits until it is known whether someone is signed in, so that no screen appears and disappears. */
export function SessionGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { state, restore } = useAuth();
  const [retrying, setRetrying] = useState(false);

  if (state.status === "unavailable" || retrying) {
    const retry = async () => {
      setRetrying(true);
      await restore();
      setRetrying(false);
    };
    return (
      <main className="page">
        <Message
          title={t("connection.failedTitle")}
          body={t("connection.failedBody")}
          action={{ label: t("connection.retry"), busy: retrying, run: () => void retry() }}
        />
      </main>
    );
  }
  if (state.status === "restoring") {
    return (
      <main className="page">
        <p role="status" className="muted late">
          {t("connection.checking")}
        </p>
      </main>
    );
  }
  return children;
}

/** Pages for signed-in users. Others sign in first and then get the page they asked for. */
export function SignedInOnly() {
  const { state } = useAuth();
  const { pathname, search } = useLocation();
  if (state.status === "signedIn") return <Outlet />;
  const left = state.status === "signedOut" && state.because === "left";
  return <Navigate to="/sign-in" replace state={left ? null : { from: pathname + search }} />;
}

/** Pages that make no sense once signed in. */
export function SignedOutOnly() {
  const { session } = useAuth();
  const from = (useLocation().state as { from?: string } | null)?.from;
  return session ? <Navigate to={from ?? "/dashboard"} replace /> : <Outlet />;
}
