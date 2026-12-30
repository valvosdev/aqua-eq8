import { errorText } from "@aqua-eq8/client";
import { useTranslation } from "react-i18next";
import { Text } from "./Text";

/** Why the last attempt failed, or nothing. */
export function Failure({ error }: { error: unknown }) {
  const { t } = useTranslation();
  if (error === undefined) return null;
  return (
    <Text color="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
      {errorText(t, error)}
    </Text>
  );
}
