import { createHash } from "node:crypto";
import type { DocumentExtractionArtifacts } from "../queries/caseArtifactQueries.js";
import {
  isDegenerateSummaryText,
  makeProviderSummary,
} from "./makeProviderSummary.js";
import {
  providerSummarySystemPrompt,
  type ProviderSummaryInput,
} from "./providerSummaryPrompt.js";
import {
  storedProviderSummariesSchema,
  storedProviderSummaryItemSchema,
  type ProviderSummary,
  type StoredProviderSummaries,
} from "@azime/contracts";

const PROVIDER_SUMMARY_CACHE_VERSION = "provider-summary-v2";
const DEFAULT_PROVIDER_SUMMARY_CONCURRENCY = 2;

export class ProviderSummaryBatchError extends Error {
  readonly providerId: string;
  readonly providerName: string;
  readonly recordCount: number;
  readonly completedCount: number;
  readonly cachedCount: number;
  readonly totalCount: number;
  readonly cause: unknown;

  constructor(params: {
    providerId: string;
    providerName: string;
    recordCount: number;
    completedCount: number;
    cachedCount: number;
    totalCount: number;
    cause: unknown;
  }) {
    const causeMessage =
      params.cause instanceof Error
        ? params.cause.message
        : String(params.cause);
    super(
      `Provider summary failed for ${params.providerName} (${params.recordCount} records): ${causeMessage}`,
    );
    this.name = "ProviderSummaryBatchError";
    this.providerId = params.providerId;
    this.providerName = params.providerName;
    this.recordCount = params.recordCount;
    this.completedCount = params.completedCount;
    this.cachedCount = params.cachedCount;
    this.totalCount = params.totalCount;
    this.cause = params.cause;
  }
}

const getConcurrency = () => {
  const concurrency = Number(
    process.env.PROVIDER_SUMMARY_CONCURRENCY ??
      DEFAULT_PROVIDER_SUMMARY_CONCURRENCY,
  );

  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error("PROVIDER_SUMMARY_CONCURRENCY must be a positive integer");
  }

  return concurrency;
};

const canonicalizeJson = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(canonicalizeJson);
  }
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry !== undefined) {
        sorted[key] = canonicalizeJson(entry);
      }
    }
    return sorted;
  }
  return value;
};

export const computeProviderSummarySourceHash = (
  input: ProviderSummaryInput,
): string => {
  const payload = canonicalizeJson({
    version: PROVIDER_SUMMARY_CACHE_VERSION,
    systemPrompt: providerSummarySystemPrompt,
    providerId: input.providerId,
    providerName: input.providerName,
    providerDiscipline: input.providerDiscipline,
    records: input.records.map((record) => ({
      recordId: record.recordId,
      documentType: record.documentType,
      eventDate: record.eventDate,
      documentMetadata: record.documentMetadata,
      extraction: record.extraction,
    })),
  });

  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
};

export const groupDocumentExtractionArtifactsByProvider = (
  input: DocumentExtractionArtifacts,
): ProviderSummaryInput[] => {
  const groups = new Map<string, ProviderSummaryInput>();

  for (const record of input) {
    if (!record.provider) {
      continue;
    }

    const existingGroup = groups.get(record.provider.id);

    if (existingGroup) {
      existingGroup.records.push(record);
    } else {
      groups.set(record.provider.id, {
        providerId: record.provider.id,
        providerName: record.provider.name,
        providerDiscipline: record.provider.discipline,
        records: [record],
      });
    }
  }

  return [...groups.values()].sort((left, right) =>
    left.providerName.localeCompare(right.providerName),
  );
};

export const findReusableProviderSummary = (
  existingSummaries: readonly ProviderSummary[] | undefined,
  group: ProviderSummaryInput,
  sourceHash: string,
): ProviderSummary | null => {
  if (!existingSummaries?.length) {
    return null;
  }

  const matched =
    existingSummaries.find(
      (summary) =>
        summary.providerId === group.providerId &&
        summary.sourceHash === sourceHash,
    ) ??
    existingSummaries.find(
      (summary) =>
        !summary.providerId &&
        summary.providerName === group.providerName &&
        summary.sourceHash === sourceHash,
    );

  if (!matched || isDegenerateSummaryText(matched.providerSummary)) {
    return null;
  }

  return storedProviderSummaryItemSchema.parse({
    ...matched,
    providerId: group.providerId,
    providerName: group.providerName,
    sourceHash,
  });
};

