import { ForgotPasswordFlow } from "@aqua-eq8/client";
import { Stack, useGlobalSearchParams } from "expo-router";
import { api } from "../../api";
import { useTheme } from "../../theme/useTheme";

/** Holds what the three steps share, for as long as one of them is open. */
export default function ForgotPasswordLayout() {
  const theme = useTheme();
  const { email } = useGlobalSearchParams<{ email?: string }>();
  return (
    <ForgotPasswordFlow api={api} initialEmail={email}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.background } }} />
    </ForgotPasswordFlow>
  );
}
