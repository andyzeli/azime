import type {
  CaseInjury,
  DocumentType,
  ProviderSummary,
  Region,
  StoredExtraction,
} from "@azime/contracts";
import { safeParseStoredExtraction } from "@azime/contracts";
import {
  computeVisitCountsByInjury,
  findProviderSummaryForProvider,
  HIGH_VOLUME_CONSERVATIVE_CARE_THRESHOLD,
  selectMilestoneRecords,
} from "../ai/conservativeCareRollup.js";
import {
  getDocumentExtractionArtifacts,
  type CaseArtifactProvider,
  type DocumentExtractionArtifact,
  type DocumentExtractionArtifacts,
} from "./caseArtifactQueries.js";

type TreatmentDocumentType =
  "therapy_note" | "encounter" | "intervention_report" | "surgery_report";

type ArtifactOfType<T extends DocumentType> = Omit<
  DocumentExtractionArtifact,
  "documentType" | "extraction"
> & {
  documentType: T;
  extraction: StoredExtraction<T>;
};

export type TreatmentEpisodeRecord<T extends TreatmentDocumentType> = {
  recordId: number;
  eventDate: string | null;
  extraction: StoredExtraction<T>;
};

export type EpisodeCourseSummary = {
  dateRange: {
    firstDate: string | null;
    lastDate: string | null;
  };
  preInjuryVisitCount: number | null;
  postInjuryVisitCount: number | null;
  undatedVisitCount: number;
  omittedRoutineRecordCount: number;
  providerSummary: string | null;
};

type TreatmentEpisodeBase<
  TKind extends string,
  TDocumentType extends TreatmentDocumentType,
> = {
  id: string;
  kind: TKind;
  name: string;
  provider: Partial<CaseArtifactProvider> | null;
  documentCount: number;
  courseSummary?: EpisodeCourseSummary;
  records: TreatmentEpisodeRecord<TDocumentType>[];
};

export type TherapyComponent =
  StoredExtraction<"therapy_note">["therapiesPerformed"][number]["type"];

export type TherapyEpisode = TreatmentEpisodeBase<"therapy", "therapy_note"> & {
  therapyComponents: TherapyComponent[];
};
export type ChiropracticEpisode = TreatmentEpisodeBase<
  "chiropractic",
  "encounter"
>;
export type InterventionEpisode = TreatmentEpisodeBase<
  "intervention",
  "intervention_report"
>;
export type SurgeryEpisode = TreatmentEpisodeBase<"surgery", "surgery_report">;

export type TreatmentEpisode =
  TherapyEpisode | ChiropracticEpisode | InterventionEpisode | SurgeryEpisode;

export type BuildTreatmentEpisodesOptions = {
  providerSummaries?: readonly ProviderSummary[];
  injuries?: readonly CaseInjury[];
};

const ofType = <T extends TreatmentDocumentType>(
  artifacts: DocumentExtractionArtifacts,
  documentType: T,
): ArtifactOfType<T>[] =>
  artifacts.flatMap((artifact) => {
    if (artifact.documentType !== documentType) {
      return [];
    }

    const extraction = safeParseStoredExtraction(
      documentType,
      artifact.extraction,
    );

    if (!extraction.success) {
      throw new Error(
        `Stored extraction for record ${artifact.recordId} is invalid`,
      );
    }

    return [{ ...artifact, documentType, extraction: extraction.data }];
  });

const groupByProvider = <T extends DocumentType>(
  artifacts: ArtifactOfType<T>[],
) => {
  const groups = new Map<string, ArtifactOfType<T>[]>();

  for (const artifact of artifacts) {
    const providerKey = artifact.provider?.id ?? "unassigned";
    const group = groups.get(providerKey) ?? [];
    group.push(artifact);
    groups.set(providerKey, group);
  }

  return [...groups.values()];
};

const toEpisodeRecord = <T extends TreatmentDocumentType>(
  artifact: ArtifactOfType<T>,
): TreatmentEpisodeRecord<T> => ({
  recordId: artifact.recordId,
  eventDate: artifact.eventDate,
  extraction: artifact.extraction,
});

const compressHighVolumeEpisode = <T extends "therapy_note" | "encounter">(
  applicable: ArtifactOfType<T>[],
  provider: CaseArtifactProvider | null,
  options?: BuildTreatmentEpisodesOptions,
): {
  records: TreatmentEpisodeRecord<T>[];
  courseSummary?: EpisodeCourseSummary;
} => {
  if (applicable.length <= HIGH_VOLUME_CONSERVATIVE_CARE_THRESHOLD) {
    return { records: applicable.map(toEpisodeRecord) };
  }

  const matchedSummary = findProviderSummaryForProvider(
    options?.providerSummaries,
    provider,
  );
  const milestones = selectMilestoneRecords(
    applicable,
    matchedSummary?.keyRecordIds,
  );
  const counts = computeVisitCountsByInjury(applicable, options?.injuries);

  return {
    records: milestones.map(toEpisodeRecord),
    courseSummary: {
      dateRange: counts.dateRange,
      preInjuryVisitCount: counts.preInjuryVisitCount,
      postInjuryVisitCount: counts.postInjuryVisitCount,
      undatedVisitCount: counts.undatedVisitCount,
      omittedRoutineRecordCount: applicable.length - milestones.length,
      providerSummary: matchedSummary?.providerSummary ?? null,
    },
  };
};

