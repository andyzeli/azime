import { createLazyRoute } from "@tanstack/react-router";
import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { Check, ChevronRight } from "lucide-react";
import ReactMarkdown from "react-markdown";
import {
  getProviderDisciplineLabel,
  isNonPhysicianDiscipline,
  type CaseSummaryResponse,
  type ProviderSummary,
} from "@azime/contracts";
import { cn } from "@/lib/utils";
import {
  caseSummaryQueryOptions,
  caseSummaryCardQueryOptions,
  providerSummariesQueryOptions,
  recordsQueryOptions,
  summarizeCase,
  type RecordWithParsedSummary,
} from "../../../cases/queries";
import TimelineColumn from "../components/Timeline";
import { RecordDrawer } from "../components/RecordDetail";
import { Badge, Btn, Cite, Segmented } from "../components/shared";
import {
  HIGH_VOLUME_CONSERVATIVE_CARE_THRESHOLD,
  toTimeline,
} from "../recordPresentation";
import { aiMutationKey } from "../aiRuns";

const apiErrorMessage = (error: unknown) =>
  (error as { data?: { error?: string } } | null)?.data?.error ??
  "Failed to generate the case summary. Please try again.";

// Document types that record a visit's status, so each should get a timeline line.
const visitTypes = [
  "encounter",
  "therapy_note",
  "surgery_report",
  "intervention_report",
];

const workStatusLabels = {
  full_duty: "Full duty",
  modified_duty: "Modified duty",
  off_work: "Off work",
  unknown: "Not documented",
};

