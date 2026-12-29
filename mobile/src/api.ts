import { createApi } from "@aqua-eq8/client";
import { apiUrl } from "./apiUrl";

export const api = createApi({ baseUrl: apiUrl(), client: "mobile" });
