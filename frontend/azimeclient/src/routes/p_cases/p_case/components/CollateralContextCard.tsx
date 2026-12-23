import { useState } from "react";
import type { CaseOpinionsResponse } from "@azime/contracts";
import { useCollateralContext } from "../opinions";
import { Btn } from "./shared";

// Case-wide deposition testimony or other non-medical collateral context for record reviews.
// Stays out of medical extraction/summary/treatment analysis and fans into every region's
// record-review analysis and the Pass 4 report draft.
export function CollateralContextCard({
  caseId,
  saved,
  onDirtyChange,
}: {
  caseId: string;
  saved: CaseOpinionsResponse | null;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { collateralContext, save, saving, savedOk, failed, reset } =
    useCollateralContext(caseId, saved);
  const savedText = collateralContext ?? "";
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? savedText;
  const dirty = value.trim() !== savedText.trim();

  const updateDraft = (next: string | null) => {
    reset();
    setDraft(next);
    const nextValue = next ?? savedText;
    onDirtyChange?.(nextValue.trim() !== savedText.trim());
  };

  const handleSave = () => {
    const normalized = value.trim() || null;
    save(normalized, {
      onSuccess: () => {
        setDraft(null);
        onDirtyChange?.(false);
      },
    });
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-200 px-4 py-3">
        <h2 className="text-[13.5px] font-semibold">
          Deposition &amp; collateral context
        </h2>
        <span className="text-[11px] text-slate-500">
          Case-wide · feeds into all regional analyses and the report
        </span>
        <span className="flex-1" />
        {dirty ? (
          <span className="text-[11.5px] font-semibold text-amber-700">
            Unsaved changes
          </span>
        ) : savedText ? (
          <span className="text-[11px] text-slate-500">
            {savedText.length.toLocaleString()} chars saved
          </span>
        ) : (
          <span className="text-[11px] text-slate-400">Optional</span>
        )}
      </div>

      <div className="grid gap-2 p-4">
        <label className="grid gap-1">
          <span className="text-[11px] font-semibold text-slate-500">
            Deposition excerpts, testimony summary, or other non-medical collateral
            material to weigh against the medical records
          </span>
          <textarea
            value={value}
            onChange={(e) => updateDraft(e.target.value)}
            rows={4}
            placeholder="Optional: paste deposition testimony summaries or excerpts (include deponent and date when available). Treated as testimony/collateral statements rather than objective clinical findings."
            className="min-h-[88px] resize-y rounded-md border border-slate-300 px-2.5 py-1.5 text-[12.5px] focus:border-blue-500 focus:outline-none"
          />
        </label>
        <div className="flex items-center gap-3">
          {failed ? (
            <span className="text-[12px] font-semibold text-red-700">
              Couldn't save. Please try again.
            </span>
          ) : savedOk && !dirty ? (
            <span className="text-[12px] font-medium text-green-700">Saved</span>
          ) : null}
          <span className="flex-1" />
          {dirty ? (
            <Btn
              disabled={saving}
              onClick={() => updateDraft(null)}
            >
              Discard
            </Btn>
          ) : null}
          <Btn
            variant="primary"
            disabled={!dirty || saving}
            onClick={handleSave}
          >
            {saving ? "Saving…" : "Save context"}
          </Btn>
        </div>
      </div>
    </section>
  );
}
