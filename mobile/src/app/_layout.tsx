import { AuthProvider, createI18n } from "@aqua-eq8/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { initReactI18next } from "react-i18next";
import { useTheme } from "../theme/useTheme";

createI18n({ plugins: [initReactI18next], strict: process.env.NODE_ENV === "test" });

export default function RootLayout() {
  const theme = useTheme();
  const [queryClient] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <StatusBar style="auto" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.background } }} />
      </AuthProvider>
    </QueryClientProvider>
  );
}
