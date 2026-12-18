import { and, asc, eq } from "drizzle-orm";
import {
  isNonPhysicianDiscipline,
  sortProviderDisciplines,
  type CaseSummaryCardResponse,
  type ProviderDiscipline,
} from "@azime/contracts";
import { db } from "../db/index.js";
import {
  CanonicalDiagnoses,
  CaseProviders,
  DiagnosisMentions,
  Records,
} from "../db/schema.js";
import { getWorkStatusHistory, selectLatestWorkStatus } from "./workStatusHistory.js";

type CardRow = {
  canonicalDx: string;
  label?: string | null;
  icdPrefixes: string[] | null;
  discipline?: ProviderDiscipline | null;
};

export function consolidateDiagnosisCard(
  rows: CardRow[]
): CaseSummaryCardResponse["diagnoses"] {
  const diagnoses = new Map<string, Set<string>>();
  const labels = new Map<string, string>();
  const disciplinesByDx = new Map<string, Set<ProviderDiscipline>>();
  const hasUnknownDiscipline = new Set<string>();
  for (const row of rows) {
    const prefixes = diagnoses.get(row.canonicalDx) ?? new Set<string>();
    for (const prefix of row.icdPrefixes ?? []) prefixes.add(prefix);
    diagnoses.set(row.canonicalDx, prefixes);
    if (row.label) labels.set(row.canonicalDx, row.label);
    const disciplines =
      disciplinesByDx.get(row.canonicalDx) ?? new Set<ProviderDiscipline>();
    if (row.discipline) {
      disciplines.add(row.discipline);
    } else {
      hasUnknownDiscipline.add(row.canonicalDx);
    }
    disciplinesByDx.set(row.canonicalDx, disciplines);
  }
  return [...diagnoses]
    .map(([canonicalDx, prefixes]) => {
      const providerDisciplines = sortProviderDisciplines([
        ...(disciplinesByDx.get(canonicalDx) ?? []),
      ]);
      const nonPhysicianOnly =
        !hasUnknownDiscipline.has(canonicalDx) &&
        providerDisciplines.length > 0 &&
        providerDisciplines.every(isNonPhysicianDiscipline);
      return {
        canonicalDx,
        label: labels.get(canonicalDx) ?? canonicalDx,
        icdPrefixes: [...prefixes].sort(),
        providerDisciplines,
        nonPhysicianOnly,
      };
    })
    .sort((a, b) => a.canonicalDx.localeCompare(b.canonicalDx));
}

export async function getCaseSummaryCard(
  caseId: number
): Promise<CaseSummaryCardResponse> {
  const rows = await db
    .selectDistinct({
      canonicalDx: DiagnosisMentions.canonicalDx,
      label: CanonicalDiagnoses.label,
      icdPrefixes: CanonicalDiagnoses.icdPrefixes,
      discipline: CaseProviders.discipline,
    })
    .from(DiagnosisMentions)
    .innerJoin(Records, eq(DiagnosisMentions.recordId, Records.id))
    .leftJoin(CaseProviders, eq(Records.providerId, CaseProviders.id))
    .leftJoin(
      CanonicalDiagnoses,
      and(
        eq(DiagnosisMentions.region, CanonicalDiagnoses.regionId),
        eq(DiagnosisMentions.canonicalDx, CanonicalDiagnoses.id)
      )
    )
    .where(eq(DiagnosisMentions.caseId, caseId))
    .orderBy(asc(DiagnosisMentions.canonicalDx));

  const history = await getWorkStatusHistory(caseId);
  return {
    caseId,
    diagnoses: consolidateDiagnosisCard(rows),
    currentWorkStatus: selectLatestWorkStatus(history),
  };
}
