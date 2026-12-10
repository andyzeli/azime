import {
  draftInputSchema,
  type DraftInput,
  type ReportVariant,
} from "@azime/contracts";
import { mmiRatingSystemPrompt } from "./reportPrompts/mmiRating.js";
import { mmiNoRatingSystemPrompt } from "./reportPrompts/mmiNoRating.js";
import { notAllMmiRatingSystemPrompt } from "./reportPrompts/notAllMmiRating.js";
import { notAllMmiNoRatingSystemPrompt } from "./reportPrompts/notAllMmiNoRating.js";
import { recordReviewSystemPrompt } from "./reportPrompts/recordReview.js";

const systemPrompts: Record<ReportVariant | "record_review", string> = {
  mmi_rating: mmiRatingSystemPrompt,
  mmi_no_rating: mmiNoRatingSystemPrompt,
  not_all_mmi_rating: notAllMmiRatingSystemPrompt,
  not_all_mmi_no_rating: notAllMmiNoRatingSystemPrompt,
  record_review: recordReviewSystemPrompt,
};

export const buildReportDraftUserPrompt = (input: DraftInput) => {
  const draftInput = draftInputSchema.parse(input);
  return draftInput.variant === "record_review"
    ? `Draft the record review report from this input:\n\n${JSON.stringify(draftInput)}`
    : `Draft the IME report from this input:\n\n${JSON.stringify(draftInput)}`;
};

// Dry run and generation use this same validated input/prompt pairing.
export function buildReportDraftRequest(input: DraftInput) {
  const validated = draftInputSchema.parse(input);
  return {
    variant: validated.variant,
    input: validated,
    systemPrompt: systemPrompts[validated.variant],
    userPrompt: buildReportDraftUserPrompt(validated),
  };
}
