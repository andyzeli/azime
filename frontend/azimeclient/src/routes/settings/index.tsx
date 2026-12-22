import { useState } from "react";
import { createRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Cpu, Settings2 } from "lucide-react";
import {
  aiDownstreamPassCatalog,
  aiModelPresetOptions,
  emptyAiModelSettings,
  extractionModelOptions,
  getAiModelPresetOption,
  physicianSignatureName,
  type AiDownstreamPassKey,
  type AiModelPreset,
  type AiModelProvider,
  type AiModelSettings,
  type AiModelSettingsResponse,
  type ExtractionModelPreset,
  type PracticeSettings,
} from "@azime/contracts";
import { rootRoute } from "../rootRoutes";
import {
  aiModelSettingsQueryOptions,
  practiceSettingsQueryOptions,
  saveAiModelSettings,
  savePracticeSettings,
} from "../cases/queries";

export const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings",
  component: SettingsPage,
});

function SettingsPage() {
  const practiceQuery = useQuery(practiceSettingsQueryOptions);
  const aiModelsQuery = useQuery(aiModelSettingsQueryOptions);

  return (
    <main className="min-h-[calc(100vh-56px)] bg-slate-50 px-4 py-8 text-slate-900 sm:px-8 sm:py-10">
      <div className="mx-auto max-w-3xl space-y-12">
        <section>
          <header className="mb-6">
            <div className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.12em] text-slate-500">
              <Settings2 aria-hidden="true" className="size-4" />
              Practice
            </div>
            <h1 className="text-3xl font-semibold tracking-tight">
              Report settings
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-600">
              The letterhead and signature on every report PDF. Reports already
              signed keep the details they were signed with.
            </p>
          </header>
          {practiceQuery.isPending ? (
            <p className="text-sm text-slate-500">Loading…</p>
          ) : practiceQuery.isError ? (
            <p className="text-sm text-red-700">
              Could not load the report settings.
            </p>
          ) : (
            <SettingsForm saved={practiceQuery.data} />
          )}
        </section>

        <section>
          <header className="mb-6">
            <div className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.12em] text-slate-500">
              <Cpu aria-hidden="true" className="size-4" />
              AI Pipeline
            </div>
            <h2 className="text-2xl font-semibold tracking-tight">
              AI model selection
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-600">
              Choose which model preset each pass uses. Leave any pass on{" "}
              <span className="font-medium text-slate-800">Server default</span>{" "}
              to follow the server environment configuration.
            </p>
          </header>
          {aiModelsQuery.isPending ? (
            <p className="text-sm text-slate-500">Loading…</p>
          ) : aiModelsQuery.isError ? (
            <p className="text-sm text-red-700">
              Could not load the AI model settings.
            </p>
          ) : (
            <AiModelSettingsForm saved={aiModelsQuery.data} />
          )}
        </section>
      </div>
    </main>
  );
}

const providerGroups: ReadonlyArray<{
  provider: AiModelProvider;
  label: string;
}> = [
  { provider: "claude", label: "Claude" },
  { provider: "openai", label: "OpenAI" },
  { provider: "gemini", label: "Gemini" },
];

const presetsByProvider = new Map(
  providerGroups.map(({ provider }) => [
    provider,
    aiModelPresetOptions.filter((option) => option.provider === provider),
  ]),
);

