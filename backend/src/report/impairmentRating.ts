import {
  amaAtrophyAnswers,
  amaMotorAnswers,
  isAmaCircumferenceTask,
  isAmaMuscleStrengthTask,
  supportedRegions,
  type AmaAssessment,
  type AmaDiagnosticRow,
  type AmaRatingTable,
  type AmaRowComponent,
  type AmaTableComponent,
  type Region,
  type ReportInput,
} from "@azime/contracts";
import { freezeAmaFindings } from "../ama/findings.js";
import { rateAmaRegion } from "../queries/amaRatingQueries.js";
import { answerResult, criterionLabel, isDerived, testName } from "./history.js";

// The Impairment Rating section, printed from the rating itself rather than written by
// the drafter: per region, each rated component with its AMA row or table, the class
// reached and every criterion it met, then the regional and whole person values.
export async function impairmentRatingMarkdown(
  caseId: number,
  input: ReportInput,
): Promise<string | null> {
  const whole =
    "whole_person_impairment" in input.discussion
      ? input.discussion.whole_person_impairment
      : undefined;
  if (!whole?.included_regions.length) return null;

  const sections: string[] = [];
  for (const region of whole.included_regions) {
    const { rating, assessments, rows, tables } = await rateAmaRegion(caseId, region);
    const components = rating.components.flatMap((c) => {
      if (c.status !== "rated" || c.wpi === null) return [];
      if (c.method === "class_modifier_table") {
        const table = tables.find((t) => t.table_id === c.tableId);
        return table ? [tableComponent(c, table)] : [];
      }
      const assessment = assessments.find((a) => a.id === c.assessmentId);
      const row = rows.find((r) => r.row_id === c.rowId);
      return assessment && row ? [rowComponent(c, assessment, row)] : [];
    });
    sections.push(
      [
        `### ${regionLabel(region)}`,
        ...components,
        `${regionLabel(region)} regional impairment: **${pct(rating.combined?.wpi ?? 0)} WPI**.`,
      ].join("\n\n"),
    );
  }

  const excluded = whole.excluded_regions.map(regionLabel);
  return [
    "## Impairment Rating",
    "Rated according to the AMA Guides to the Evaluation of Permanent Impairment, Sixth Edition, 2025.",
    ...sections,
    `Whole person impairment: **${pct(whole.percentage ?? 0)} WPI**.` +
      (excluded.length
        ? ` ${excluded.join(" and ")} ${excluded.length > 1 ? "are" : "is"} not at maximum medical improvement and ${excluded.length > 1 ? "are" : "is"} not rated.`
        : ""),
  ].join("\n\n");
}

export function rowComponent(c: AmaRowComponent, a: AmaAssessment, row: AmaDiagnosticRow): string {
  const root = c.nerveRoot && row.nerve_roots.length > 1 ? `, ${c.nerveRoot}` : "";
  const side = c.side ? `, ${c.side}` : "";
  const heading = `**${c.description}${root}${side}** (row ${c.rowId}${c.entryId ? `, class ${c.entryId}` : ""}): ${pct(c.wpi!)} WPI.`;
  if (c.zeroReason === "history_not_confirmed")
    return `${heading} The history this diagnosis requires was not confirmed at the examination.`;
  if (c.zeroReason === "no_criteria_met")
    return `${heading} The examination met none of the class criteria.`;
  return `${heading} Criteria met:\n\n${bullets(rowBasis(c, a, row))}`;
}

// Each met criterion as the finding behind it. Motor and atrophy criteria are shown as
// the grades and measurements that meet them, so a muscle or site outside the band is
// not listed.
function rowBasis(c: AmaRowComponent, a: AmaAssessment, row: AmaDiagnosticRow): string[] {
  const answers = freezeAmaFindings(a, row).answers;
  const lines = c.criteriaMet.flatMap((id): string[] => {
    if (id.startsWith("motor_"))
      return row.examination_tasks.filter(isAmaMuscleStrengthTask).flatMap((t) => {
        const grade = a.motorGrades[t.id];
        return grade && amaMotorAnswers(row, { [t.id]: grade })[id]
          ? [`${findingName(t.prompt)}: ${grade.replace("_to_", " to ")}/5`]
          : [];
      });
    if (isDerived(id))
      return row.examination_tasks.filter(isAmaCircumferenceTask).flatMap((t) => {
        const cm = a.atrophyCm[t.id];
        return cm !== undefined && amaAtrophyAnswers(row, { [t.id]: cm })[id]
          ? [`${findingName(t.prompt)}: ${cm} cm`]
          : [];
      });
    const answer = answers.find((x) => x.questionId === id);
    if (!answer) return [];
    // A choice names the finding itself.
    if (typeof answer.answer === "string") return [answerResult(answer)];
    const task = row.examination_tasks.find((t) => t.question_ids.includes(id));
    if (!task)
      return [
        id === "cs_confirmed" && c.nerveRoot !== null
          ? "Nerve root involvement confirmed by imaging, electrodiagnostic testing or surgery"
          : criterionLabel(answer),
      ];
    // "Review whether the examination is consistent with …" is met, so it is the finding.
    const whether = testName(task.prompt).match(/^review whether (.+)$/i);
    if (whether) return [whether[1]!];
    // A test with several yes/no findings (reflexes) names the one present.
    const several = task.question_ids.filter((q) => !isDerived(q)).length > 1;
    return [
      `${findingName(task.prompt)}: ${
        several
          ? answer.prompt.replace(/^Is the (?:specified )?/i, "").replace(/ finding present\?$/i, "")
          : answerResult(answer)
      }`,
    ];
  });
  return [...new Set(lines)];
}

function tableComponent(c: AmaTableComponent, table: AmaRatingTable): string {
  const heading = `**${table.description}**: ${pct(c.wpi!)} WPI.`;
  // A saved class and grade are kept when the history is not confirmed; they are not met.
  if (c.zeroReason === "history_not_confirmed")
    return `${heading} The history this diagnosis requires was not confirmed at the examination.`;
  const cls = table.class_options.find((o) => o.value === c.classValue);
  const grade = table.mod_options.options.find((o) => o.id === c.modOptionId);
  const lines = [
    cls && `Class ${cls.value}, ${cls.label}: ${oneLine(cls.instructions)}`,
    grade && `Grade ${grade.id.toUpperCase()}, ${grade.label}`,
  ].filter((l): l is string => !!l);
  return `${heading} Criteria met:\n\n${bullets(lines)}`;
}

// Same display as the Input view; reportFactCheck accepts it.
const pct = (n: number) => `${Number(n.toFixed(2))}%`;

const bullets = (lines: string[]) =>
  lines.map((l) => `- ${l.charAt(0).toUpperCase()}${l.slice(1)}`).join("\n");

const regionLabel = (region: Region) =>
  supportedRegions.find((r) => r.value === region)?.label ?? region;

// "Assess knee extensor strength." → "Knee extensor strength"
const findingName = (prompt: string) => {
  const name = testName(prompt).replace(/^(assess|measure|compare|evaluate|test|check|examine)\s+(the\s+)?/i, "");
  return name.charAt(0).toUpperCase() + name.slice(1);
};

const oneLine = (text: string) => text.replace(/\s+/g, " ").replace(/ And /g, " and ").trim();
