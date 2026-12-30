export { createApi, type Api, type ApiOptions } from "./api/client";
export { ApiError } from "./api/error";
export { register, resendCode, verifyEmail, type Registration, type SignUpInput } from "./api/registration";
export { login, type Session } from "./api/session";
export { createDemoSource, DEMO_MODES, type DemoMode } from "./dashboard/demoSource";
export { createApiSource } from "./dashboard/apiSource";
export { GardenProvider, useGarden, useGardenSnapshot } from "./dashboard/GardenContext";
export { useSnapshot } from "./dashboard/useSnapshot";
export type {
  Activity, Controller, DashboardSnapshot, DashboardSource, Location, LocationInput, NextRun, Plan, Schedule, WaterDay, Zone, ZoneState,
} from "./dashboard/source";
export {
  DEFAULT_DURATION_MINUTES, DURATIONS_MINUTES, useDashboard,
  type ZoneChange, type ZoneStatus, type ZoneView,
} from "./dashboard/useDashboard";
export { formatTimeLeft, icons, stateIcon, statusText, zoneIcon, type IconName, type StateIcon, type ZoneIcon } from "./dashboard/zoneLook";
export { describeActivity, formatDuration } from "./dashboard/describeActivity";
export { describeConnection, describeControllers, describeRun, describeWaterDays, type ControllersTone, type WaterBar } from "./dashboard/overview";
export { formatClock, formatControllerWhen, formatWhen, isElsewhere } from "./dashboard/when";
export { describeDays, describePlan, findOverlap, isSetUp, totalSeconds, UNCONFIRMED_MS, WEEK, zoneName, type Overlap } from "./schedules/plan";
export { maxMinutes, useScheduleForm, type FormStep, type ScheduleField } from "./schedules/useScheduleForm";
export { findTimeZones, groupTimeZones, ownTimeZone, showTimeZone } from "./locations/timeZones";
export { useLocationForm, type LocationField } from "./locations/useLocationForm";
export { useMove } from "./locations/useMove";
export { usePlaces, type Places } from "./locations/usePlaces";
export { useZoneNames } from "./zones/useZoneNames";
export type { ControllerFinder, ControllerLink, ControllerSettings, WifiNetwork } from "./setup/finder";
export { useControllerSetup, type SetupField, type SetupStep } from "./setup/useControllerSetup";
export { useScheduleSwitch } from "./schedules/useScheduleSwitch";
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
