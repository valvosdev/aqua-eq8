import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

function subscribe(onChange: () => void) {
  const subscription = AppState.addEventListener("change", onChange);
  return () => subscription.remove();
}

/** False while the app is in the background. A call or the control centre on top doesn't count. */
export function useVisible(): boolean {
  return useSyncExternalStore(subscribe, () => AppState.currentState !== "background");
}
