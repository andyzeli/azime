import type { FastifyReply, FastifyRequest } from "fastify";
import { z, ZodError } from "zod";
import {
  generateRecordReviewAnalysisRequestSchema,
  regionSchema,
  takeRecordReviewSnapshotRequestSchema,
} from "@azime/contracts";
import { caseExists } from "../queries/caseArtifactQueries.js";
import {
  createRecordReviewSnapshot,
  getStoredRecordReviewAnalysis,
  saveRecordReviewAnalysis,
} from "../queries/recordReviewAnalysisQueries.js";
import { makeRecordReviewAnalysis } from "../ai/makeRecordReviewAnalysis.js";
import { MissingPrerequisiteError } from "../errors/missingPrerequisiteError.js";

type Params = { caseId: string; region: string };
const paramsSchema = z.object({
  caseId: z.coerce.number().int().positive(),
  region: regionSchema,
});
function sendError(error: unknown, reply: FastifyReply) {
  if (error instanceof ZodError)
    return reply.code(400).send({ error: "Invalid record review analysis request" });
  if (error instanceof MissingPrerequisiteError)
    return reply.code(409).send({ error: error.message });
  console.error(error);
  return reply.code(500).send({ error: "Record review analysis request failed" });
}

// Mirrors the post-exam analysis endpoints: freeze the input, then run the model on it.
export const recordReviewAnalysisController = {
  takeSnapshotHandler: async (
    request: FastifyRequest<{ Params: Params; Body: unknown }>,
    reply: FastifyReply,
  ) => {
    try {
      const { caseId, region } = paramsSchema.parse(request.params);
      const { physicianContext } = takeRecordReviewSnapshotRequestSchema.parse(request.body);
      if (!(await caseExists(caseId)))
        return reply.code(404).send({ error: "Case not found" });
      return reply
        .code(201)
        .send(await createRecordReviewSnapshot(caseId, region, physicianContext));
    } catch (error) {
      return sendError(error, reply);
    }
  },
  createHandler: async (
    request: FastifyRequest<{ Params: Params; Body: unknown }>,
    reply: FastifyReply,
  ) => {
    try {
      const { caseId, region } = paramsSchema.parse(request.params);
      const { snapshotId } = generateRecordReviewAnalysisRequestSchema.parse(request.body);
      if (!(await caseExists(caseId)))
        return reply.code(404).send({ error: "Case not found" });
      const stored = await getStoredRecordReviewAnalysis(caseId, region, snapshotId);
      if (!stored) return reply.code(404).send({ error: "Snapshot not found" });
      if (stored.analysis)
        throw new MissingPrerequisiteError(
          "This snapshot has already been analyzed. Take a new snapshot to run again",
        );
      const analysis = await makeRecordReviewAnalysis(stored.inputSnapshot.input);
      return reply.send(await saveRecordReviewAnalysis(caseId, region, snapshotId, analysis));
    } catch (error) {
      return sendError(error, reply);
    }
  },
  getHandler: async (
    request: FastifyRequest<{ Params: Params }>,
    reply: FastifyReply,
  ) => {
    try {
      const { caseId, region } = paramsSchema.parse(request.params);
      if (!(await caseExists(caseId)))
        return reply.code(404).send({ error: "Case not found" });
      return reply.send(await getStoredRecordReviewAnalysis(caseId, region));
    } catch (error) {
      return sendError(error, reply);
    }
  },
};
