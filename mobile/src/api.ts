import { createApi, createSessionManager } from "@aqua-eq8/client";
import { fetch as streamFetch } from "expo/fetch";
import { apiUrl } from "./apiUrl";
import { sessionStore } from "./sessionStore";

export const api = createApi({ baseUrl: apiUrl(), client: "mobile", streamFetch: streamFetch as unknown as typeof fetch });

export const sessions = createSessionManager(api, sessionStore);
