import { sql } from "drizzle-orm";
import type { FastifyReply, FastifyRequest } from "fastify";
import { db } from "../db/index.js";
import { CaseProviderSummaries, CaseRecordsSummary } from "../db/schema.js";
import { makeCaseSummary } from "../ai/makeCaseSummary.js";
import {
  ProviderSummaryBatchError,
  makeProviderSummaries,
} from "../ai/makeProviderSummaries.js";
import { getStoredCaseSummary } from "../queries/caseSummaryQueries.js";
import { getCaseSummaryCard } from "../queries/caseSummaryCardQueries.js";
import {
  getStoredProviderSummaries,
  upsertStoredProviderSummaries,
} from "../queries/providerSummaryQueries.js";
import {
  caseExists,
  getCaseBaseData,
  getDocumentExtractionArtifacts,
} from "../queries/caseArtifactQueries.js";

export type SummaryStage = "provider_summaries" | "case_summary" | "saving";

export const extractUpstreamStatus = (error: unknown): number | null => {
  const seen = new Set<unknown>();
  let current: unknown = error;

  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const candidate = current as {
      status?: unknown;
      statusCode?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    if (
      typeof candidate.status === "number" &&
      Number.isInteger(candidate.status) &&
      candidate.status >= 400
    ) {
      return candidate.status;
    }
    if (
      typeof candidate.statusCode === "number" &&
      Number.isInteger(candidate.statusCode) &&
      candidate.statusCode >= 400
    ) {
      return candidate.statusCode;
    }
    if (
      typeof candidate.message === "string" &&
      (/\b429\b/.test(candidate.message) ||
        /RESOURCE_EXHAUSTED/i.test(candidate.message))
    ) {
      return 429;
    }
    current = candidate.cause;
  }

  return null;
};

const extractReasonSnippet = (error: unknown): string | null => {
  const raw =
    error instanceof ProviderSummaryBatchError
      ? error.cause instanceof Error
        ? error.cause.message
        : String(error.cause ?? "")
      : error instanceof Error
        ? error.message
        : "";
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  return cleaned.length > 160 ? `${cleaned.slice(0, 157)}...` : cleaned;
};

export const formatAggregateSummaryError = (
  error: unknown,
  context: {
    stage: SummaryStage;
    completedProviders: number;
    totalProviders: number;
  },
) => {
  const upstreamStatus = extractUpstreamStatus(error);
  const prefix =
    upstreamStatus === 429
      ? "Rate limited (429)"
      : upstreamStatus !== null
        ? `Upstream error (${upstreamStatus})`
        : "Failed";
  const statusCode = upstreamStatus === 429 ? 429 : 500;
  const reason = upstreamStatus === null ? extractReasonSnippet(error) : null;
  const reasonSuffix = reason ? `: ${reason}` : "";

  if (error instanceof ProviderSummaryBatchError) {
    const recordLabel = `${error.recordCount} ${error.recordCount === 1 ? "record" : "records"}`;
    const savedNote =
      error.completedCount > 0
        ? ` — ${error.completedCount}/${error.totalCount} providers saved. Retry will reuse saved providers.`
        : ` — 0/${error.totalCount} providers saved.`;
    return {
      statusCode,
      error: `${prefix} during provider summary for ${error.providerName} (${recordLabel})${reasonSuffix}${savedNote}`,
      details: {
        stage: "provider_summaries" as const,
        providerId: error.providerId,
        providerName: error.providerName,
        recordCount: error.recordCount,
        completedProviders: error.completedCount,
        cachedProviders: error.cachedCount,
        totalProviders: error.totalCount,
        upstreamStatus,
      },
    };
  }

  if (context.stage === "case_summary") {
    const savedNote =
      context.totalProviders > 0
        ? ` — all ${context.completedProviders}/${context.totalProviders} provider summaries saved. Retry will skip provider summaries.`
        : ".";
    return {
      statusCode,
      error: `${prefix} during case summary synthesis (Pass 2A)${reasonSuffix}${savedNote}`,
      details: {
        stage: "case_summary" as const,
        completedProviders: context.completedProviders,
        totalProviders: context.totalProviders,
        upstreamStatus,
      },
    };
  }

  return {
    statusCode,
    error: `${prefix} while saving the case summary${reasonSuffix} — ${context.completedProviders}/${context.totalProviders} provider summaries saved.`,
    details: {
      stage: context.stage,
      completedProviders: context.completedProviders,
      totalProviders: context.totalProviders,
      upstreamStatus,
    },
  };
};

