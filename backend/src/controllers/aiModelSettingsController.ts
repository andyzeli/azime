import type { FastifyReply, FastifyRequest } from "fastify";
import {
  aiModelSettingsResponseSchema,
  aiModelSettingsSchema,
} from "@azime/contracts";
import {
  getAiModelSettings,
  saveAiModelSettings,
} from "../queries/aiModelSettingsQueries.js";
import {
  describeEnvDefaults,
  getConfiguredProviders,
} from "../ai/passModelConfig.js";

const buildResponse = (settings: Awaited<ReturnType<typeof getAiModelSettings>>) =>
  aiModelSettingsResponseSchema.parse({
    settings,
    configuredProviders: getConfiguredProviders(),
    envDefaults: describeEnvDefaults(),
  });

export const aiModelSettingsController = {
  getHandler: async (_request: FastifyRequest, reply: FastifyReply) => {
    try {
      const settings = await getAiModelSettings();
      return reply.send(buildResponse(settings));
    } catch (error) {
      console.error(error);
      return reply
        .code(500)
        .send({ error: "Failed to fetch AI model settings" });
    }
  },
  saveHandler: async (request: FastifyRequest, reply: FastifyReply) => {
    const body = aiModelSettingsSchema.safeParse(request.body);
    if (!body.success) {
      return reply
        .code(400)
        .send({ error: body.error.issues[0]?.message ?? "Invalid AI model settings" });
    }
    try {
      const saved = await saveAiModelSettings(body.data);
      return reply.send(buildResponse(saved));
    } catch (error) {
      console.error(error);
      return reply
        .code(500)
        .send({ error: "Failed to save AI model settings" });
    }
  },
};
