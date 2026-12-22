import { eq } from "drizzle-orm";
import {
  aiModelSettingsSchema,
  emptyAiModelSettings,
  type AiModelSettings,
  type PracticeSettings as PracticeSettingsDoc,
} from "@azime/contracts";
import { db } from "../db/index.js";
import { PracticeSettings as PracticeSettingsTable } from "../db/schema.js";

// Stored alongside practice settings (id 1 = report letterhead/signer,
// id 2 = per-pass AI model overrides) to avoid a separate table migration.
const AI_MODEL_SETTINGS_ROW_ID = 2;

export async function getAiModelSettings(): Promise<AiModelSettings> {
  const [row] = await db
    .select({ settings: PracticeSettingsTable.settings })
    .from(PracticeSettingsTable)
    .where(eq(PracticeSettingsTable.id, AI_MODEL_SETTINGS_ROW_ID));

  if (!row) {
    return emptyAiModelSettings();
  }

  const parsed = aiModelSettingsSchema.safeParse(row.settings);
  return parsed.success ? parsed.data : emptyAiModelSettings();
}

export async function saveAiModelSettings(
  settings: AiModelSettings,
): Promise<AiModelSettings> {
  const validated = aiModelSettingsSchema.parse(settings);
  const storedPayload = validated as unknown as PracticeSettingsDoc;

  await db
    .insert(PracticeSettingsTable)
    .values({ id: AI_MODEL_SETTINGS_ROW_ID, settings: storedPayload })
    .onConflictDoUpdate({
      target: PracticeSettingsTable.id,
      set: { settings: storedPayload, updatedAt: new Date() },
    });

  return validated;
}
