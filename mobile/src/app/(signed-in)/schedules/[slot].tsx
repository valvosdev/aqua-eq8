import {
  describeDays, errorText, findOverlap, fontSize, formatClock, formatDuration, isSetUp, maxMinutes, radius, spacing, totalSeconds, touchTarget, useAuth,
  useGarden, useScheduleForm, useSnapshot, WEEK, zoneName,
  type DashboardSnapshot, type DashboardSource, type FormStep, type Schedule,
} from "@aqua-eq8/client";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, Alert, Pressable, StyleSheet, TextInput, View, type TextInputInstance } from "react-native";
import { Button } from "../../../components/Button";
import { Failure } from "../../../components/Failure";
import { Field } from "../../../components/Field";
import { FormScreen } from "../../../components/FormScreen";
import { Message } from "../../../components/Message";
import { Text } from "../../../components/Text";
import { useTheme } from "../../../theme/useTheme";
import { useVisible } from "../../../useVisible";

/** Sets up or changes one schedule. */
export default function ScheduleFormScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const slot = Number(useLocalSearchParams<{ slot: string }>().slot);
  const { session } = useAuth();
  const { source } = useGarden();
  const { snapshot, error, retry } = useSnapshot(source, useVisible());
  const schedule = snapshot?.schedules?.find((each) => each.slot === slot);
  if (session?.account.role === "VIEWER" || (snapshot && !schedule)) return <Redirect href="/schedules" />;
  return (
    <FormScreen>
      <Button kind="link" label={t("common.back")} onPress={() => router.dismissTo("/schedules")} />
      {snapshot && schedule ? (
        <Form key={slot} schedule={schedule} snapshot={snapshot} source={source} onDone={() => router.dismissTo("/schedules")} />
      ) : error ? (
        <Message
          title={t("schedules.failedTitle")}
          body={errorText(t, error)}
          action={{ label: t("connection.retry"), busy: false, run: retry }}
        />
      ) : (
        <Text color="textMuted">{t("schedules.loading")}</Text>
      )}
    </FormScreen>
  );
}

interface FormProps {
  schedule: Schedule;
  snapshot: DashboardSnapshot;
  source: DashboardSource;
  onDone: () => void;
}

