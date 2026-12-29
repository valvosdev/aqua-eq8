export { createApi, type Api, type ApiOptions } from "./api/client";
export { ApiError } from "./api/error";
export { register, resendCode, verifyEmail, type Registration, type Session, type SignUpInput } from "./api/registration";
export { createI18n } from "./i18n";
export { errorText, type ErrorCode } from "./i18n/errorText";
export { AuthProvider, useAuth, type PendingSignUp, type PendingStorage } from "./session/AuthContext";
export { formatCountdown } from "./signUp/useCountdown";
export { useConfirmEmail } from "./signUp/useConfirmEmail";
export { useSignUp, type SignUpField } from "./signUp/useSignUp";
export {
  checkCode, checkEmail, checkName, checkPassword, cleanCode, normalizeEmail,
  type CodeProblem, type EmailProblem, type NameProblem, type PasswordProblem,
} from "./validation/credentials";
export * from "./theme/tokens";