function SummaryTab() {
  const { caseId } = Route.useParams();
  const { record, view } = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const { data: records } = useSuspenseQuery(recordsQueryOptions(caseId));
  const { data: caseSummary } = useSuspenseQuery(
    caseSummaryQueryOptions(caseId)
  );
  const { data: providerData } = useSuspenseQuery(
    providerSummariesQueryOptions(caseId)
  );
  const cardQuery = useQuery(caseSummaryCardQueryOptions(caseId));
  const currentWorkStatus = cardQuery.data?.currentWorkStatus;
  const summary = caseSummary?.parsedAggregateSummary ?? null;
  const providers = providerData?.summary.providerSummaries ?? [];
  const timeline = toTimeline(records);
  const completedExtractionCount = records.filter(
    (item) => item.summaryStatus === "completed"
  ).length;
  // The summary reads only extracted records, and the model can skip a visit
  // without any error, so list both here. High-volume conservative-care
  // providers (>8 records) are intentionally rolled up in Pass 2A, so separate
  // their omitted routine visits from genuinely skipped visits.
  const notExtractedCount = records.length - completedExtractionCount;
  const timelineIds = new Set(
    summary?.statusTimeline.map((entry) => Number(entry.recordId))
  );
  const conservativeCountByProviderId = new Map<string, number>();
  for (const item of records) {
    if (
      item.summaryStatus === "completed" &&
      item.provider?.id &&
      isNonPhysicianDiscipline(item.provider.discipline)
    ) {
      conservativeCountByProviderId.set(
        item.provider.id,
        (conservativeCountByProviderId.get(item.provider.id) ?? 0) + 1
      );
    }
  }
  const rolledUpConservativeProviderIds = new Set(
    [...conservativeCountByProviderId.entries()]
      .filter(([, count]) => count > HIGH_VOLUME_CONSERVATIVE_CARE_THRESHOLD)
      .map(([providerId]) => providerId)
  );
  const omittedVisits = summary
    ? records.filter(
        (item) =>
          item.summaryStatus === "completed" &&
          visitTypes.includes(item.documentType) &&
          !timelineIds.has(item.id)
      )
    : [];
  const rolledUpVisitCount = omittedVisits.filter(
    (item) =>
      item.provider?.id != null &&
      rolledUpConservativeProviderIds.has(item.provider.id)
  ).length;
  const notInTimeline = omittedVisits.filter(
    (item) =>
      item.provider?.id == null ||
      !rolledUpConservativeProviderIds.has(item.provider.id)
  );
  const summaryMutation = useMutation({
    mutationKey: aiMutationKey(caseId, "summary"),
    mutationFn: () => summarizeCase(Number(caseId)),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: caseSummaryQueryOptions(caseId).queryKey,
        }),
        queryClient.invalidateQueries({
          queryKey: providerSummariesQueryOptions(caseId).queryKey,
        }),
      ]),
    onError: () =>
      // Refresh provider summaries even on error because Pass 2B checkpoints
      // completed providers before Pass 2A runs.
      queryClient.invalidateQueries({
        queryKey: providerSummariesQueryOptions(caseId).queryKey,
      }),
  });
  const status = summaryMutation.isPending
    ? "Generating…"
    : summaryMutation.isError
      ? "Generation failed"
      : caseSummary?.aggregateSummaryParseError
        ? "Summary unavailable"
        : summary
          ? `generated from ${summary.sourceMetadata.sourceRecordCount} records`
          : "Not generated";

  return (
    <>
      <TimelineColumn events={timeline} selectedId={record} caseId={caseId} />
      <main className="flex min-w-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4 px-5">
        <div className="flex items-center gap-3">
          <Segmented
            size="md"
            value={view ?? "summary"}
            onChange={(next) =>
              navigate({
                search: (prev) => ({
                  ...prev,
                  view: next === "providers" ? "providers" : undefined,
                }),
              })
            }
            options={[
              { value: "summary", label: "Case summary" },
              { value: "providers", label: `Providers · ${providers.length}` },
            ]}
          />
          <Badge
            className={cn(
              "flex items-center gap-1",
              summaryMutation.isError
                ? "bg-red-100 text-red-700"
                : summaryMutation.isPending ||
                    caseSummary?.aggregateSummaryParseError
                  ? "bg-amber-100 text-amber-700"
                  : summary
                    ? "bg-green-100 text-green-700"
                    : "bg-slate-100 text-slate-500"
            )}
          >
            {summary &&
            !summaryMutation.isPending &&
            !summaryMutation.isError &&
            !caseSummary?.aggregateSummaryParseError ? (
              <Check className="size-3" strokeWidth={3} />
            ) : null}
            {status}
          </Badge>
          <span className="flex-1" />
          <Btn
            disabled={
              completedExtractionCount === 0 || summaryMutation.isPending
            }
            onClick={() => summaryMutation.mutate()}
          >
            {summaryMutation.isPending
              ? "Generating…"
              : summary
                ? "Regenerate"
                : "Generate"}
          </Btn>
        </div>

        {summaryMutation.isError ? (
          <p className="text-sm text-red-600">
            {apiErrorMessage(summaryMutation.error)}
          </p>
        ) : null}

        {view === "providers" ? (
          <div className="shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="grid grid-cols-[210px_1fr] gap-3.5 bg-slate-50 px-3.5 py-2 text-[11px] font-bold tracking-[.04em] text-slate-500">
              <span>PROVIDER</span>
              <span>SUMMARY</span>
            </div>
            {providers.length > 0 ? (
              providers.map((provider) => (
                <ProviderRow
                  key={`${caseId}:${provider.providerName}`}
                  provider={provider}
                  records={records}
                />
              ))
            ) : (
              <p className="px-3.5 py-3 text-[12.5px] text-slate-500">
                No provider summaries have been generated yet.
              </p>
            )}
          </div>
        ) : (
          <div
            className={cn(
              "grid gap-3.5",
              record ? "grid-cols-1" : "grid-cols-[1fr_280px]"
            )}
          >
            <div className="flex min-w-0 flex-col gap-3.5">
              <section className="rounded-xl border border-slate-200 bg-white px-5 py-4">
                <h2 className="mb-2 text-[13.5px] font-semibold">
                  Clinical summary
                </h2>
                {caseSummary?.aggregateSummaryParseError ? (
                  <p className="text-[13.5px] text-amber-700">
                    Aggregate summary data exists, but it did not match the
                    current schema.
                  </p>
                ) : summary ? (
                  <>
                    <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-slate-800">
                      {summary.caseWideSummary}
                    </p>
                    {summary.incidentNarrative ? (
                      <SummaryField
                        label="Incident Narrative"
                        value={summary.incidentNarrative}
                      />
                    ) : null}
                    {summary.psychosocialFactors ? (
                      <SummaryField
                        label="Psychosocial Factors"
                        value={summary.psychosocialFactors}
                      />
                    ) : null}
                  </>
                ) : (
                  <p className="text-[13.5px] text-slate-500">
                    {completedExtractionCount === 0
                      ? "Extract the source records first, then generate the case summary."
                      : "No aggregate summary has been generated yet."}
                  </p>
                )}
              </section>
            </div>
            <section className="self-start rounded-xl border border-slate-200 bg-white px-4 py-3.5">
              <h2 className="mb-1.5 text-[13.5px] font-semibold">
                Working diagnoses
              </h2>
              {cardQuery.isPending ? (
                <p className="py-2 text-[12.5px] text-slate-500">
                  Loading diagnoses…
                </p>
              ) : cardQuery.isError ? (
                <p className="py-2 text-[12.5px] text-red-600">
                  Could not load diagnoses.
                </p>
              ) : cardQuery.data.diagnoses.length === 0 ? (
                <p className="py-2 text-[12.5px] text-slate-500">
                  No diagnosis mentions yet.
                </p>
              ) : (
                cardQuery.data.diagnoses.map((dx) => {
                  const disciplineLabels = dx.providerDisciplines
                    .map(getProviderDisciplineLabel)
                    .join(", ");
                  return (
                    <div
                      key={dx.canonicalDx}
                      className="border-t border-slate-100 py-2 text-[12.5px]"
                    >
                      <div>{dx.label || dx.canonicalDx}</div>
                      {dx.icdPrefixes.length > 0 ||
                      (dx.nonPhysicianOnly && disciplineLabels) ? (
                        <div
                          className="mt-1 flex flex-wrap gap-1"
                          aria-label="ICD prefixes"
                        >
                          {dx.icdPrefixes.map((prefix) => (
                            <Badge
                              key={prefix}
                              className="rounded bg-blue-50 text-blue-700"
                            >
                              {prefix}
                            </Badge>
                          ))}
                          {dx.nonPhysicianOnly && disciplineLabels ? (
                            <Badge className="rounded bg-amber-100 text-amber-800">
                              {disciplineLabels} only
                            </Badge>
                          ) : null}
                        </div>
                      ) : null}
                      {!dx.nonPhysicianOnly && disciplineLabels ? (
                        <div className="mt-1 text-[11px] text-slate-500">
                          {disciplineLabels}
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
              <h2 className="mb-1.5 mt-4 text-[13.5px] font-semibold">
                Current work status
              </h2>
              {cardQuery.isPending ? (
                <p className="py-2 text-[12.5px] text-slate-500">
                  Loading work status…
                </p>
              ) : cardQuery.isError ? (
                <p className="py-2 text-[12.5px] text-red-600">
                  Could not load work status.
                </p>
              ) : !currentWorkStatus ? (
                <p className="py-2 text-[12.5px] text-slate-500">
                  No work status available yet.
                </p>
              ) : (
                <>
                  <div className="flex border-t border-slate-100 py-2 text-[12.5px]">
                    <span className="w-[90px] shrink-0 text-slate-500">
                      Work
                    </span>
                    {workStatusLabels[currentWorkStatus.status]}
                  </div>
                  {currentWorkStatus.restrictions.length > 0 ? (
                    <div className="flex border-t border-slate-100 py-2 text-[12.5px]">
                      <span className="w-[90px] shrink-0 text-slate-500">
                        Restrictions
                      </span>
                      <ul className="min-w-0 list-disc space-y-1 pl-4">
                        {currentWorkStatus.restrictions.map(
                          (restriction, index) => (
                            <li key={index}>{restriction}</li>
                          )
                        )}
                      </ul>
                    </div>
                  ) : null}
                  <div className="flex border-t border-slate-100 py-2 text-[12.5px]">
                    <span className="w-[90px] shrink-0 text-slate-500">
                      As of
                    </span>
                    <Cite recordId={String(currentWorkStatus.recordId)}>
                      {currentWorkStatus.date ?? "Undated"}
                    </Cite>
                  </div>
                </>
              )}
            </section>
          </div>
        )}
        {view !== "providers" ? (
          <section className="mt-3.5 rounded-xl border border-slate-200 bg-white px-5 py-4">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-[13.5px] font-semibold">Status timeline</h2>
              <span className="text-[11px] text-slate-500">
                Subjective · objective · functional
              </span>
            </div>
            {summary && rolledUpVisitCount > 0 ? (
              <p className="mt-2 text-[12px] text-slate-500">
                {rolledUpVisitCount} routine chiro/PT visit
                {rolledUpVisitCount === 1 ? "" : "s"} rolled up into{" "}
                <button
                  type="button"
                  onClick={() =>
                    navigate({
                      search: (prev) => ({ ...prev, view: "providers" }),
                    })
                  }
                  className="font-medium text-blue-600 hover:underline"
                >
                  provider summaries
                </button>
                .
              </p>
            ) : null}
            {summary && (notInTimeline.length > 0 || notExtractedCount > 0) ? (
              <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-800">
                {notExtractedCount > 0 ? (
                  <p>
                    {notExtractedCount} record
                    {notExtractedCount === 1 ? " isn't" : "s aren't"} extracted,
                    so the summary doesn't include{" "}
                    {notExtractedCount === 1 ? "it" : "them"}.
                  </p>
                ) : null}
                {notInTimeline.length > 0 ? (
                  <p>
                    No timeline line for {notInTimeline.length} visit record
                    {notInTimeline.length === 1 ? "" : "s"}:{" "}
                    {notInTimeline.map((item, i) => (
                      <span key={item.id}>
                        {i > 0 ? ", " : ""}
                        <Cite recordId={String(item.id)}>
                          {item.eventDate ?? "Undated"}
                          {item.provider ? ` ${item.provider.name}` : ""}
                        </Cite>
                      </span>
                    ))}
                  </p>
                ) : null}
              </div>
            ) : null}
            <StatusTimeline entries={summary?.statusTimeline ?? []} />
          </section>
        ) : null}
      </main>
      <RecordDrawer recordId={record} />
    </>
  );
}

function SummaryField({ label, value }: { label: string; value: string }) {
  return (
    <div className="mt-4">
      <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </h3>
      <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{value}</p>
    </div>
  );
}

function StatusTimeline({
  entries,
}: {
  entries: CaseSummaryResponse["summary"]["statusTimeline"];
}) {
  if (entries.length === 0)
    return (
      <p className="mt-2 text-[12.5px] text-slate-500">
        No status timeline is available yet.
      </p>
    );
  return (
    <div className="mt-2 overflow-x-auto rounded-md border border-slate-200 bg-white">
      <table className="w-full table-fixed text-left text-sm">
        <colgroup>
          <col className="w-44" />
          <col />
          <col />
          <col />
        </colgroup>
        <thead className="border-b border-slate-200 bg-slate-100 text-xs uppercase tracking-wide text-slate-600">
          <tr>
            {["Visit", "Subjective", "Objective", "Functional"].map((label) => (
              <th key={label} className="px-3 py-2 font-medium">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 align-top text-slate-800">
          {entries.map((entry) => (
            <tr key={entry.recordId}>
              <td className="px-3 py-2">
                <Cite recordId={entry.recordId}>
                  <span className="font-medium">{entry.date ?? "Undated"}</span>
                </Cite>
                <div className="text-xs text-slate-500">
                  {[entry.providerName, entry.providerType]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </td>
              <td className="px-3 py-2">{entry.subjective}</td>
              <td className="px-3 py-2">{entry.objective ?? "—"}</td>
              <td className="px-3 py-2">{entry.functional ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProviderRow({
  provider,
  records,
}: {
  provider: ProviderSummary;
  records: RecordWithParsedSummary[];
}) {
  const providerRecords = records.filter(
    (record) => record.provider?.name === provider.providerName
  );
  const specialties = [
    ...new Set(
      providerRecords.flatMap((record) =>
        record.provider
          ? [getProviderDisciplineLabel(record.provider.discipline)]
          : []
      )
    ),
  ];
  const preview = (
    provider.providerSummary
      .split(/\n\s*\n/)
      .find(
        (paragraph) => paragraph.trim() && !paragraph.trim().startsWith("#")
      ) ?? provider.providerSummary
  ).replace(/\*\*/g, "");

  return (
    <details className="group border-t border-slate-100">
      <summary className="grid cursor-pointer list-none grid-cols-[210px_1fr] gap-3.5 px-3.5 py-3 [&::-webkit-details-marker]:hidden">
        <div>
          <div className="flex items-center gap-1.5">
            <ChevronRight className="size-3.5 shrink-0 text-slate-400 transition-transform group-open:rotate-90" />
            <b>{provider.providerName}</b>
          </div>
          <div className="text-[11px] text-slate-500">
            {[
              specialties.join(" / "),
              `${providerRecords.length} record${providerRecords.length === 1 ? "" : "s"}`,
            ]
              .filter(Boolean)
              .join(" · ")}
            <br />
            {provider.dateRange}
          </div>
        </div>
        <p className="line-clamp-2 text-[12.5px] leading-relaxed text-slate-800 group-open:hidden">
          {preview}
        </p>
        <span className="hidden text-[11px] text-slate-500 group-open:block">
          Collapse summary
        </span>
      </summary>
      <div className="grid grid-cols-[210px_1fr] gap-3.5 px-3.5 pb-3">
        <span />
        <div className="space-y-2 text-[12.5px] leading-relaxed text-slate-800 [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5">
          <ReactMarkdown>{provider.providerSummary}</ReactMarkdown>
        </div>
      </div>
    </details>
  );
}

export const Route = createLazyRoute("/p_cases/$caseId/summary")({
  component: SummaryTab,
});