function Form({ schedule, snapshot: { zones, schedules = [] }, source, onDone }: FormProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const form = useScheduleForm(source, schedule, zones);
  const { values, problems, plan } = form;
  const [wasSetUp] = useState(isSetUp(schedule));
  const inputs = useRef<Record<string, TextInputInstance | null>>({});
  const { slot } = schedule;
  const busy = form.saving || form.clearing;
  const overlap = findOverlap(plan, slot, schedules);
  const problem = (field: keyof typeof problems) => problems[field] && errorText(t, problems[field]);

  async function submit() {
    const result = await form.submit();
    if (result === "saved") return onDone();
    if (!result) return;
    const input = inputs.current[typeof result === "object" ? `step-${result.step}` : result];
    if (input) input.focus();
    // Days and zones have no field to go to.
    else if (result === "days" || result === "steps") AccessibilityInfo.announceForAccessibility(t(`errors.schedule_${result}_missing`));
  }

  async function clear() {
    if ((await form.clear()) === "saved") onDone();
  }
  const askToClear = () =>
    Alert.alert(t("scheduleForm.clearQuestion", { name: schedule.name }), t("scheduleForm.clearBody"), [
      { text: t("scheduleForm.keep"), style: "cancel" },
      { text: t("scheduleForm.clear"), style: "destructive", onPress: () => void clear() },
    ]);

  return (
    <>
      <Text size="xl" bold accessibilityRole="header">
        {t(wasSetUp ? "scheduleForm.title" : "scheduleForm.newTitle", { slot })}
      </Text>
      {form.hasButton && <Text color="textMuted">{t("scheduleForm.button")}</Text>}
      <Field
        ref={(input) => void (inputs.current.name = input)}
        label={t("scheduleForm.name")}
        hint={t("scheduleForm.nameHint")}
        autoComplete="off"
        value={values.name}
        error={problem("name")}
        onChangeText={form.changeName}
        onBlur={() => form.leave("name")}
      />
      <Field
        ref={(input) => void (inputs.current.startTime = input)}
        label={t("scheduleForm.startTime")}
        hint={t(form.hasButton ? "scheduleForm.startTimeHintButton" : "scheduleForm.startTimeHint")}
        placeholder="06:30"
        placeholderTextColor={theme.textMuted}
        // Number keys everywhere: "0630" is read as 06:30.
        inputMode="numeric"
        maxLength={5}
        autoComplete="off"
        value={values.startTime}
        error={problem("startTime")}
        onChangeText={form.changeStartTime}
        onBlur={() => form.leave("startTime")}
      />
      <View style={styles.group}>
        <Text bold>{t("scheduleForm.days")}</Text>
        <View style={styles.chips}>
          {WEEK.map((day) => {
            const chosen = values.days.includes(day);
            return (
              <Pressable
                key={day}
                accessibilityRole="checkbox"
                accessibilityLabel={t(`days.long.${day}`)}
                accessibilityState={{ checked: chosen }}
                onPress={() => form.toggleDay(day)}
                style={[styles.chip, { borderColor: chosen ? theme.primary : theme.textMuted, backgroundColor: chosen ? theme.primary : theme.surface }]}
              >
                <Text bold={chosen} color={chosen ? "onPrimary" : "text"}>
                  {t(`days.short.${day}`)}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text size="sm" color={problems.days ? "danger" : "textMuted"} accessibilityLiveRegion="polite">
          {problem("days") ?? (values.days.length > 0 ? describeDays(t, values.days) : " ")}
        </Text>
      </View>
      <View style={styles.group}>
        <Text bold>{t("scheduleForm.zones")}</Text>
        <Text size="sm" color="textMuted">
          {t("scheduleForm.zonesHint")}
        </Text>
        {values.steps.map((step, i) => (
          <Step
            key={step.id}
            ref={(input) => void (inputs.current[`step-${step.id}`] = input)}
            step={step}
            zone={zoneName(t, zones, step.zoneNumber)}
            max={maxMinutes(zones, step.zoneNumber)}
            wrong={form.wrongSteps.has(step.id)}
            onMinutes={(minutes) => form.changeMinutes(step.id, minutes)}
            onLeave={() => form.leaveStep(step)}
            onMoveUp={i > 0 ? () => form.moveUp(step.id) : undefined}
            onRemove={() => form.removeStep(step.id)}
          />
        ))}
        <Text size="sm" color={problems.steps ? "danger" : "textMuted"} accessibilityLiveRegion="polite">
          {problem("steps") ??
            (form.full
              ? t("scheduleForm.full")
              : plan.steps.length > 0
                ? t("scheduleForm.total", { duration: formatDuration(t, totalSeconds(plan) * 1000) })
                : " ")}
        </Text>
        {!form.full && (
          <View style={styles.chips} accessibilityLabel={t("scheduleForm.add")}>
            {zones
              .filter((zone) => !zone.isMaster)
              .map((zone) => (
                <Pressable
                  key={zone.number}
                  accessibilityRole="button"
                  accessibilityLabel={t("scheduleForm.addNamed", { zone: zone.name })}
                  onPress={() => form.addZone(zone.number)}
                  style={({ pressed }) => [styles.chip, { borderColor: theme.textMuted, backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}
                >
                  <Text>{`+ ${zone.name}`}</Text>
                </Pressable>
              ))}
          </View>
        )}
      </View>
      <Field
        ref={(input) => void (inputs.current.pause = input)}
        label={t("scheduleForm.pause")}
        inputMode="numeric"
        autoComplete="off"
        value={values.pause}
        error={problem("pause")}
        onChangeText={form.changePause}
        onBlur={() => form.leave("pause")}
      />
      {overlap && (
        <Text style={[styles.warning, { borderColor: theme.danger }]} accessibilityLiveRegion="polite">
          {overlap.skipped === "this"
            ? t("scheduleForm.overlapThis", { name: overlap.other.name, time: formatClock(plan.startTime!) })
            : t("scheduleForm.overlapOther", { name: overlap.other.name, time: formatClock(overlap.other.startTime!) })}
        </Text>
      )}
      <Failure error={form.failure} />
      <Button label={form.saving ? t("scheduleForm.busy") : t("scheduleForm.save")} busy={busy} onPress={() => void submit()} />
      {wasSetUp && (
        <Button kind="secondary" label={form.clearing ? t("scheduleForm.clearing") : t("scheduleForm.clear")} busy={busy} onPress={askToClear} />
      )}
    </>
  );
}

interface StepProps {
  ref: (input: TextInputInstance | null) => void;
  step: FormStep;
  zone: string;
  max: number;
  wrong: boolean;
  onMinutes: (minutes: string) => void;
  onLeave: () => void;
  /** Left out for the first one. */
  onMoveUp?: () => void;
  onRemove: () => void;
}

function Step({ ref, step, zone, max, wrong, onMinutes, onLeave, onMoveUp, onRemove }: StepProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View style={[styles.step, { borderColor: theme.border, backgroundColor: theme.surface }]}>
      <View style={styles.stepRow}>
        <Text bold style={styles.stepName}>
          {zone}
        </Text>
        <TextInput
          ref={ref}
          accessibilityLabel={t("scheduleForm.minutes", { zone })}
          inputMode="numeric"
          autoComplete="off"
          value={step.minutes}
          onChangeText={onMinutes}
          onBlur={onLeave}
          style={[styles.minutes, { borderColor: wrong ? theme.danger : theme.textMuted, color: theme.text }]}
        />
        <Text>{t("scheduleForm.minutesShort")}</Text>
      </View>
      {wrong && (
        <Text size="sm" color="danger" accessibilityLiveRegion="polite">
          {t("errors.schedule_minutes_invalid", { count: max })}
        </Text>
      )}
      <View style={styles.stepRow}>
        {onMoveUp && (
          <Button kind="link" label={t("scheduleForm.moveUp")} accessibilityLabel={t("scheduleForm.moveUpNamed", { zone })} onPress={onMoveUp} />
        )}
        <Button kind="link" label={t("scheduleForm.remove")} accessibilityLabel={t("scheduleForm.removeNamed", { zone })} onPress={onRemove} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: touchTarget,
    minHeight: touchTarget,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.sm,
  },
  step: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, borderWidth: 1, borderRadius: radius.md },
  stepRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  stepName: { flex: 1 },
  minutes: {
    width: 72,
    minHeight: touchTarget,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.sm,
    fontSize: fontSize.md,
    textAlign: "right",
  },
  warning: { paddingLeft: spacing.sm, borderLeftWidth: 3 },
});
