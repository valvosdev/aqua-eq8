import { createApi, createSessionManager } from "@aqua-eq8/client";
import { apiUrl } from "./apiUrl";
import { sessionStore } from "./sessionStore";

export const api = createApi({ baseUrl: apiUrl(), client: "mobile" });

export const sessions = createSessionManager(api, sessionStore);
