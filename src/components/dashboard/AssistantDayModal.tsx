import { useMemo } from "react";
import { Loader2, Lock } from "lucide-react";
import type { BlockState, EntityId } from "../../types";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "../ui/sheet";
import { BLOCK_STYLES, formatDurationSlots, slotsToBlocks, TIME_SLOTS } from "./blockStyles";
import { useAssistantsList } from "../../hooks/api/useAssistants";
import { useSchedulesList } from "../../hooks/api/useSchedules";
import { useAbsencesList } from "../../hooks/api/useAbsences";
import { useAssistantSchedules } from "../../hooks/api/useAssistantSchedules";
import { useAssistantExceptions } from "../../hooks/api/useAssistantExceptions";
import {
  useOperatingCalendar,
  useOperatingExceptions,
  useOperatingRules,
} from "../../hooks/api/useOperatingHours";
import { useHolidaysList } from "../../hooks/api/useHolidays";
import {
  buildDayMatrixFromApi,
  getDateInfo,
  hasGeneratedScheduleForDate,
  resolveSchoolDayStatusByIsoDate,
} from "../../utils/scheduleMatrixUtils";
import type { LunchBlockApi } from "../../api/services/schedules.service";

interface AssistantDayModalProps {
  assistantId: EntityId | null;
  dayOffset?: number;
  lunchBlocksByDate?: Record<string, Record<string, LunchBlockApi>>;
  onClose: () => void;
  onViewProfile: () => void;
  onMarkAbsence: (assistantName: string, dateIso?: string) => void;
}

