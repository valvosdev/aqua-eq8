import { useState } from "react";
import type { DashboardSource, Plan, Schedule, Zone } from "../dashboard/source";
import type { ErrorCode } from "../i18n/errorText";
import { useOneAtATime } from "../signUp/useOneAtATime";
import { EMPTY_PLAN, isSetUp, MAX_NAME_BYTES, MAX_PAUSE_SECONDS, MAX_STEPS, type Weekday } from "./plan";

export type ScheduleField = "name" | "startTime" | "days" | "steps" | "pause";

/** A zone in the form. Its id stays when the order changes. */
export interface FormStep {
  id: number;
  zoneNumber: number;
  minutes: string;
}

interface Values {
  name: string;
  startTime: string;
  days: number[];
  pause: string;
  steps: FormStep[];
}

const DEFAULT_MINUTES = "10";
const DEFAULT_PAUSE = "20";
/** In the order of the screen: the first problem gets the focus. */
const FIELDS: ScheduleField[] = ["name", "startTime", "days", "steps", "pause"];

/** Reads "6:30", "06.30" and "0630" as "06:30". */
export function readTime(input: string): string | undefined {
  const [, hours, minutes] = /^(\d{1,2})[:. ]?(\d{2})$/.exec(input.trim()) ?? [];
  if (!hours || !minutes || Number(hours) > 23 || Number(minutes) > 59) return undefined;
  return `${hours.padStart(2, "0")}:${minutes}`;
}

/** Whole numbers only. */
function readNumber(input: string, min: number, max: number): number | undefined {
  const value = /^\d{1,5}$/.test(input.trim()) ? Number(input) : NaN;
  return value >= min && value <= max ? value : undefined;
}

export const maxMinutes = (zones: Zone[], zone: number) => Math.floor((zones.find(({ number }) => number === zone)?.maxSeconds ?? 3600) / 60);

function initial(schedule: Schedule): Values {
  if (!isSetUp(schedule)) return { name: "", startTime: "", days: [...schedule.days], pause: DEFAULT_PAUSE, steps: [] };
  return {
    name: schedule.name,
    startTime: schedule.startTime ?? "",
    days: [...schedule.days],
    pause: String(schedule.pauseSeconds),
    steps: schedule.steps.map(({ zoneNumber, seconds }, id) => ({ id, zoneNumber, minutes: String(Math.max(1, Math.round(seconds / 60))) })),
  };
}

