import { createApi } from "@aqua-eq8/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { createBrowserRouter, RouterProvider } from "react-router";
import { ApiContext } from "./api";
import { Message } from "./components/Message";
import { loadConfig, type AppConfig } from "./config";
import { NotFoundScreen } from "./screens/NotFoundScreen";
import { StartScreen } from "./screens/StartScreen";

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
  const [router] = useState(() =>
    createBrowserRouter([
      { path: "/", element: <StartScreen /> },
      { path: "*", element: <NotFoundScreen /> },
    ]),
  );
  return (
    <ApiContext value={api}>
      <RouterProvider router={router} />
    </ApiContext>
  );
}