function AiModelSettingsForm({ saved }: { saved: AiModelSettingsResponse }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<AiModelSettings>(saved.settings);
  const [bulkPreset, setBulkPreset] = useState<AiModelPreset | "">("");

  const save = useMutation({
    mutationFn: saveAiModelSettings,
    onSuccess: (response) => {
      queryClient.setQueryData(aiModelSettingsQueryOptions.queryKey, response);
      setDraft(response.settings);
    },
  });

  const changed = JSON.stringify(draft) !== JSON.stringify(saved.settings);
  const { configuredProviders, envDefaults } = saved;

  const updatePass = (
    key: AiDownstreamPassKey,
    value: AiModelPreset | null,
  ) => {
    save.reset();
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const applyBulkToDownstream = () => {
    save.reset();
    const target = bulkPreset || null;
    setDraft((current) => ({
      ...current,
      providerSummary: target,
      caseSummary: target,
      preExamAnalysis: target,
      refinedAnalysis: target,
      postExamAnalysis: target,
      reportDraft: target,
    }));
  };

  const resetAllToDefault = () => {
    save.reset();
    setBulkPreset("");
    setDraft(emptyAiModelSettings());
  };

  const hasNonDefault = Object.values(draft).some((value) => value !== null);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(draft);
      }}
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
    >
      <fieldset disabled={save.isPending} className="grid gap-8 p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Server credentials
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {providerGroups.map(({ provider, label }) => {
              const configured = configuredProviders[provider];
              return (
                <span
                  key={provider}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    configured
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200"
                      : "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200"
                  }`}
                >
                  <span
                    className={`size-1.5 rounded-full ${
                      configured ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                  />
                  {label}: {configured ? "Ready" : "Not configured"}
                </span>
              );
            })}
          </div>
        </div>

        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Quick switch (all downstream passes)
              </h3>
              <p className="mt-0.5 text-sm text-slate-500">
                Set Passes 2B through 4 at once—for example, if a provider is
                rate-limiting. Save below to apply.
              </p>
            </div>
            {hasNonDefault ? (
              <button
                type="button"
                onClick={resetAllToDefault}
                className="text-xs font-medium text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
              >
                Reset all to server default
              </button>
            ) : null}
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <select
              aria-label="Bulk downstream model preset"
              value={bulkPreset}
              onChange={(e) =>
                setBulkPreset(e.target.value as AiModelPreset | "")
              }
              className="block w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm sm:flex-1"
            >
              <option value="">Server default (env)</option>
              {providerGroups.map(({ provider, label }) => (
                <optgroup key={provider} label={label}>
                  {(presetsByProvider.get(provider) ?? []).map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                      {configuredProviders[provider]
                        ? ""
                        : " (not configured)"}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button
              type="button"
              onClick={applyBulkToDownstream}
              className="shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Apply to all downstream
            </button>
          </div>
        </section>

        <Group
          title="Pass 1 · PDF record extraction"
          hint="Reads uploaded PDFs directly with Gemini. You can still override a single record from the case Records panel."
        >
          <Field label="Standard records" hint="Encounters, imaging, surgery">
            <select
              value={draft.extractionStandard ?? ""}
              onChange={(e) => {
                save.reset();
                setDraft((current) => ({
                  ...current,
                  extractionStandard: (e.target.value ||
                    null) as ExtractionModelPreset | null,
                }));
              }}
              className={inputClass}
            >
              <option value="">
                Server default ({envDefaults.extractionStandard})
              </option>
              {extractionModelOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  Gemini · {option.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Fast records" hint="Chiropractic & therapy notes">
            <select
              value={draft.extractionFast ?? ""}
              onChange={(e) => {
                save.reset();
                setDraft((current) => ({
                  ...current,
                  extractionFast: (e.target.value ||
                    null) as ExtractionModelPreset | null,
                }));
              }}
              className={inputClass}
            >
              <option value="">
                Server default ({envDefaults.extractionFast})
              </option>
              {extractionModelOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  Gemini · {option.label}
                </option>
              ))}
            </select>
          </Field>
          {!configuredProviders.gemini ? (
            <p className="text-xs text-amber-800 sm:col-span-2">
              GCP_PROJECT_ID is not configured on this server; PDF extraction
              requires Gemini.
            </p>
          ) : null}
        </Group>

        <Group
          title="Downstream synthesis, analysis & drafting"
          hint="Each pass can run on Claude, OpenAI, or Gemini independently."
        >
          {aiDownstreamPassCatalog.map((pass) => {
            const selected = draft[pass.key];
            const selectedProvider = selected
              ? getAiModelPresetOption(selected).provider
              : null;
            const unconfiguredSelected =
              selectedProvider !== null &&
              !configuredProviders[selectedProvider];

            return (
              <Field
                key={pass.key}
                label={pass.label}
                className="sm:col-span-2"
              >
                <span className="mt-0.5 block text-xs text-slate-500">
                  {pass.hint}
                </span>
                <select
                  value={selected ?? ""}
                  onChange={(e) =>
                    updatePass(
                      pass.key,
                      (e.target.value || null) as AiModelPreset | null,
                    )
                  }
                  className={inputClass}
                >
                  <option value="">
                    Server default ({envDefaults[pass.key]})
                  </option>
                  {providerGroups.map(({ provider, label }) => (
                    <optgroup key={provider} label={label}>
                      {(presetsByProvider.get(provider) ?? []).map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.label}
                          {configuredProviders[provider]
                            ? ""
                            : " (not configured)"}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                {unconfiguredSelected ? (
                  <span className="mt-1 block text-xs text-amber-800">
                    The {selectedProvider} API credential is not configured on
                    this server—running this pass will fail until it is set.
                  </span>
                ) : null}
              </Field>
            );
          })}
        </Group>
      </fieldset>
      <div className="flex items-center gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3 sm:px-8">
        <button
          type="submit"
          disabled={!changed || save.isPending}
          className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:bg-blue-300"
        >
          {save.isPending ? "Saving…" : "Save"}
        </button>
        {save.isError ? (
          <span role="alert" className="text-sm text-red-700">
            Couldn't save. Please try again.
          </span>
        ) : save.isSuccess && !changed ? (
          <span className="text-sm text-green-700">Saved</span>
        ) : null}
      </div>
    </form>
  );
}

function SettingsForm({ saved }: { saved: PracticeSettings }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(saved);
  const save = useMutation({
    mutationFn: savePracticeSettings,
    onSuccess: (settings) => {
      queryClient.setQueryData(practiceSettingsQueryOptions.queryKey, settings);
      setDraft(settings);
    },
  });
  const field = (key: keyof PracticeSettings) => ({
    value: draft[key],
    onChange: (e: { target: { value: string } }) => {
      save.reset();
      setDraft({ ...draft, [key]: e.target.value });
    },
  });
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(draft);
      }}
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
    >
      <fieldset disabled={save.isPending} className="grid gap-8 p-6 sm:p-8">
        <Group
          title="Letterhead"
          hint="Top right of the first page, beside the logo."
        >
          <Field label="Practice name" className="sm:col-span-2">
            <input {...field("name")} className={inputClass} />
          </Field>
          <Field
            label="Address"
            hint="One line per row"
            className="sm:col-span-2"
          >
            <textarea {...field("address")} rows={3} className={inputClass} />
          </Field>
          <Field label="Phone">
            <input {...field("phone")} className={inputClass} />
          </Field>
          <Field label="Fax">
            <input {...field("fax")} className={inputClass} />
          </Field>
          <Field label="Email" className="sm:col-span-2">
            <input {...field("email")} type="email" className={inputClass} />
          </Field>
        </Group>
        <Group
          title="Signing physician"
          hint="Required before a report can be signed."
        >
          <Field label="Name" hint="e.g. Jane Doe">
            <input {...field("physicianName")} className={inputClass} />
          </Field>
          <Field label="Credentials" hint="e.g. MD">
            <input {...field("physicianCredentials")} className={inputClass} />
          </Field>
          <Field
            label="License"
            hint="Printed under the signature"
            className="sm:col-span-2"
          >
            <input {...field("physicianLicense")} className={inputClass} />
          </Field>
          <p className="text-sm text-slate-500 sm:col-span-2">
            Signature line:{" "}
            <span className="font-medium text-slate-800">
              {draft.physicianName
                ? `Electronically signed by ${physicianSignatureName(draft)}`
                : "add a name"}
            </span>
          </p>
        </Group>
      </fieldset>
      <div className="flex items-center gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3 sm:px-8">
        <button
          type="submit"
          disabled={!changed || save.isPending}
          className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:bg-blue-300"
        >
          {save.isPending ? "Saving…" : "Save"}
        </button>
        {save.isError ? (
          <span role="alert" className="text-sm text-red-700">
            Couldn't save. Please try again.
          </span>
        ) : save.isSuccess && !changed ? (
          <span className="text-sm text-green-700">Saved</span>
        ) : null}
      </div>
    </form>
  );
}

const inputClass =
  "mt-1 block w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm";

function Group({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      <p className="mt-0.5 text-sm text-slate-500">{hint}</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Field({
  label,
  hint,
  className,
  children,
}: {
  label: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={className}>
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {hint ? (
        <span className="ml-2 text-xs text-slate-400">{hint}</span>
      ) : null}
      {children}
    </label>
  );
}