export const buildPhysicalTherapyEpisodes = (
  artifacts: DocumentExtractionArtifacts,
  region: Region,
  options?: BuildTreatmentEpisodesOptions,
): TherapyEpisode[] =>
  // Filter before grouping: a provider with no notes for this region gets no episode.
  groupByProvider(
    ofType(artifacts, "therapy_note").filter((r) =>
      r.extraction.regions.includes(region),
    ),
  ).map((applicable) => {
    const provider = applicable[0]?.provider ?? null;
    const firstRecordId = applicable[0]!.recordId;
    const therapyComponents = [
      ...new Set(
        applicable.flatMap((record) =>
          record.extraction.therapiesPerformed.map(({ type }) => type),
        ),
      ),
    ];
    const { records, courseSummary } = compressHighVolumeEpisode(
      applicable,
      provider,
      options,
    );
    return {
      id: `therapy:${provider?.id ?? "unassigned"}:${firstRecordId}`,
      kind: "therapy",
      name: provider?.discipline ?? "Therapy",
      provider: {
        name: provider?.name,
        kind: provider?.kind,
        discipline: provider?.discipline,
      },
      documentCount: applicable.length,
      ...(courseSummary ? { courseSummary } : {}),
      therapyComponents,
      records,
    };
  });

export const buildChiropracticEpisodes = (
  artifacts: DocumentExtractionArtifacts,
  region: Region,
  options?: BuildTreatmentEpisodesOptions,
): ChiropracticEpisode[] =>
  groupByProvider(
    ofType(artifacts, "encounter").filter(
      (artifact) =>
        artifact.provider?.discipline === "Chiropractic" &&
        artifact.extraction.regions.includes(region),
    ),
  ).map((applicable) => {
    const provider = applicable[0]?.provider ?? null;
    const firstRecordId = applicable[0]!.recordId;
    const { records, courseSummary } = compressHighVolumeEpisode(
      applicable,
      provider,
      options,
    );
    return {
      id: `chiropractic:${provider?.id ?? "unassigned"}:${firstRecordId}`,
      kind: "chiropractic",
      name: "Chiropractic",
      //provider,
      provider: {
        name: provider?.name,
        kind: provider?.kind,
        discipline: provider?.discipline,
      },
      documentCount: applicable.length,
      ...(courseSummary ? { courseSummary } : {}),
      records,
    };
  });

export const buildInterventionEpisodes = (
  artifacts: DocumentExtractionArtifacts,
  region: Region,
): InterventionEpisode[] =>
  ofType(artifacts, "intervention_report")
    .filter((record) => record.extraction.region === region)
    .map((record) => ({
      id: `intervention:${record.recordId}`,
      kind: "intervention",
      name: record.extraction.name,
      provider: {
        name: record.provider?.name,
        kind: record.provider?.kind,
        discipline: record.provider?.discipline,
      },
      documentCount: 1,
      records: [toEpisodeRecord(record)],
    }));

export const buildSurgeryEpisodes = (
  artifacts: DocumentExtractionArtifacts,
): SurgeryEpisode[] =>
  ofType(artifacts, "surgery_report").map((record) => ({
    id: `surgery:${record.recordId}`,
    kind: "surgery",
    name:
      record.extraction.proceduresPerformed
        .map(({ name, bodySite }) => `${name} ${bodySite}`.trim())
        .join("; ") || "Surgery",
    provider: {
      name: record.provider?.name,
      kind: record.provider?.kind,
      discipline: record.provider?.discipline,
    },
    documentCount: 1,
    records: [toEpisodeRecord(record)],
  }));

const firstEpisodeDate = (episode: TreatmentEpisode) =>
  episode.courseSummary?.dateRange.firstDate ??
  episode.records[0]?.eventDate ??
  "9999-12-31";

export const buildTreatmentEpisodes = (
  artifacts: DocumentExtractionArtifacts,
  region: Region,
  options?: BuildTreatmentEpisodesOptions,
): TreatmentEpisode[] =>
  [
    ...buildPhysicalTherapyEpisodes(artifacts, region, options),
    ...buildChiropracticEpisodes(artifacts, region, options),
    ...buildInterventionEpisodes(artifacts, region),
    ...buildSurgeryEpisodes(artifacts),
  ].sort(
    (left, right) =>
      firstEpisodeDate(left).localeCompare(firstEpisodeDate(right)) ||
      left.id.localeCompare(right.id),
  );

export const getTreatmentEpisodes = async (
  caseId: number,
  region: Region,
  options?: BuildTreatmentEpisodesOptions,
): Promise<TreatmentEpisode[]> =>
  buildTreatmentEpisodes(
    await getDocumentExtractionArtifacts(caseId),
    region,
    options,
  );