export type MakeProviderSummariesOptions = {
  existingSummaries?: readonly ProviderSummary[];
  onProgress?: (partial: StoredProviderSummaries) => Promise<void> | void;
  summarizeProvider?: (input: ProviderSummaryInput) => Promise<ProviderSummary>;
  concurrency?: number;
  log?: (message: string) => void;
};

export const makeProviderSummaries = async (
  input: DocumentExtractionArtifacts,
  options: MakeProviderSummariesOptions = {},
): Promise<StoredProviderSummaries> => {
  const providerGroups = groupDocumentExtractionArtifactsByProvider(input);
  const concurrency = options.concurrency ?? getConcurrency();
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error("PROVIDER_SUMMARY_CONCURRENCY must be a positive integer");
  }
  const summarizeProvider = options.summarizeProvider ?? makeProviderSummary;
  const log = options.log;

  const sourceHashByProviderId = new Map<string, string>();
  const completedByProviderId = new Map<string, ProviderSummary>();
  const pendingGroups: ProviderSummaryInput[] = [];

  for (const group of providerGroups) {
    const sourceHash = computeProviderSummarySourceHash(group);
    sourceHashByProviderId.set(group.providerId, sourceHash);

    const cached = findReusableProviderSummary(
      options.existingSummaries,
      group,
      sourceHash,
    );
    if (cached) {
      completedByProviderId.set(group.providerId, cached);
    } else {
      pendingGroups.push(group);
    }
  }

  const cachedCount = completedByProviderId.size;
  log?.(
    `Pass 2B starting: ${providerGroups.length} providers (${cachedCount} cached, ${pendingGroups.length} to generate, concurrency=${concurrency})`,
  );

  const buildSnapshot = (): StoredProviderSummaries =>
    storedProviderSummariesSchema.parse({
      schemaVersion: "v1",
      providerSummaries: providerGroups
        .map((group) => completedByProviderId.get(group.providerId))
        .filter((summary): summary is ProviderSummary => summary !== undefined),
    });

  for (let index = 0; index < pendingGroups.length; index += concurrency) {
    const batch = pendingGroups.slice(index, index + concurrency);
    const settled = await Promise.allSettled(
      batch.map(async (group) => {
        log?.(
          `Pass 2B generating provider "${group.providerName}" (${group.records.length} records)`,
        );
        const summary = await summarizeProvider(group);
        log?.(
          `Pass 2B completed provider "${group.providerName}" (${group.records.length} records)`,
        );
        return storedProviderSummaryItemSchema.parse({
          ...summary,
          providerId: group.providerId,
          providerName: group.providerName,
          sourceHash: sourceHashByProviderId.get(group.providerId),
        });
      }),
    );

    let batchCompletedCount = 0;
    let firstFailure: { group: ProviderSummaryInput; reason: unknown } | null =
      null;

    for (let i = 0; i < settled.length; i += 1) {
      const outcome = settled[i]!;
      const group = batch[i]!;
      if (outcome.status === "fulfilled") {
        completedByProviderId.set(group.providerId, outcome.value);
        batchCompletedCount += 1;
      } else {
        const message =
          outcome.reason instanceof Error
            ? outcome.reason.message
            : String(outcome.reason);
        log?.(
          `Pass 2B failed provider "${group.providerName}" (${group.records.length} records): ${message}`,
        );
        if (firstFailure === null) {
          firstFailure = { group, reason: outcome.reason };
        }
      }
    }

    if (batchCompletedCount > 0 && options.onProgress) {
      await options.onProgress(buildSnapshot());
    }

    if (firstFailure !== null) {
      throw new ProviderSummaryBatchError({
        providerId: firstFailure.group.providerId,
        providerName: firstFailure.group.providerName,
        recordCount: firstFailure.group.records.length,
        completedCount: completedByProviderId.size,
        cachedCount,
        totalCount: providerGroups.length,
        cause: firstFailure.reason,
      });
    }
  }

  return buildSnapshot();
};
