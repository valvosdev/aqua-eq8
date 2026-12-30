import { useRef, useState } from "react";
import type { DashboardSource, Schedule } from "../dashboard/source";

/** Turns schedules on and off from the list. What is shown changes only once the server has it. */
export function useScheduleSwitch(source: DashboardSource) {
  const running = useRef(new Set<number>());
  const [busy, setBusy] = useState<Record<number, boolean>>({});
  const [failures, setFailures] = useState<Record<number, unknown>>({});

  async function toggle({ slot, status: _status, waitingSince: _since, ...plan }: Schedule) {
    if (running.current.has(slot)) return;
    running.current.add(slot);
    setBusy((current) => ({ ...current, [slot]: true }));
    setFailures((current) => ({ ...current, [slot]: undefined }));
    try {
      await source.saveSchedule(slot, { ...plan, isActive: !plan.isActive });
    } catch (failure) {
      setFailures((current) => ({ ...current, [slot]: failure }));
    } finally {
      running.current.delete(slot);
      setBusy((current) => ({ ...current, [slot]: false }));
    }
  }

  return { toggle, busy, failures };
}