/** What the schedule form does, on mobile and web. It starts with the schedule as it is now and isn't disturbed by later news. */
export function useScheduleForm(source: DashboardSource, schedule: Schedule, zones: Zone[]) {
  const [values, setValues] = useState(() => initial(schedule));
  const [problems, setProblems] = useState<Partial<Record<ScheduleField, ErrorCode>>>({});
  /** Steps whose minutes are wrong, by id. */
  const [wrongSteps, setWrongSteps] = useState<ReadonlySet<number>>(new Set());
  const [nextId, setNextId] = useState(values.steps.length);
  const [failure, setFailure] = useState<unknown>();
  const [doing, setDoing] = useState<"save" | "clear">();
  const { run } = useOneAtATime();
  /** The controller's button starts the first schedule, so only that one makes sense without a time. */
  const hasButton = schedule.slot === 1;

  const minutesOf = (step: FormStep) => readNumber(step.minutes, 1, maxMinutes(zones, step.zoneNumber));

  function check(field: ScheduleField): ErrorCode | undefined {
    switch (field) {
      case "name":
        if (!values.name.trim()) return "schedule_name_missing";
        return new TextEncoder().encode(values.name.trim()).length > MAX_NAME_BYTES ? "schedule_name_too_long" : undefined;
      case "startTime":
        if (!values.startTime.trim()) return hasButton ? undefined : "schedule_time_missing";
        return readTime(values.startTime) ? undefined : "schedule_time_invalid";
      case "days":
        return values.days.length === 0 && values.startTime.trim() ? "schedule_days_missing" : undefined;
      case "steps":
        return values.steps.length === 0 ? "schedule_steps_missing" : undefined;
      case "pause":
        return readNumber(values.pause, 0, MAX_PAUSE_SECONDS) === undefined ? "schedule_pause_invalid" : undefined;
    }
  }

  function set(field: ScheduleField, next: Partial<Values>) {
    setValues((current) => ({ ...current, ...next }));
    setProblems((current) => ({ ...current, [field]: undefined }));
  }

  const markStep = (id: number, wrong: boolean) =>
    setWrongSteps((current) => {
      const next = new Set(current);
      if (wrong) next.add(id);
      else next.delete(id);
      return next;
    });

  /** The plan as far as it is filled in, for the total and the warning about overlaps. */
  const plan: Plan = {
    name: values.name.trim(),
    isActive: isSetUp(schedule) ? schedule.isActive : true,
    startTime: readTime(values.startTime) ?? null,
    days: [...values.days].sort(),
    pauseSeconds: readNumber(values.pause, 0, MAX_PAUSE_SECONDS) ?? 0,
    steps: values.steps.map((step) => ({ zoneNumber: step.zoneNumber, seconds: (minutesOf(step) ?? 0) * 60 })),
  };

  function send(kind: "save" | "clear", next: Plan) {
    return run(async () => {
      setFailure(undefined);
      setDoing(kind);
      try {
        await source.saveSchedule(schedule.slot, next);
        return "saved" as const;
      } catch (error) {
        setFailure(error);
        return undefined;
      } finally {
        setDoing(undefined);
      }
    });
  }

  /** `saved`, or what needs attention: a field, or the id of a step. */
  async function submit(): Promise<"saved" | ScheduleField | { step: number } | undefined> {
    const found = Object.fromEntries(FIELDS.map((field) => [field, check(field)]));
    const wrong = values.steps.filter((step) => minutesOf(step) === undefined);
    setProblems(found);
    setWrongSteps(new Set(wrong.map(({ id }) => id)));
    const first = FIELDS.find((field) => found[field] || (field === "steps" && wrong.length > 0));
    if (first) return first === "steps" && wrong[0] ? { step: wrong[0].id } : first;
    return send("save", plan);
  }

  return {
    values,
    problems,
    wrongSteps,
    failure,
    plan,
    saving: doing === "save",
    clearing: doing === "clear",
    hasButton,
    full: values.steps.length >= MAX_STEPS,
    changeName: (name: string) => set("name", { name }),
    changeStartTime: (startTime: string) => set("startTime", { startTime }),
    changePause: (pause: string) => set("pause", { pause }),
    toggleDay: (day: Weekday) => set("days", { days: values.days.includes(day) ? values.days.filter((each) => each !== day) : [...values.days, day] }),
    addZone(zoneNumber: number) {
      if (values.steps.length >= MAX_STEPS) return;
      const minutes = String(Math.min(Number(DEFAULT_MINUTES), maxMinutes(zones, zoneNumber)));
      set("steps", { steps: [...values.steps, { id: nextId, zoneNumber, minutes }] });
      setNextId(nextId + 1);
    },
    removeStep: (id: number) => {
      set("steps", { steps: values.steps.filter((step) => step.id !== id) });
      markStep(id, false);
    },
    moveUp(id: number) {
      const at = values.steps.findIndex((step) => step.id === id);
      if (at < 1) return;
      const steps = [...values.steps];
      steps.splice(at - 1, 0, ...steps.splice(at, 1));
      set("steps", { steps });
    },
    changeMinutes(id: number, minutes: string) {
      set("steps", { steps: values.steps.map((step) => (step.id === id ? { ...step, minutes } : step)) });
      markStep(id, false);
    },
    /** On leaving a field. */
    leave(field: ScheduleField) {
      setProblems((current) => ({ ...current, [field]: check(field) }));
      if (field === "startTime") setValues((current) => ({ ...current, startTime: readTime(current.startTime) ?? current.startTime }));
    },
    leaveStep: (step: FormStep) => markStep(step.id, minutesOf(step) === undefined),
    submit,
    clear: () => send("clear", EMPTY_PLAN),
  };
}
