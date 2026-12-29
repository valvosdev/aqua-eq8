export { createApi, type Api, type ApiOptions } from "./api/client";
export { ApiError } from "./api/error";
export { register, resendCode, verifyEmail, type Registration, type SignUpInput } from "./api/registration";
export { login, type Session } from "./api/session";
export { createDemoSource, DEMO_MODES, type DemoMode } from "./dashboard/demoSource";
export { createApiSource } from "./dashboard/apiSource";
export { useDashboardSource } from "./dashboard/useDashboardSource";
export type { Activity, DashboardSnapshot, DashboardSource, Zone, ZoneState } from "./dashboard/source";
export {
  DEFAULT_DURATION_MINUTES, DURATIONS_MINUTES, useDashboard,
  type ZoneChange, type ZoneStatus, type ZoneView,
} from "./dashboard/useDashboard";
export { describeActivity } from "./dashboard/describeActivity";
export { formatWhen } from "./dashboard/when";
export { ForgotPasswordFlow, useForgotPassword } from "./forgotPassword/ForgotPasswordFlow";
export {
  createLiveUpdates, type Command, type CommandStatus, type Device, type DeviceZone, type LiveHandlers, type LiveUpdates,
} from "./realtime/liveUpdates";
export { createI18n } from "./i18n";
export { errorText, type ErrorCode } from "./i18n/errorText";
export { AuthProvider, useAuth, type PendingSignUp, type PendingStorage } from "./session/AuthContext";
export { createSessionManager, type RefreshTokenStore, type SessionManager, type SessionState } from "./session/manager";
export { useSignIn, type SignInField } from "./signIn/useSignIn";
export { formatCountdown, useCountdown } from "./signUp/useCountdown";
export { useConfirmEmail } from "./signUp/useConfirmEmail";
export { useSignUp, type SignUpField } from "./signUp/useSignUp";
export {
  checkCode, checkEmail, checkName, checkPassword, cleanCode, normalizeEmail,
  type CodeProblem, type EmailProblem, type NameProblem, type PasswordProblem,
} from "./validation/credentials";
export * from "./theme/tokens";