export default function AssistantDayModal({
  assistantId,
  dayOffset = 0,
  lunchBlocksByDate,
  onClose,
  onViewProfile,
  onMarkAbsence,
}: AssistantDayModalProps) {
  const dayInfo = getDateInfo(dayOffset);

  const { data: assistants = [] } = useAssistantsList();
  const { data: schedules = [], isLoading: isLoadingSchedules } = useSchedulesList({
    start_date: dayInfo.isoDate,
    end_date: dayInfo.isoDate,
  });
  const { data: absencesRes } = useAbsencesList({
    start_date: dayInfo.isoDate,
    end_date: dayInfo.isoDate,
    per_page: 100,
  });
  const { data: calendarDays = [] } = useOperatingCalendar(
    dayInfo.isoDate,
    dayInfo.isoDate
  );
  const { data: operatingRules = [] } = useOperatingRules();
  const { data: operatingExceptions = [] } = useOperatingExceptions();
  const { data: holidays = [] } = useHolidaysList();

  const operatingSources = useMemo(
    () => ({
      calendarDays,
      operatingRules,
      operatingExceptions,
      holidays,
    }),
    [calendarDays, operatingRules, operatingExceptions, holidays]
  );

  const schoolStatus = useMemo(
    () => resolveSchoolDayStatusByIsoDate(dayInfo.isoDate, operatingSources),
    [dayInfo.isoDate, operatingSources]
  );

  if (assistantId === null) return null;

  const { data: assistantProfiles = [] } = useAssistantSchedules(
    assistantId ? String(assistantId) : ""
  );
  const { data: assistantExceptions = [] } = useAssistantExceptions(
    assistantId ? String(assistantId) : ""
  );

  const profilesByAssistant = useMemo(
    () => (assistantId ? { [String(assistantId)]: assistantProfiles } : {}),
    [assistantId, assistantProfiles]
  );
  const exceptionsByAssistant = useMemo(
    () => (assistantId ? { [String(assistantId)]: assistantExceptions } : {}),
    [assistantId, assistantExceptions]
  );

  const matchedAssistant = assistants.find((a) => String(a.id) === String(assistantId));
  const matchedSchedule = !matchedAssistant
    ? schedules.find((sc) => String(sc.assistant_id) === String(assistantId))
    : undefined;

  const assistant = matchedAssistant
    ? matchedAssistant
    : matchedSchedule
    ? {
        id: matchedSchedule.assistant_id,
        name:
          matchedSchedule.is_anonymized ||
          matchedSchedule.assistant_name === "Assistente Anonimizado"
            ? "Assistente Anonimizado"
            : matchedSchedule.assistant_name ||
              `Assistente #${String(matchedSchedule.assistant_id).slice(0, 6)}`,
        initials:
          matchedSchedule.is_anonymized ||
          matchedSchedule.assistant_name === "Assistente Anonimizado"
            ? "AN"
            : (matchedSchedule.assistant_name || "AS")
                .split(" ")
                .map((p) => p[0])
                .join("")
                .slice(0, 2)
                .toUpperCase(),
        school_id: matchedSchedule.school_id,
        is_anonymized:
          Boolean(matchedSchedule.is_anonymized) ||
          matchedSchedule.assistant_name === "Assistente Anonimizado",
        is_temporary_transfer: Boolean(matchedSchedule.is_temporary_transfer),
        origin_school_name: matchedSchedule.origin_school_name || undefined,
        active: !(matchedSchedule.is_anonymized || matchedSchedule.is_inactive),
        is_active: !(matchedSchedule.is_anonymized || matchedSchedule.is_inactive),
      }
    : null;

  if (!assistant) return null;

  const isAnonymized = Boolean(assistant.is_anonymized);

  const hasScheduleGenerated = hasGeneratedScheduleForDate(
    dayInfo.isoDate,
    schedules
  );

  const { matrix, slotMetaByAssistant } = buildDayMatrixFromApi({
    isoDate: dayInfo.isoDate,
    isOpen: schoolStatus.isOpen,
    assistants: [assistant],
    schedules,
    absences: absencesRes?.data || [],
    lunchBlocksForDate: lunchBlocksByDate?.[dayInfo.isoDate],
    profilesByAssistant,
    exceptionsByAssistant,
  });

  const slots = matrix[assistant.id] || Array(96).fill("off");
  const meta = slotMetaByAssistant[assistant.id] || {};
  const blocks = slotsToBlocks(slots, meta).filter((b) => b.state !== "off");

  const colorMap: Record<BlockState, string> = {
    work: "border-l-[#6366F1] bg-[#6366F1]/8",
    surveillance: "border-l-[#A855F7] bg-[#A855F7]/8",
    lunch: "border-l-[#F59E0B] bg-[#F59E0B]/8",
    absent: "border-l-destructive bg-destructive/8",
    off: "border-l-border bg-muted/10",
    cleaning: "border-l-[#06B6D4] bg-[#06B6D4]/8",
    collection: "border-l-[#EC4899] bg-[#EC4899]/8",
    delivery: "border-l-[#10B981] bg-[#10B981]/8",
  };


  const summary = {
    work: 0,
    surveillance: 0,
    cleaning: 0,
    collection: 0,
    delivery: 0,
    lunch: 0,
  };
  slots.forEach((s) => {
    if (s in summary) summary[s as keyof typeof summary]++;
  });

  const toH = (n: number) => {
    const mins = n * 15;
    return `${Math.floor(mins / 60)}h${
      mins % 60 ? String(mins % 60).padStart(2, "0") : ""
    }`;
  };

  return (
    <Sheet open={assistantId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="w-80 sm:w-96 p-0 border-l border-border bg-card shadow-2xl flex flex-col h-full"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-border flex items-start gap-3 bg-muted/10">
          <div
            className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${
              isAnonymized
                ? "bg-muted text-muted-foreground border border-border"
                : "bg-primary/10 text-primary"
            }`}
          >
            <span className="text-sm font-bold font-mono">
              {assistant.initials}
            </span>
          </div>
          <div className="flex-1 min-w-0 pr-6">
            <div className="flex items-center gap-1.5 min-w-0">
              <SheetTitle className="font-semibold text-foreground text-sm truncate">
                {assistant.name}
              </SheetTitle>
              {isAnonymized && (
                <Badge
                  variant="outline"
                  className="text-[10px] px-1.5 py-0 h-4 bg-muted text-muted-foreground border-border shrink-0"
                >
                  RGPD
                </Badge>
              )}
            </div>
            <SheetDescription className="text-xs text-muted-foreground font-mono mt-0.5">
              {dayInfo.dateStr} ({dayInfo.dayName}) · Horário do dia
            </SheetDescription>
            {assistant.exception && (
              <div className="mt-1">
                <Badge
                  variant="outline"
                  className="text-[#D97706] border-[#D97706]/30 bg-[#D97706]/10 text-[10px]"
                >
                  {assistant.exception}
                </Badge>
              </div>
            )}
          </div>
        </div>

        {/* Stats */}
        <div className="px-5 py-3 border-b border-border grid grid-cols-3 gap-2 bg-card">
          {[
            {
              label: "Trabalho",
              value: toH(
                summary.work +
                  summary.cleaning +
                  summary.collection +
                  summary.delivery
              ),
              color: "text-[#6366F1]",
            },
            {
              label: "Vigilância",
              value: toH(summary.surveillance),
              color: "text-[#A855F7]",
            },
            {
              label: "Pausa",
              value: toH(summary.lunch),
              color: "text-[#F59E0B]",
            },
          ].map((s) => (
            <div key={s.label} className="text-center">
              <p className={`text-sm font-mono font-semibold ${s.color}`}>
                {s.value}
              </p>
              <p className="text-[10px] text-muted-foreground">{s.label}</p>
            </div>
          ))}
        </div>

        {/* Timeline */}
        <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
          {isLoadingSchedules ? (
            <div className="flex flex-col items-center justify-center py-16 space-y-3 text-muted-foreground">
              <Loader2 size={22} className="animate-spin text-primary" />
              <p className="text-xs">A carregar tarefas do dia...</p>
            </div>
          ) : !schoolStatus.isOpen ? (
            <div className="text-center py-12 px-4 space-y-2">
              <p className="text-sm font-semibold text-foreground">
                {schoolStatus.title}
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {schoolStatus.detail}
              </p>
            </div>
          ) : blocks.length === 0 ? (
            <div className="text-center py-12 px-4 space-y-1.5 text-muted-foreground">
              <p className="text-sm font-medium text-foreground">
                {!hasScheduleGenerated
                  ? "A escala ainda não foi gerada para este dia"
                  : "Sem tarefas atribuídas neste dia"}
              </p>
              <p className="text-xs text-muted-foreground">
                {!hasScheduleGenerated
                  ? `Ainda não existem tarefas geradas para ${dayInfo.dayName}, ${dayInfo.dateStr}.`
                  : "O assistente não tem atividades nem vigilâncias escaladas para este dia."}
              </p>
            </div>
          ) : (
            blocks.map((block, i) => {
              const startTime = TIME_SLOTS[block.start];
              const endTime =
                TIME_SLOTS[Math.min(block.start + block.count, 95)] || "24:00";
              const durationStr = formatDurationSlots(block.count);
              const styleConfig = BLOCK_STYLES[block.state];
              const activityLabel = block.activityName || styleConfig.label;

              return (
                <div
                  key={`${block.start}-${i}`}
                  className={`border-l-4 rounded-r-lg px-3.5 py-2.5 transition-all shadow-2xs ${
                    block.state === "lunch"
                      ? "border-l-[#F59E0B] bg-[#F59E0B]/8"
                      : block.state === "absent"
                      ? "border-l-destructive bg-destructive/8"
                      : colorMap[block.state] || "border-l-primary bg-primary/5"
                  }`}
                  style={
                    block.activityColor
                      ? { borderLeftColor: block.activityColor }
                      : undefined
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="text-xs font-semibold truncate"
                        style={
                          block.activityColor
                            ? { color: block.activityColor }
                            : undefined
                        }
                      >
                        {activityLabel}
                      </span>
                      {block.isFallback && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-mono font-medium">
                          Base
                        </span>
                      )}
                      {block.isLocked && (
                        <Lock
                          size={11}
                          className="text-muted-foreground shrink-0"
                        />
                      )}
                    </div>
                    <span className="text-[10px] font-mono text-muted-foreground shrink-0 font-medium">
                      {durationStr}
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-1 text-[10px] font-mono text-muted-foreground">
                    <span>
                      {startTime} – {endTime}
                    </span>
                    {!block.activityName && (
                      <span className="uppercase text-[9px] tracking-wide text-muted-foreground/80 font-sans">
                        {styleConfig.label}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-border space-y-2 bg-card">
          {!isAnonymized && (
            <Button
              type="button"
              variant="outline"
              size="default"
              onClick={() => {
                onClose();
                onMarkAbsence(assistant.name, dayInfo.isoDate);
              }}
              className="w-full text-destructive border-destructive/20 hover:bg-destructive/10 hover:text-destructive cursor-pointer"
            >
              Marcar Falta
            </Button>
          )}
          <Button
            type="button"
            variant="default"
            size="default"
            onClick={() => {
              onClose();
              onViewProfile();
            }}
            className="w-full cursor-pointer"
          >
            Ver Perfil Completo
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
