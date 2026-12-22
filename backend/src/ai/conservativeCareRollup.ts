import type { CaseInjury, ProviderSummary } from "@azime/contracts";
import type {
  DocumentExtractionArtifact,
  DocumentExtractionArtifacts,
} from "../queries/caseArtifactQueries.js";

// Conservative-care providers (chiropractic, PT, OT) above this record count are
// condensed to a course rollup + milestone visits before Pass 2A and Pass 3A.
export const HIGH_VOLUME_CONSERVATIVE_CARE_THRESHOLD = 8;
export const MAX_CONSERVATIVE_CARE_MILESTONES = 6;

const conservativeCareDisciplineValues = new Set([
  "chiropractic",
  "physical_therapy",
  "occupational_therapy",
  "Chiropractic",
  "Physical Therapy",
  "Occupational Therapy",
]);

export const isConservativeCareDiscipline = (
  discipline: string | null | undefined,
): boolean =>
  typeof discipline === "string" &&
  conservativeCareDisciplineValues.has(discipline);

export type VisitCountSummary = {
  totalVisits: number;
  dateRange: {
    firstDate: string | null;
    lastDate: string | null;
  };
  preInjuryVisitCount: number | null;
  postInjuryVisitCount: number | null;
  undatedVisitCount: number;
};

export type ConservativeCareRollup = {
  providerId: string;
  providerName: string;
  providerDiscipline: string;
  totalRecords: number;
  includedMilestoneRecordIds: number[];
  omittedRoutineRecordCount: number;
  dateRange: {
    firstDate: string | null;
    lastDate: string | null;
  };
  preInjuryVisitCount: number | null;
  postInjuryVisitCount: number | null;
  undatedVisitCount: number;
  providerSummary: string | null;
};

export const computeVisitCountsByInjury = (
  records: ReadonlyArray<{ eventDate: string | null }>,
  injuries?: readonly CaseInjury[],
): VisitCountSummary => {
  const dated = records
    .map((record) => record.eventDate)
    .filter((date): date is string => Boolean(date))
    .sort();
  const injuryDates = (injuries ?? [])
    .map((injury) => injury.date)
    .filter((date): date is string => Boolean(date))
    .sort();
  const earliestInjuryDate = injuryDates[0] ?? null;

  let preInjuryVisitCount = 0;
  let postInjuryVisitCount = 0;
  let undatedVisitCount = 0;

  for (const record of records) {
    if (!record.eventDate) {
      undatedVisitCount += 1;
    } else if (earliestInjuryDate) {
      if (record.eventDate < earliestInjuryDate) {
        preInjuryVisitCount += 1;
      } else {
        postInjuryVisitCount += 1;
      }
    }
  }

  return {
    totalVisits: records.length,
    dateRange: {
      firstDate: dated[0] ?? null,
      lastDate: dated[dated.length - 1] ?? null,
    },
    preInjuryVisitCount: earliestInjuryDate ? preInjuryVisitCount : null,
    postInjuryVisitCount: earliestInjuryDate ? postInjuryVisitCount : null,
    undatedVisitCount,
  };
};

export const sanitizeKeyRecordIds = (
  records: ReadonlyArray<{ recordId: number }>,
  candidateIds: readonly number[],
  maxMilestones = MAX_CONSERVATIVE_CARE_MILESTONES,
): number[] => {
  const validSet = new Set(records.map((record) => record.recordId));
  const chosenSet = new Set(
    candidateIds.filter((id) => Number.isInteger(id) && validSet.has(id)),
  );
  // Preserve chronological order from input records.
  return records
    .filter((record) => chosenSet.has(record.recordId))
    .map((record) => record.recordId)
    .slice(0, maxMilestones);
};

