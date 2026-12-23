import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  injuryCausationCheck,
  supportedRegions,
  type CaseInjury,
  type CaseOpinionsResponse,
  type CausationOpinion,
  type RecordReviewInput,
  type Region,
  type StoredRecordReviewAnalysis,
} from "@azime/contracts";
import {
  recordReviewAnalysisQueryOptions,
  runRecordReviewAnalysis,
} from "../../../cases/queries";
import { aiMutationKey } from "../aiRuns";
import { useRegionOpinions } from "../opinions";
import { usePostExamChanges } from "../postExam";
import { CausationAnswer, CausationHeader, RecordedHistory } from "./Causation";
import { RemainingCare } from "./RemainingCare";
import { Btn } from "./shared";
import { TrajectoryBadges } from "./Trajectory";

// Record-review sibling of the Opinions tab's region section: the record-review analysis
// for one region (run here, since there is no visit) and the physician's opinions on it.

const regionLabel = (region: Region) =>
  supportedRegions.find(({ value }) => value === region)?.label ?? region;

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

const injuryLabel = (injury: CaseInjury) =>
  [
    injury.date
      ? new Date(`${injury.date}T00:00:00`).toLocaleDateString(undefined, {
          month: "long",
          day: "numeric",
          year: "numeric",
        })
      : "Undated injury",
    injury.description,
  ]
    .filter(Boolean)
    .join(" · ");

const apiErrorMessage = (error: unknown) =>
  (error as { data?: { error?: string } } | null)?.data?.error ?? "Request failed";

type Trajectory = StoredRecordReviewAnalysis["trajectory"]["subjective"];

export function RecordReviewRegion({
  caseId,
  region,
  injuries,
  opinions: saved,
  hasUnsavedCollateral = false,
}: {
  caseId: string;
  region: Region;
  injuries: CaseInjury[];
  opinions: CaseOpinionsResponse | null;
  hasUnsavedCollateral?: boolean;
}) {
  const queryClient = useQueryClient();
  const options = recordReviewAnalysisQueryOptions(caseId, region);
  const { data: stored, isPending } = useQuery(options);
  const analysis = stored?.analysis;
  const input = stored?.inputSnapshot.input;
  // Unsent edits; null shows the context the last run used.
  const [contextDraft, setContextDraft] = useState<string | null>(null);
  const context = contextDraft ?? input?.physicianContext ?? "";
  const savedCollateral = saved?.opinions.collateralContext?.trim() || null;

  const changed = [
    ...usePostExamChanges(caseId, region, stored?.inputSnapshot.basedOn),
    ...(input && JSON.stringify(input.caseContext.injuries) !== JSON.stringify(injuries)
      ? ["injuries"]
      : []),
    ...(input && (input.collateralContext ?? null) !== savedCollateral
      ? ["deposition / collateral context"]
      : []),
    ...(input && (context.trim() || null) !== input.physicianContext ? ["your context"] : []),
  ];
  const current = !!analysis && !changed.length;

  const run = useMutation({
    mutationKey: aiMutationKey(caseId, "recordReview", region),
    mutationFn: () => runRecordReviewAnalysis(caseId, region, context.trim() || null),
    onSuccess: (result) => {
      queryClient.setQueryData(options.queryKey, result);
      setContextDraft(null);
    },
    // A failed run still saved its snapshot.
    onSettled: () => queryClient.invalidateQueries({ queryKey: options.queryKey }),
  });

  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center gap-2.5 border-b border-slate-200 px-4 py-3">
        <h2 className="text-[13.5px] font-semibold">
          {regionLabel(region)} · record review analysis
        </h2>
        {analysis ? (
          <span className="text-[11px] text-slate-500">
            ran {formatTime(stored.updatedAt)} · {analysis.sourceMetadata.model} ·{" "}
            {stored.inputSnapshot.input.diagnoses.map((d) => d.label).join(", ")}
          </span>
        ) : null}
        <span className="flex-1" />
        <Link
          to="/p_cases/$caseId/analysis"
          search={{ region }}
          params={{ caseId }}
          className="text-[12px] font-semibold text-blue-700 hover:underline"
        >
          Treatment analysis →
        </Link>
      </div>

      <div className="grid gap-2 border-b border-slate-200 px-4 py-3">
        <label className="grid gap-1">
          <span className="text-[11px] font-semibold text-slate-500">
            Your context for this region (optional): anything pertinent the records lack
          </span>
          <textarea
            value={context}
            onChange={(e) => setContextDraft(e.target.value)}
            rows={2}
            className="resize-y rounded-md border border-slate-300 px-2.5 py-1.5 text-[12.5px] focus:border-blue-500 focus:outline-none"
          />
        </label>
        <div className="flex items-center gap-3">
          {hasUnsavedCollateral && !run.isPending ? (
            <span className="text-[12px] font-semibold text-amber-700">
              Save deposition &amp; collateral context above before running.
            </span>
          ) : analysis && changed.length && !run.isPending ? (
            <span className="text-[12px] font-semibold text-amber-700">
              Out of date: {changed.join(", ")} changed since it ran.
            </span>
          ) : null}
          {run.isError ? (
            <span className="text-[12px] font-semibold text-red-700">
              {apiErrorMessage(run.error)}
            </span>
          ) : null}
          <span className="flex-1" />
          <Btn
            variant="primary"
            disabled={run.isPending || current || hasUnsavedCollateral}
            onClick={() => run.mutate()}
          >
            {run.isPending
              ? "Running record review analysis…"
              : analysis
                ? "Re-run analysis"
                : "Run analysis"}
          </Btn>
        </div>
      </div>

      {isPending ? (
        <p className="p-4 text-slate-500">Loading…</p>
      ) : !analysis || !input ? (
        <p className="p-4 text-slate-500">
          {stored
            ? `Inputs frozen ${formatTime(stored.createdAt)}, but the analysis didn't finish. Run it again.`
            : "Not run yet. Decide the diagnoses and review the treatments in Analysis, then run it here."}
        </p>
      ) : (
        <div className="grid gap-4 p-4">
          <div className="rounded-lg bg-slate-50 px-3 py-2">
            <div className="mb-1 text-[10.5px] font-bold tracking-[.05em] text-slate-500">
              RESIDUAL STATUS
            </div>
            <p className="text-[12.5px] text-slate-700">{analysis.residualStatus}</p>
          </div>

          <div className="grid grid-cols-3 gap-3">
            {(
              [
                ["Subjective", analysis.trajectory.subjective],
                ["Functional", analysis.trajectory.functional],
                ["Objective", analysis.trajectory.objective],
              ] as [string, Trajectory][]
            ).map(([label, t]) => (
              <div key={label} className="rounded-lg border border-slate-200 p-3">
                <div className="mb-2 text-[10.5px] font-bold tracking-[.05em] text-slate-500">
                  {label.toUpperCase()} TRAJECTORY
                </div>
                <TrajectoryBadges t={t} />
                <p className="mt-2 text-[12px] leading-relaxed text-slate-600">
                  {t.interpretation}
                </p>
              </div>
            ))}
          </div>

          <InjuryCausation
            caseId={caseId}
            region={region}
            input={input}
            analysis={analysis}
            saved={saved}
          />

          <div className="grid grid-cols-2 gap-3">
            <EvidenceList
              title="Supports a plateau"
              items={analysis.plateauEvidence.supporting}
              className="text-green-700"
            />
            <EvidenceList
              title="Against a plateau"
              items={analysis.plateauEvidence.opposing}
              className="text-amber-700"
            />
          </div>

          <RemainingCare caseId={caseId} region={region} input={input} saved={saved} />
        </div>
      )}
    </section>
  );
}

