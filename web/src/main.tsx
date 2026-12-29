import "virtual:tokens.css";
import "./styles.css";
import { createI18n } from "@aqua-eq8/client";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { initReactI18next } from "react-i18next";
import { App } from "./App";

createI18n({ plugins: [initReactI18next] });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
