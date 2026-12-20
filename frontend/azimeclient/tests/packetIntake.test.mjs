import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import { PDFDocument, degrees } from "pdf-lib";

async function loadTypeScript(relativePath) {
  const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2020,
    },
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
  );
}

const logic = await loadTypeScript(
  "../src/routes/cases/case/components/packetIntakeLogic.ts",
);

test("buildContiguousRange clamps and orders reversed ranges", () => {
  assert.deepEqual(logic.buildContiguousRange(12, 15, 20), [12, 13, 14, 15]);
  assert.deepEqual(logic.buildContiguousRange(15, 12, 20), [12, 13, 14, 15]);
  assert.deepEqual(logic.buildContiguousRange(-2, 3, 10), [1, 2, 3]);
  assert.deepEqual(logic.buildContiguousRange(8, 99, 10), [8, 9, 10]);
});

test("togglePageInSelection adds/removes pages while never leaving an empty selection", () => {
  assert.deepEqual(logic.togglePageInSelection([8, 9, 10], 9, 12), [8, 10]);
  assert.deepEqual(logic.togglePageInSelection([8, 10], 9, 12), [8, 9, 10]);
  assert.deepEqual(logic.togglePageInSelection([8], 8, 12), [8]);
});

test("formatPageSelectionLabel formats single pages, ranges, and non-contiguous selections", () => {
  assert.equal(logic.formatPageSelectionLabel([4]), "p. 4");
  assert.equal(logic.formatPageSelectionLabel([8, 9, 10]), "pp. 8–10");
  assert.equal(
    logic.formatPageSelectionLabel([8, 9, 11, 13, 14]),
    "pp. 8–9, 11, 13–14",
  );
});

test("findNextUnhandledPage advances sequentially and wraps around for earlier gaps", () => {
  const statuses = { 1: "uploaded", 2: "skipped", 4: "uploaded", 5: "uploaded" };
  assert.equal(logic.findNextUnhandledPage(statuses, 2, 6), 3);
  assert.equal(logic.findNextUnhandledPage(statuses, 5, 6), 6);
  // After page 6 is handled, wrap around to find page 3.
  assert.equal(
    logic.findNextUnhandledPage({ ...statuses, 6: "uploaded" }, 6, 6),
    3,
  );
  // All pages handled returns null.
  assert.equal(
    logic.findNextUnhandledPage(
      { ...statuses, 3: "uploaded", 6: "skipped" },
      6,
      6,
    ),
    null,
  );
});

test("resolveDocumentTypeShortcut maps single keys and cycles I-types", () => {
  assert.equal(logic.resolveDocumentTypeShortcut("e", ""), "encounter");
  assert.equal(logic.resolveDocumentTypeShortcut("T", "encounter"), "therapy_note");
  assert.equal(logic.resolveDocumentTypeShortcut("s", ""), "surgery_report");
  assert.equal(logic.resolveDocumentTypeShortcut("w", ""), "workstatus");
  assert.equal(logic.resolveDocumentTypeShortcut("l", ""), "legal_summary");
  assert.equal(logic.resolveDocumentTypeShortcut("o", ""), "generic");
  // Repeated 'i' cycles through Imaging -> Intervention -> Incident -> Imaging.
  assert.equal(logic.resolveDocumentTypeShortcut("i", ""), "imaging_report");
  assert.equal(
    logic.resolveDocumentTypeShortcut("i", "imaging_report"),
    "intervention_report",
  );
  assert.equal(
    logic.resolveDocumentTypeShortcut("i", "intervention_report"),
    "incident_report",
  );
  assert.equal(
    logic.resolveDocumentTypeShortcut("i", "incident_report"),
    "imaging_report",
  );
  assert.equal(logic.resolveDocumentTypeShortcut("z", ""), null);
});

test("buildAutoRecordName and buildSliceFileName produce space-free names from metadata", () => {
  const providers = [
    {
      id: "prov-1",
      name: "Dr. Joe Smith, MD",
      kind: "individual",
      discipline: "orthopedics",
    },
  ];

  const encounterName = logic.buildAutoRecordName({
    documentType: "encounter",
    eventDate: "2024-04-02",
    fields: {
      providerId: "prov-1",
      modality: "",
      region: "",
      author: "",
      lawFirm: "",
    },
    providers,
    pages: [8, 9, 10],
  });
  assert.equal(encounterName, "2024-04-02_encounter_dr-joe-smith-md");
  assert.ok(!encounterName.includes(" "));

  const encounterFile = logic.buildSliceFileName({
    documentType: "encounter",
    eventDate: "2024-04-02",
    fields: {
      providerId: "prov-1",
      modality: "",
      region: "",
      author: "",
      lawFirm: "",
    },
    providers,
    pages: [8, 9, 10],
  });
  assert.equal(encounterFile, "2024-04-02_encounter_dr-joe-smith-md_p8-10.pdf");

  const imagingName = logic.buildAutoRecordName({
    documentType: "imaging_report",
    eventDate: "2024-03-22",
    fields: {
      providerId: "",
      modality: "MRI",
      region: "Lumbar spine",
      author: "",
      lawFirm: "",
    },
    providers,
    pages: [5, 6],
  });
  assert.equal(imagingName, "2024-03-22_imaging-report_mri-lumbar-spine");
  assert.ok(!imagingName.includes(" "));

  const fallbackName = logic.buildAutoRecordName({
    documentType: "",
    eventDate: "",
    fields: { providerId: "", modality: "", region: "", author: "", lawFirm: "" },
    providers,
    pages: [8, 9, 10],
  });
  assert.equal(fallbackName, "packet_p8-10");
});

test("pdf-lib slicing extracts selected pages and preserves per-page rotations", async () => {
  const source = await PDFDocument.create();
  for (let i = 0; i < 6; i += 1) {
    source.addPage([612, 792]);
  }
  const sourceBytes = await source.save();

  const reloaded = await PDFDocument.load(sourceBytes);
  const out = await PDFDocument.create();
  const pageNumbers = [2, 4, 5];
  const rotations = { 4: 90 };
  const copied = await out.copyPages(
    reloaded,
    pageNumbers.map((p) => p - 1),
  );
  copied.forEach((page, idx) => {
    const extra = rotations[pageNumbers[idx]] ?? 0;
    if (extra !== 0) {
      page.setRotation(degrees((page.getRotation().angle + extra) % 360));
    }
    out.addPage(page);
  });

  const sliced = await PDFDocument.load(await out.save());
  assert.equal(sliced.getPageCount(), 3);
  assert.equal(sliced.getPage(0).getRotation().angle, 0);
  assert.equal(sliced.getPage(1).getRotation().angle, 90);
  assert.equal(sliced.getPage(2).getRotation().angle, 0);
});
