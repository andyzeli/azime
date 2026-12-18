import assert from "node:assert/strict";
import test from "node:test";
import { testRecordFixtures } from "../dist/records/testRecordFixtures.js";
import { buildTreatmentEpisodes } from "../dist/queries/treatmentEpisodes.js";

const ptFixture = testRecordFixtures.find((f) => f.documentType === "therapy_note");
const ptNote = (recordId, providerId, regions) => ({
  recordId,
  documentType: "therapy_note",
  eventDate: ptFixture.eventDate,
  documentMetadata: {},
  provider: { id: providerId, name: providerId, kind: "facility", discipline: "Physical Therapy" },
  extraction: { ...ptFixture.summary, regions },
});

test("a therapy provider with no notes for the region gets no episode", () => {
  const episodes = buildTreatmentEpisodes(
    [
      ptNote(1, "spine-pt", ["lumbar_spine"]),
      ptNote(2, "spine-pt", ["cervical_spine"]),
      ptNote(3, "knee-pt", ["knee"]),
    ],
    "lumbar_spine",
  );

  assert.equal(episodes.length, 1);
  assert.equal(episodes[0].documentCount, 1);
  assert.deepEqual(episodes[0].records.map((r) => r.recordId), [1]);
});
