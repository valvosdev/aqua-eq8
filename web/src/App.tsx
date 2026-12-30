import { AuthProvider, createApi, createSessionManager } from "@aqua-eq8/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router";
import { ApiContext } from "./api";
import { SessionGate, SignedInOnly, SignedOutOnly } from "./components/Gates";
import { MenuLayout } from "./components/MenuLayout";
import { Message } from "./components/Message";
import { loadConfig, type AppConfig } from "./config";
import { pendingStorage } from "./pendingStorage";
import { ConfirmEmailScreen } from "./screens/ConfirmEmailScreen";
import { DashboardScreen } from "./screens/DashboardScreen";
import { ForgotPasswordRoutes, ForgotPasswordScreen, NewPasswordScreen, ResetCodeScreen } from "./screens/ForgotPasswordScreens";
import { GardenScreen } from "./screens/GardenScreen";
import { LocationScreen } from "./screens/LocationScreen";
import { MoveScreen } from "./screens/MoveScreen";
import { NotFoundScreen } from "./screens/NotFoundScreen";
import { ProfileScreen } from "./screens/ProfileScreen";
import { ScheduleFormScreen } from "./screens/ScheduleFormScreen";
import { SchedulesScreen } from "./screens/SchedulesScreen";
import { SignInScreen } from "./screens/SignInScreen";
import { SignUpScreen } from "./screens/SignUpScreen";
import { ZoneNamesScreen } from "./screens/ZoneNamesScreen";
import { sessionStore } from "./sessionStore";

export function App() {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <Configured />
    </QueryClientProvider>
  );
}

function Configured() {
  const { t } = useTranslation();
  const config = useQuery({ queryKey: ["config"], queryFn: loadConfig, staleTime: Infinity, retry: 1, networkMode: "always" });
  if (config.data) return <Routes config={config.data} />;
  if (config.isPending) return null; // a file from our own server: too quick for a loader
  return (
    <main className="page">
      <Message
        title={t("configuration.failedTitle")}
        body={t("configuration.failedBody")}
        action={{ label: t("connection.retry"), busy: config.isFetching, run: () => void config.refetch() }}
      />
    </main>
  );
}

function Routes({ config }: { config: AppConfig }) {
  const api = useMemo(() => createApi({ baseUrl: config.apiUrl, client: "web" }), [config.apiUrl]);
  const sessions = useMemo(() => createSessionManager(api, sessionStore), [api]);
  const [router] = useState(() =>
    createBrowserRouter([
      {
        element: <SignedOutOnly />,
        children: [
          { path: "/", element: <Navigate to="/sign-in" replace /> },
          { path: "/sign-in", element: <SignInScreen /> },
          { path: "/sign-up", element: <SignUpScreen /> },
          { path: "/confirm-email", element: <ConfirmEmailScreen /> },
          {
            path: "/forgot-password",
            element: <ForgotPasswordRoutes />,
            children: [
              { index: true, element: <ForgotPasswordScreen /> },
              { path: "code", element: <ResetCodeScreen /> },
              { path: "new", element: <NewPasswordScreen /> },
            ],
          },
        ],
      },
      {
        element: <SignedInOnly />,
        children: [
          {
            element: <MenuLayout />,
            children: [
              { path: "/dashboard", element: <DashboardScreen /> },
              { path: "/garden", element: <GardenScreen /> },
              { path: "/garden/zones", element: <ZoneNamesScreen /> },
              { path: "/garden/locations/new", element: <LocationScreen /> },
              { path: "/garden/locations/:id", element: <LocationScreen /> },
              { path: "/garden/move", element: <MoveScreen /> },
              { path: "/schedules", element: <SchedulesScreen /> },
              { path: "/schedules/:slot", element: <ScheduleFormScreen /> },
              { path: "/profile", element: <ProfileScreen /> },
            ],
          },
        ],
      },
      { path: "*", element: <NotFoundScreen /> },
    ]),
  );
  return (
    <ApiContext value={api}>
      <AuthProvider sessions={sessions} storage={pendingStorage}>
        <SessionGate>
          <RouterProvider router={router} />
        </SessionGate>
      </AuthProvider>
    </ApiContext>
  );
}