const parseCaseId = (value: string) => {
  const caseId = Number(value);
  return Number.isInteger(caseId) && caseId > 0 ? caseId : null;
};
export const caseAggregateSummaryController = {
  getCardHandler: async (
    request: FastifyRequest<{ Params: { caseId: string } }>,
    reply: FastifyReply,
  ) => {
    const caseId = parseCaseId(request.params.caseId);
    if (!caseId) return reply.code(400).send({ error: "Invalid case id" });

    try {
      if (!(await caseExists(caseId))) {
        return reply.code(404).send({ error: "Case not found" });
      }
      return reply.send(await getCaseSummaryCard(caseId));
    } catch (error) {
      console.error(error);
      return reply.code(500).send({ error: "Failed to fetch case summary card" });
    }
  },
  createHandler: async (
    request: FastifyRequest<{ Params: { caseId: string } }>,
    reply: FastifyReply,
  ) => {
    const caseId = Number(request.params.caseId);

    if (Number.isNaN(caseId)) {
      return reply.code(400).send({ error: "Invalid case id" });
    }

    const log = (message: string) =>
      console.log(`[case-summary caseId=${caseId}] ${message}`);
    let stage: SummaryStage = "provider_summaries";
    let completedProviders = 0;
    let totalProviders = 0;

    try {
      if (!(await caseExists(caseId))) {
        return reply.code(404).send({ error: "Case not found" });
      }

      const extractionArtifacts = await getDocumentExtractionArtifacts(caseId);
      const case_base = await getCaseBaseData(caseId);

      if (extractionArtifacts.length === 0) {
        return reply.code(400).send({
          error: "No completed record extractions found for this case",
        });
      }

      // Reuse already-persisted provider summaries whose input records haven't
      // changed, and checkpoint each completed batch before Pass 2A runs so a
      // downstream 429 never discards Pass 2B work.
      const existingProviderSummaries = await getStoredProviderSummaries(caseId)
        .then((stored) => stored?.summary.providerSummaries ?? [])
        .catch(() => []);

      const providerSummaries = await makeProviderSummaries(
        extractionArtifacts,
        {
          existingSummaries: existingProviderSummaries,
          onProgress: (partial) =>
            upsertStoredProviderSummaries(caseId, partial),
          log,
        },
      );
      await upsertStoredProviderSummaries(caseId, providerSummaries);
      completedProviders = providerSummaries.providerSummaries.length;
      totalProviders = providerSummaries.providerSummaries.length;

      stage = "case_summary";
      log(
        `Pass 2A starting case synthesis (${extractionArtifacts.length} records, ${totalProviders} provider summaries)`,
      );
      const aggregateSummary = await makeCaseSummary(
        extractionArtifacts,
        case_base,
        providerSummaries.providerSummaries,
      );
      log("Pass 2A completed case synthesis");

      stage = "saving";
      const storage = await db.transaction(async (transaction) => {
        const storedSummaries = await transaction
          .insert(CaseRecordsSummary)
          .values({
            caseId,
            summary: aggregateSummary,
          })
          .onConflictDoUpdate({
            target: CaseRecordsSummary.caseId,
            // A new id, so every analysis frozen on the old summary reads as stale.
            set: {
              summary: aggregateSummary,
              id: sql`nextval(pg_get_serial_sequence('case_records_summary', 'id'))`,
            },
          })
          .returning({ id: CaseRecordsSummary.id });

        await transaction
          .insert(CaseProviderSummaries)
          .values({ caseId, summary: providerSummaries })
          .onConflictDoUpdate({
            target: CaseProviderSummaries.caseId,
            set: { summary: providerSummaries },
          });

        return {
          caseSummaryId: storedSummaries[0]?.id ?? null,
          providerSummariesCaseId: caseId,
        };
      });

      return reply.send({
        caseId,
        sourceRecordCount: extractionArtifacts.length,
        aggregateSummary,
        providerSummaries,
        storage,
      });
    } catch (error) {
      const formatted = formatAggregateSummaryError(error, {
        stage,
        completedProviders,
        totalProviders,
      });
      console.error(`[case-summary caseId=${caseId}] ${formatted.error}`, error);
      return reply.code(formatted.statusCode).send({
        error: formatted.error,
        details: formatted.details,
      });
    }
  },
  getByCaseIdHandler: async (
    request: FastifyRequest<{ Params: { caseId: string } }>,
    reply: FastifyReply,
  ) => {
    const caseId = parseCaseId(request.params.caseId);

    if (!caseId) {
      return reply.code(400).send({ error: "Invalid case id" });
    }

    try {
      if (!(await caseExists(caseId))) {
        return reply.code(404).send({ error: "Case not found" });
      }

      return reply.send(await getStoredCaseSummary(caseId));
    } catch (error) {
      console.error(error);
      return reply.code(500).send({ error: "Failed to fetch case summary" });
    }
  },
};