export const selectMilestoneRecords = <T extends { recordId: number }>(
  records: readonly T[],
  keyRecordIds?: readonly number[],
  maxMilestones = MAX_CONSERVATIVE_CARE_MILESTONES,
): T[] => {
  if (records.length <= maxMilestones) {
    return [...records];
  }

  const firstId = records[0]!.recordId;
  const lastId = records[records.length - 1]!.recordId;
  const validKeyIds = sanitizeKeyRecordIds(
    records,
    keyRecordIds ?? [],
    records.length,
  );
  const middleLimit = Math.max(0, maxMilestones - 2);
  const middleIds = validKeyIds
    .filter((id) => id !== firstId && id !== lastId)
    .slice(0, middleLimit);
  const selectedIds = new Set([firstId, ...middleIds, lastId]);

  return records.filter((record) => selectedIds.has(record.recordId));
};

export const findProviderSummaryForProvider = (
  providerSummaries: readonly ProviderSummary[] | undefined,
  provider: { id?: string | null; name?: string | null } | null,
): ProviderSummary | undefined => {
  if (!providerSummaries?.length || !provider) {
    return undefined;
  }

  if (provider.id) {
    const byId = providerSummaries.find(
      (summary) => summary.providerId === provider.id,
    );
    if (byId) {
      return byId;
    }
  }

  if (provider.name) {
    return providerSummaries.find(
      (summary) => summary.providerName === provider.name,
    );
  }

  return undefined;
};

export const buildCompressedCaseSummaryInput = (
  artifacts: DocumentExtractionArtifacts,
  providerSummaries?: readonly ProviderSummary[],
  injuries?: readonly CaseInjury[],
): {
  records: DocumentExtractionArtifacts;
  conservativeCareRollups: ConservativeCareRollup[];
} => {
  const byConservativeProvider = new Map<
    string,
    DocumentExtractionArtifact[]
  >();

  for (const artifact of artifacts) {
    if (
      artifact.provider?.id &&
      isConservativeCareDiscipline(artifact.provider.discipline)
    ) {
      const group = byConservativeProvider.get(artifact.provider.id) ?? [];
      group.push(artifact);
      byConservativeProvider.set(artifact.provider.id, group);
    }
  }

  const keptMilestoneIdsByProvider = new Map<string, Set<number>>();
  const conservativeCareRollups: ConservativeCareRollup[] = [];

  for (const [providerId, providerRecords] of byConservativeProvider) {
    if (providerRecords.length <= HIGH_VOLUME_CONSERVATIVE_CARE_THRESHOLD) {
      continue;
    }

    const provider = providerRecords[0]!.provider!;
    const matchedSummary = findProviderSummaryForProvider(
      providerSummaries,
      provider,
    );
    const milestones = selectMilestoneRecords(
      providerRecords,
      matchedSummary?.keyRecordIds,
    );
    const milestoneIds = milestones.map((record) => record.recordId);
    keptMilestoneIdsByProvider.set(providerId, new Set(milestoneIds));

    const counts = computeVisitCountsByInjury(providerRecords, injuries);
    conservativeCareRollups.push({
      providerId,
      providerName: provider.name,
      providerDiscipline: provider.discipline,
      totalRecords: providerRecords.length,
      includedMilestoneRecordIds: milestoneIds,
      omittedRoutineRecordCount: providerRecords.length - milestoneIds.length,
      dateRange: counts.dateRange,
      preInjuryVisitCount: counts.preInjuryVisitCount,
      postInjuryVisitCount: counts.postInjuryVisitCount,
      undatedVisitCount: counts.undatedVisitCount,
      providerSummary: matchedSummary?.providerSummary ?? null,
    });
  }

  if (keptMilestoneIdsByProvider.size === 0) {
    return { records: artifacts, conservativeCareRollups: [] };
  }

  const records = artifacts.filter((artifact) => {
    const providerId = artifact.provider?.id;
    if (!providerId) {
      return true;
    }
    const keptIds = keptMilestoneIdsByProvider.get(providerId);
    return !keptIds || keptIds.has(artifact.recordId);
  });

  conservativeCareRollups.sort((left, right) =>
    left.providerName.localeCompare(right.providerName),
  );

  return { records, conservativeCareRollups };
};
