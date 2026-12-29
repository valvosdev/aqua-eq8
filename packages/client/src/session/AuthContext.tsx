import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { Registration, Session } from "../api/registration";

/** A sign-up whose email isn't confirmed yet. */
export interface PendingSignUp extends Registration {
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
  /** Held in memory only. */
  session: Session | undefined;
  pending: PendingSignUp | undefined;
  startSignUp: (pending: PendingSignUp) => void;
  /** Changes the pending sign-up, unless another one has replaced it meanwhile. */
  updateSignUp: (verificationToken: string, change: Partial<PendingSignUp>) => void;
  signIn: (session: Session) => void;
}

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ storage, children }: { storage?: PendingStorage; children: ReactNode }) {
  const [session, setSession] = useState<Session>();
  const [pending, setPending] = useState(() => storage?.load());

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
    (next: Session) => {
      storage?.save(undefined);
      setPending(undefined);
      setSession(next);
    },
    [storage],
  );

  const auth = useMemo(
    () => ({ session, pending, startSignUp, updateSignUp, signIn }),
    [session, pending, startSignUp, updateSignUp, signIn],
  );
  return <AuthContext value={auth}>{children}</AuthContext>;
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth outside AuthProvider");
  return auth;
}
