import { z } from "zod";
import { regionSchema } from "./regions.js";

// One injury event. A case can have several (e.g. two collisions); kept in date order.
export const caseInjurySchema = z
  .object({
    // Stable across edits, so opinions about an injury stay attached to it.
    id: z.uuid(),
    date: z.iso.date().nullable(),
    type: z.enum(["specific", "cumulative", "undetermined"]),
    // What happened, e.g. "Motor vehicle collision" or "Lifting at work".
    description: z.string().trim().max(255).nullable(),
  })
  .strict();

export type CaseInjury = z.infer<typeof caseInjurySchema>;

// "exam": an independent medical examination. "record_review": records only, no exam.
export const caseTrackSchema = z.enum(["exam", "record_review"]);
export type CaseTrack = z.infer<typeof caseTrackSchema>;

export const caseInjuryDetailsSchema = z
  .object({
    injuries: z.array(caseInjurySchema),
    dateOfBirth: z.iso.date().nullable(),
    // Printed in the report header.
    claimNumber: z.string().trim().max(100).nullable(),
    employer: z.string().trim().max(255).nullable(),
    regions: z.array(regionSchema),
  })
  .strict();

export type CaseInjuryDetails = z.infer<typeof caseInjuryDetailsSchema>;

// PUT /cases/:id
export const updateCaseDetailsSchema = caseInjuryDetailsSchema
  .extend({
    patientName: z.string().trim().min(1).max(255),
    patientLastName: z.string().trim().min(1).max(255),
    track: caseTrackSchema,
  })
  .strict();

export type UpdateCaseDetails = z.infer<typeof updateCaseDetailsSchema>;

// A patientcase row as returned by GET /cases.
export type PatientCaseDto = {
  id: number;
  patientName: string | null;
  patientLastName: string | null;
  providerAssigned: string | null;
  caseContact: number | null;
  caseType: string | null;
  caseStatus: string | null;
  track: CaseTrack;
  amaMode: AmaMode;
  referralQuestions: string[];
} & CaseInjuryDetails;

// Whether the referral asks for an AMA rating. "guidance" keeps the AMA exam rows
// (tasks, roots, answers for the report) without rating tables or a rating.
// Set by staff from the referral when the case is created.
export const amaModeSchema = z.enum(["rating", "guidance", "off"]);
export type AmaMode = z.infer<typeof amaModeSchema>;

// PUT /cases/:id/ama-mode
export const updateAmaModeRequestSchema = z
  .object({ amaMode: amaModeSchema })
  .strict();

// PUT /cases/:id/referral-questions; replaces the whole list.
export const updateReferralQuestionsRequestSchema = z
  .object({ referralQuestions: z.array(z.string().trim().min(1)) })
  .strict();
