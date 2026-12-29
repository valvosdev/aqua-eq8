import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Registration } from "../api/registration";
import type { Session } from "../api/session";
import type { SessionManager, SessionState } from "./manager";

/** A sign-up whose email isn't confirmed yet. */
export interface PendingSignUp extends Registration {
  /** Empty when the user came here by signing in. */
  name: string;
  /** When another code may be asked for, in milliseconds since 1970. */
  resendAt: number;
}

/** Where an unfinished sign-up survives a reload. */
export interface PendingStorage {
  load: () => PendingSignUp | undefined;
  save: (pending: PendingSignUp | undefined) => void;
}

interface Auth {
  /** For calls as the signed-in user. */
  sessions: SessionManager;
  state: SessionState;
  session: Session | undefined;
  pending: PendingSignUp | undefined;
  startSignUp: (pending: PendingSignUp) => void;
  /** Changes the pending sign-up, unless another one has replaced it meanwhile. */
  updateSignUp: (verificationToken: string, change: Partial<PendingSignUp>) => void;
  signIn: (session: Session) => Promise<void>;
  signOut: () => Promise<void>;
  /** Tries again when the server didn't answer at the start. */
  restore: () => Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);

interface Props {
  sessions: SessionManager;
  storage?: PendingStorage;
  children: ReactNode;
}

export function AuthProvider({ sessions, storage, children }: Props) {
  const state = useSyncExternalStore(sessions.subscribe, sessions.state, sessions.state);
  const [pending, setPending] = useState(() => storage?.load());

  useEffect(() => void sessions.restore(), [sessions]);

  const startSignUp = useCallback(
    (next: PendingSignUp) => {
      storage?.save(next);
      setPending(next);
    },
    [storage],
  );
  const updateSignUp = useCallback(
    (verificationToken: string, change: Partial<PendingSignUp>) =>
      setPending((current) => {
        if (current?.verificationToken !== verificationToken) return current;
        const next = { ...current, ...change };
        storage?.save(next);
        return next;
      }),
    [storage],
  );
  const signIn = useCallback(
    async (next: Session) => {
      await sessions.signIn(next);
      storage?.save(undefined);
      setPending(undefined);
    },
    [sessions, storage],
  );

  const auth = useMemo<Auth>(
    () => ({
      sessions,
      state,
      session: state.status === "signedIn" ? state.session : undefined,
      pending,
      startSignUp,
      updateSignUp,
      signIn,
      signOut: sessions.signOut,
      restore: sessions.restore,
    }),
    [state, pending, startSignUp, updateSignUp, signIn, sessions],
  );
  return <AuthContext value={auth}>{children}</AuthContext>;
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth outside AuthProvider");
  return auth;
}
