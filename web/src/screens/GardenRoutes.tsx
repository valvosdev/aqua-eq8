import { GardenProvider } from "@aqua-eq8/client";
import { Outlet } from "react-router";

/** The screens that show the garden share one connection. */
export function GardenRoutes() {
  return (
    <GardenProvider>
      <Outlet />
    </GardenProvider>
  );
}
