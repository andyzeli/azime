import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Cake, CalendarDays, Hash, Mail, MapPin, Pencil, Plus, X } from "lucide-react";
import {
  supportedRegions,
  type CaseInjury,
  type CaseTrack,
  type UpdateCaseDetails,
} from "@azime/contracts";
import { cn } from "@/lib/utils";
import { caseQueryOptions, updateCaseDetails } from "../../../queries";
import { caseTracks, caseTypes } from "../NewCaseForm";
import { PatientAvatar } from "../PatientAvatar";

const injuryTypes: { value: CaseInjury["type"]; label: string }[] = [
  { value: "specific", label: "Specific incident" },
  { value: "cumulative", label: "Cumulative trauma" },
  { value: "undetermined", label: "Undetermined" },
];

const regionLabel = (region: string) =>
  supportedRegions.find(({ value }) => value === region)?.label ?? region;

const formatDate = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

export default function CaseHeader({ caseId }: { caseId: string }) {
  const caseQuery = useQuery(caseQueryOptions(caseId));
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<UpdateCaseDetails | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const mutation = useMutation({
    mutationFn: (input: UpdateCaseDetails) =>
      updateCaseDetails(caseId, input),
    mutationKey: ["cases", caseId, "update"],
    onSuccess: async (updatedCase) => {
      queryClient.setQueryData(caseQueryOptions(caseId).queryKey, (current) =>
        current ? { ...current, ...updatedCase } : current
      );
      await queryClient.invalidateQueries({ queryKey: ["cases"] });
      setDraft(null);
      setShowErrors(false);
    },
  });

  if (caseQuery.isPending) {
    return (
      <header className="rounded-lg bg-white p-6 text-sm text-slate-500 shadow-md">
        Loading case…
      </header>
    );
  }

  if (caseQuery.isError || !caseQuery.data) {
    return (
      <header className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-700 shadow-md">
        Failed to load case details.
      </header>
    );
  }

  const caseData = caseQuery.data;
  const name = [caseData.patientName, caseData.patientLastName].filter(Boolean).join(" ");
  const caseType = caseTypes.find(({ value }) => value === caseData.caseType)?.label ?? caseData.caseType;
  const contact = caseData.caseContact;
  const firstNameError = draft && !draft.patientName.trim() ? "First name is required" : null;
  const lastNameError = draft && !draft.patientLastName.trim() ? "Last name is required" : null;

  return (
    <header className="overflow-hidden rounded-lg bg-white shadow-md">
      <div className="flex flex-col gap-5 p-6 md:flex-row md:items-start md:justify-between">
        <div className="flex items-center gap-4">
          <PatientAvatar
            firstName={caseData.patientName}
            lastName={caseData.patientLastName}
            className="size-14 text-lg"
          />
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{name || "Unnamed patient"}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
              {caseType ? (
                <span className="rounded-full bg-blue-50 px-2.5 py-0.5 font-medium text-blue-700 ring-1 ring-inset ring-blue-200">
                  {caseType}
                </span>
              ) : null}
              {caseData.track === "record_review" ? (
                <span className="rounded-full bg-amber-50 px-2.5 py-0.5 font-medium text-amber-800 ring-1 ring-inset ring-amber-200">
                  Record review
                </span>
              ) : null}
              <span className="text-slate-400">Case #{caseData.id}</span>
            </div>
          </div>
        </div>

        {contact?.name ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 md:w-72">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              {contact.type ? `Contact · ${contact.type}` : "Contact"}
            </div>
            <div className="mt-1 font-medium text-slate-900">{contact.name}</div>
            {contact.email ? (
              <a
                href={`mailto:${contact.email}`}
                className="mt-0.5 flex items-center gap-1.5 break-all text-sm text-blue-700 hover:underline"
              >
                <Mail className="size-3.5 shrink-0" />
                {contact.email}
              </a>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="border-t border-slate-200 bg-slate-50/60 px-6 py-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Patient & injury details
          </h2>
          {!draft ? (
            <button
              type="button"
              className="flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-blue-700 hover:bg-blue-50"
              onClick={() => {
                mutation.reset();
                setShowErrors(false);
                setDraft({
                  patientName: caseData.patientName ?? "",
                  patientLastName: caseData.patientLastName ?? "",
                  track: caseData.track,
                  injuries: caseData.injuries.map((injury) => ({ ...injury })),
                  dateOfBirth: caseData.dateOfBirth,
                  claimNumber: caseData.claimNumber,
                  employer: caseData.employer,
                  regions: [...caseData.regions],
                });
              }}
            >
              <Pencil className="size-3.5" /> Edit
            </button>
          ) : null}
        </div>

        {!draft ? (
          <dl className="grid gap-5 sm:grid-cols-3">
            <Detail
              icon={<CalendarDays className="size-4" />}
              label={caseData.injuries.length > 1 ? "Injuries" : "Injury"}
            >
              {caseData.injuries.length ? (
                <ul className="space-y-0.5">
                  {caseData.injuries.map((injury) => (
                    <li key={injury.id}>
                      {injury.date ? formatDate(injury.date) : "Date unknown"}
                      <span className="font-normal text-slate-500">
                        {" · "}
                        {[
                          injuryTypes.find(({ value }) => value === injury.type)?.label,
                          injury.description,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-slate-400">Not specified</span>
              )}
            </Detail>
            <Detail icon={<Cake className="size-4" />} label="Date of birth">
              {caseData.dateOfBirth ? (
                formatDate(caseData.dateOfBirth)
              ) : (
                <span className="text-slate-400">Not specified</span>
              )}
            </Detail>
            <Detail icon={<Hash className="size-4" />} label="Claim number">
              {caseData.claimNumber || <span className="text-slate-400">Not specified</span>}
            </Detail>
            <Detail icon={<Building2 className="size-4" />} label="Employer">
              {caseData.employer || <span className="text-slate-400">Not specified</span>}
            </Detail>
            <Detail icon={<MapPin className="size-4" />} label="Body regions">
              {caseData.regions.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {caseData.regions.map((region) => (
                    <span
                      key={region}
                      className="rounded-md bg-white px-2 py-0.5 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-200"
                    >
                      {regionLabel(region)}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="text-slate-400">Not specified</span>
              )}
            </Detail>
          </dl>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setShowErrors(true);
              if (firstNameError || lastNameError) return;
              mutation.mutate({
                ...draft,
                patientName: draft.patientName.trim(),
                patientLastName: draft.patientLastName.trim(),
              });
            }}
          >
            <fieldset disabled={mutation.isPending} className="grid gap-5 sm:grid-cols-3">
              <label className="block">
                <span className="text-sm font-medium text-slate-600">First name</span>
                <input
                  type="text"
                  maxLength={255}
                  className="mt-1 block h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
                  value={draft.patientName}
                  onChange={(event) =>
                    setDraft({ ...draft, patientName: event.target.value })
                  }
                />
                {showErrors && firstNameError ? (
                  <span className="mt-1 block text-xs text-red-600">{firstNameError}</span>
                ) : null}
              </label>
              <label className="block">
                <span className="text-sm font-medium text-slate-600">Last name</span>
                <input
                  type="text"
                  maxLength={255}
                  className="mt-1 block h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
                  value={draft.patientLastName}
                  onChange={(event) =>
                    setDraft({ ...draft, patientLastName: event.target.value })
                  }
                />
                {showErrors && lastNameError ? (
                  <span className="mt-1 block text-xs text-red-600">{lastNameError}</span>
                ) : null}
              </label>
              <label className="block">
                <span className="text-sm font-medium text-slate-600">Date of birth</span>
                <input
                  type="date"
                  className="mt-1 block h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
                  value={draft.dateOfBirth ?? ""}
                  onChange={(event) =>
                    setDraft({ ...draft, dateOfBirth: event.target.value || null })
                  }
                />
              </label>
              <label className="block">
                <span className="text-sm font-medium text-slate-600">Service</span>
                <select
                  className="mt-1 block h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
                  value={draft.track}
                  onChange={(event) =>
                    setDraft({ ...draft, track: event.target.value as CaseTrack })
                  }
                >
                  {caseTracks.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-sm font-medium text-slate-600">Claim number</span>
                <input
                  className="mt-1 block h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
                  value={draft.claimNumber ?? ""}
                  onChange={(event) =>
                    setDraft({ ...draft, claimNumber: event.target.value || null })
                  }
                />
              </label>
              <label className="block">
                <span className="text-sm font-medium text-slate-600">Employer</span>
                <input
                  className="mt-1 block h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
                  value={draft.employer ?? ""}
                  onChange={(event) =>
                    setDraft({ ...draft, employer: event.target.value || null })
                  }
                />
              </label>
              <InjuriesEditor
                injuries={draft.injuries}
                onChange={(injuries) => setDraft({ ...draft, injuries })}
              />
              <div className="sm:col-span-3">
                <span className="text-sm font-medium text-slate-600">Body regions</span>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {supportedRegions.map(({ value, label }) => {
                    const selected = draft.regions.includes(value);
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            regions: selected
                              ? draft.regions.filter((region) => region !== value)
                              : [...draft.regions, value],
                          })
                        }
                        className={cn(
                          "rounded-md px-2 py-1 text-sm font-medium ring-1 ring-inset transition-colors",
                          selected
                            ? "bg-blue-600 text-white ring-blue-600"
                            : "bg-white text-slate-600 ring-slate-300 hover:ring-blue-300"
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </fieldset>
            <div className="mt-5 flex items-center gap-2">
              <button
                type="submit"
                disabled={mutation.isPending}
                className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:bg-blue-300"
              >
                {mutation.isPending ? "Saving…" : "Save"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraft(null);
                  setShowErrors(false);
                }}
                className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              {mutation.isError ? (
                <p role="alert" className="text-sm text-red-700">
                  Failed to save case details. Please try again.
                </p>
              ) : null}
            </div>
          </form>
        )}
      </div>
    </header>
  );
}

const fieldClass =
  "block h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm";

// One row per injury event; most cases have one.
function InjuriesEditor({
  injuries,
  onChange,
}: {
  injuries: CaseInjury[];
  onChange: (injuries: CaseInjury[]) => void;
}) {
  const update = (index: number, change: Partial<CaseInjury>) =>
    onChange(injuries.map((injury, i) => (i === index ? { ...injury, ...change } : injury)));
  return (
    <div className="sm:col-span-3">
      <span className="text-sm font-medium text-slate-600">Injuries</span>
      <div className="mt-1 space-y-2">
        {injuries.map((injury, index) => (
          <div key={injury.id} className="grid grid-cols-[10rem_11rem_1fr_auto] items-center gap-2">
            <input
              type="date"
              aria-label="Date of injury"
              className={fieldClass}
              value={injury.date ?? ""}
              onChange={(event) => update(index, { date: event.target.value || null })}
            />
            <select
              aria-label="Injury type"
              className={fieldClass}
              value={injury.type}
              onChange={(event) =>
                update(index, { type: event.target.value as CaseInjury["type"] })
              }
            >
              {injuryTypes.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <input
              type="text"
              aria-label="What happened"
              placeholder="What happened, e.g. Motor vehicle collision"
              maxLength={255}
              className={fieldClass}
              value={injury.description ?? ""}
              onChange={(event) => update(index, { description: event.target.value || null })}
            />
            <button
              type="button"
              aria-label="Remove injury"
              onClick={() => onChange(injuries.filter((_, i) => i !== index))}
              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="size-4" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            onChange([
              ...injuries,
              { id: crypto.randomUUID(), date: null, type: "specific", description: null },
            ])
          }
          className="flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-blue-700 hover:bg-blue-50"
        >
          <Plus className="size-3.5" /> Add injury
        </button>
      </div>
    </div>
  );
}

function Detail({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-3">
      <div className="grid size-8 shrink-0 place-items-center rounded-md bg-white text-slate-500 ring-1 ring-inset ring-slate-200">
        {icon}
      </div>
      <div className="min-w-0">
        <dt className="text-xs font-medium text-slate-500">{label}</dt>
        <dd className="mt-0.5 font-medium text-slate-900">{children}</dd>
      </div>
    </div>
  );
}
