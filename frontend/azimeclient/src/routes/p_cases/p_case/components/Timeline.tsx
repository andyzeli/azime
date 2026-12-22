import { Fragment, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { EventDot } from "./shared";
import {
  HIGH_VOLUME_CONSERVATIVE_CARE_THRESHOLD,
  type TimelineEvent,
} from "../recordPresentation";

const monthLabel = (isoDate: string | null) =>
  isoDate === null
    ? "UNDATED"
    : new Date(isoDate)
        .toLocaleString("en-US", {
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        })
        .toUpperCase();

// Preserves the user's explicit toggle choice across Summary/Records tab switches
// within the same case, while resetting cleanly for other cases.
const hideConservativeOverrides = new Map<string, boolean>();

export default function TimelineColumn({
  selectedId,
  caseId,
  events,
}: {
  selectedId?: string;
  caseId: string;
  events: TimelineEvent[];
}) {
  const conservativeCount = events.filter((e) => e.isConservativeCare).length;
  const defaultHideConservative =
    conservativeCount > HIGH_VOLUME_CONSERVATIVE_CARE_THRESHOLD &&
    conservativeCount < events.length;

  const [overrideState, setOverrideState] = useState<{
    caseId: string;
    value: boolean | undefined;
  }>(() => ({
    caseId,
    value: hideConservativeOverrides.get(caseId),
  }));

  const override =
    overrideState.caseId === caseId
      ? overrideState.value
      : hideConservativeOverrides.get(caseId);
  const hideConservative =
    conservativeCount > 0 && (override ?? defaultHideConservative);

  const toggleHideConservative = () => {
    const next = !hideConservative;
    hideConservativeOverrides.set(caseId, next);
    setOverrideState({ caseId, value: next });
  };

  const visibleEvents = hideConservative
    ? events.filter((event) => !event.isConservativeCare)
    : events;

  return (
    <aside className="flex w-[290px] shrink-0 flex-col border-r border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-4 py-3">
        <div className="flex items-baseline gap-2">
          <span className="text-[13.5px] font-semibold">Timeline</span>
          <span className="text-[11px] text-slate-500">
            {hideConservative
              ? `${visibleEvents.length} of ${events.length} records`
              : `${events.length} records`}
          </span>
        </div>
        {conservativeCount > 0 ? (
          <div className="mt-2">
            <button
              type="button"
              onClick={toggleHideConservative}
              aria-pressed={hideConservative}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
                hideConservative
                  ? "border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200/70"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              )}
            >
              {hideConservative ? (
                <>
                  <EyeOff className="size-3 text-slate-500" />
                  <span>Chiro/PT hidden ({conservativeCount})</span>
                  <span className="text-blue-600">Show</span>
                </>
              ) : (
                <>
                  <Eye className="size-3 text-slate-400" />
                  <span>Hide chiro/PT ({conservativeCount})</span>
                </>
              )}
            </button>
          </div>
        ) : null}
      </div>
      <div className="relative min-h-0 flex-1 overflow-y-auto px-2.5 pb-5 pt-1">
        {visibleEvents.length > 0 ? (
          <>
            <div className="absolute bottom-0 left-[25px] top-0 w-0.5 bg-slate-200" />
            {visibleEvents.map((event, i) => {
              const month = monthLabel(event.date);
              const showMonth =
                i === 0 || monthLabel(visibleEvents[i - 1].date) !== month;
              return (
                <Fragment key={event.id}>
                  {showMonth ? (
                    <div className="relative mb-1 ml-10 mt-3 text-[10px] font-bold tracking-[.07em] text-slate-400">
                      {month}
                    </div>
                  ) : null}
                  <Link
                    to="."
                    params={{ caseId }}
                    search={(prev) => ({ ...prev, record: event.id })}
                    aria-current={event.id === selectedId ? "true" : undefined}
                    className={cn(
                      "relative flex gap-3 rounded-lg py-1.5 pl-0.5 pr-2 hover:bg-slate-50",
                      event.id === selectedId &&
                        "bg-blue-50 outline outline-[1.5px] outline-blue-200 hover:bg-blue-50"
                    )}
                  >
                    <EventDot kind={event.kind} />
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-slate-400">
                        {event.date ?? "Date not documented"}
                      </div>
                      <div className="text-[13px] font-semibold text-slate-900">
                        {event.name}
                      </div>
                      <div className="line-clamp-2 text-[11.5px] leading-snug text-slate-500">
                        {event.detail}
                      </div>
                    </div>
                  </Link>
                </Fragment>
              );
            })}
          </>
        ) : hideConservative ? (
          <div className="px-2 py-4 text-[12px] text-slate-500">
            All {events.length} records are hidden (chiro/PT).{" "}
            <button
              type="button"
              onClick={toggleHideConservative}
              className="font-medium text-blue-600 hover:underline"
            >
              Show all
            </button>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