// Each injury's evidence from the analysis, with the physician's causation opinion for
// every supported diagnosis on that injury. Every change saves.
function InjuryCausation({
  caseId,
  region,
  input,
  analysis,
  saved,
}: {
  caseId: string;
  region: Region;
  input: RecordReviewInput;
  analysis: StoredRecordReviewAnalysis;
  saved: CaseOpinionsResponse | null;
}) {
  const { opinions, save, failed } = useRegionOpinions(caseId, region, saved);
  const injuries = input.caseContext.injuries;
  const issues = injuryCausationCheck(
    opinions,
    input.diagnoses.map((d) => d.canonicalDx),
    injuries.map((i) => i.id)
  );

  const set = (dx: string, injuryId: string, opinion: CausationOpinion | null) => {
    const { [injuryId]: _current, ...rest } = opinions.injuryCausation?.[dx] ?? {};
    save({
      injuryCausation: {
        ...opinions.injuryCausation,
        [dx]: opinion ? { ...rest, [injuryId]: opinion } : rest,
      },
    });
  };

  return (
    <div>
      <CausationHeader issues={issues} />
      <RecordedHistory caseId={caseId} empty="None documented in the records." />
      <div className="grid gap-3">
        {injuries.map((injury) => {
          const evidence = analysis.injuries.find((e) => e.injuryId === injury.id);
          return (
            <div key={injury.id} className="rounded-lg border border-slate-200">
              <div className="border-b border-slate-200 px-3 py-2 text-[12.5px] font-semibold">
                {injuryLabel(injury)}
              </div>
              {evidence ? (
                <div className="grid gap-3 px-3 py-2">
                  <div className="grid grid-cols-2 gap-3 text-[12px] text-slate-700">
                    <div>
                      <div className="mb-0.5 text-[11px] font-semibold text-slate-500">Before</div>
                      {evidence.before}
                    </div>
                    <div>
                      <div className="mb-0.5 text-[11px] font-semibold text-slate-500">After</div>
                      {evidence.after}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <EvidenceList
                      title="Supports a contribution"
                      items={evidence.supporting}
                      className="text-green-700"
                    />
                    <EvidenceList
                      title="Against a contribution"
                      items={evidence.opposing}
                      className="text-amber-700"
                    />
                  </div>
                </div>
              ) : null}
              <div className="grid gap-2 border-t border-slate-200 px-3 py-2">
                {input.diagnoses.map((d) => (
                  <div key={d.canonicalDx}>
                    <div className="mb-1 text-[12px] font-semibold">{d.label}</div>
                    <CausationAnswer
                      opinion={opinions.injuryCausation?.[d.canonicalDx]?.[injury.id]}
                      onChange={(opinion) => set(d.canonicalDx, injury.id, opinion)}
                      failed={failed}
                    />
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function EvidenceList({
  title,
  items,
  className,
}: {
  title: string;
  items: string[];
  className: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <div className={`mb-1.5 text-[11px] font-bold ${className}`}>
        {title} ({items.length})
      </div>
      <ul className="list-disc space-y-1 pl-4 text-[12px] text-slate-700">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
