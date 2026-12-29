import { AuthProvider, createI18n, spacing, useAuth } from "@aqua-eq8/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SplashScreen, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { initReactI18next, useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { sessions } from "../api";
import { Message } from "../components/Message";
import { useTheme } from "../theme/useTheme";

createI18n({ plugins: [initReactI18next], strict: process.env.NODE_ENV === "test" });

// It stays until it is known whether someone is signed in.
void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider sessions={sessions}>
        <StatusBar style="auto" />
        <Screens />
      </AuthProvider>
    </QueryClientProvider>
  );
}

function Screens() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { state, restore } = useAuth();
  const [retrying, setRetrying] = useState(false);
  const starting = state.status === "restoring" && !retrying;

  useEffect(() => {
    if (!starting) SplashScreen.hide();
  }, [starting]);

  if (starting) return null;
  if (state.status === "unavailable" || retrying) {
    const retry = async () => {
      setRetrying(true);
      await restore();
      setRetrying(false);
    };
    return (
      <View style={[styles.screen, { backgroundColor: theme.background }]}>
        <SafeAreaView style={styles.content}>
          <Message
            title={t("connection.failedTitle")}
            body={t("connection.failedBody")}
            action={{ label: t("connection.retry"), busy: retrying, run: () => void retry() }}
          />
        </SafeAreaView>
      </View>
    );
  }
  const signedIn = state.status === "signedIn";
  return (
    // Screens whose guard turns false leave the history too, so "back" can't show them.
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.background } }}>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="index" />
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="sign-up" />
        <Stack.Screen name="confirm-email" />
        <Stack.Screen name="forgot-password" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(signed-in)" />
      </Stack.Protected>
    </Stack>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flex: 1, justifyContent: "center", padding: spacing.lg },
});
