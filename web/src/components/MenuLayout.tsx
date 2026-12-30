import { GardenProvider } from "@aqua-eq8/client";
import { useTranslation } from "react-i18next";
import { NavLink, Outlet } from "react-router";
import { useVisible } from "../useVisible";
import { Icon } from "./Icon";

const ITEMS = [
  { to: "/dashboard", name: "home" },
  { to: "/garden", name: "garden" },
  { to: "/schedules", name: "schedule" },
  { to: "/profile", name: "profile" },
] as const;

/** All pages for signed-in users: they have the main menu below them and share one connection to the garden. */
export function MenuLayout() {
  const { t } = useTranslation();
  return (
    <GardenProvider visible={useVisible()}>
      <div className="with-menu">
        <Outlet />
        <nav className="menu" aria-label={t("menu.label")}>
          <ul>
            {ITEMS.map(({ to, name }) => (
              <li key={to}>
                <NavLink to={to}>
                  <Icon name={name} className="menu-icon" />
                  {t(`menu.${name}`)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </GardenProvider>
  );
}
