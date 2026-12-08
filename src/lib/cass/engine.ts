export const ASSESSMENT_CATEGORIES = ["Informal Competency Check", "Class Activity", "Homework Assignment", "Topic Test", "End-of-Term Exam"] as const;
export type AssessmentCategory = (typeof ASSESSMENT_CATEGORIES)[number];
export type GradeSymbol = "A" | "B" | "C" | "D" | "E" | "U";
export type PromotionReadiness = "On Track" | "Borderline Review" | "At Risk";

export interface ScoreInput { raw_score: number; max_score: number }
export interface AssessmentMark extends ScoreInput { category: AssessmentCategory; is_competent?: boolean }

export function percentage({ raw_score, max_score }: ScoreInput): number {
  if (!Number.isFinite(raw_score) || !Number.isFinite(max_score) || max_score <= 0 || raw_score < 0 || raw_score > max_score) throw new RangeError("Score must be between zero and the positive maximum score.");
  return raw_score / max_score * 100;
}
export function symbolForPercent(value: number): GradeSymbol {
  if (!Number.isFinite(value) || value < 0 || value > 100) throw new RangeError("Percentage must be between 0 and 100.");
  if (value >= 80) return "A"; if (value >= 70) return "B"; if (value >= 60) return "C"; if (value >= 50) return "D"; if (value >= 40) return "E"; return "U";
}
export function phaseForGrade(grade: number): "junior_primary" | "senior_primary" | "junior_secondary" | "senior_secondary" {
  if (!Number.isInteger(grade) || grade < 1 || grade > 12) throw new RangeError("Grade must be between 1 and 12.");
  return grade <= 3 ? "junior_primary" : grade <= 7 ? "senior_primary" : grade <= 9 ? "junior_secondary" : "senior_secondary";
}
export function subjectCassMean(marks: readonly AssessmentMark[]): number | null {
  const cass = marks.filter((mark) => mark.category !== "End-of-Term Exam");
  if (!cass.length) return null;
  const raw = cass.reduce((sum, mark) => sum + mark.raw_score, 0);
  const maximum = cass.reduce((sum, mark) => sum + mark.max_score, 0);
  return percentage({ raw_score: raw, max_score: maximum });
}
function weightedMean(values: readonly number[]): number | null { return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null; }
export function finalSubjectMark(grade: number, cassMean: number | null, examMean: number | null, cassWeight?: number): number | null {
  const phase = phaseForGrade(grade);
  if (cassMean === null && examMean === null) return null;
  const cw = cassWeight ?? (phase === "junior_secondary" ? 0.5 : phase === "senior_secondary" ? 0.5 : 0.4);
  if (cw < 0 || cw > 1) throw new RangeError("CASS weight must be between zero and one.");
  const ew = 1 - cw;
  if (cassMean === null) return examMean;
  if (examMean === null) return cassMean;
  return cassMean * cw + examMean * ew;
}
export function cumulativeTermAverage(subjectMarks: readonly (number | null)[]): number | null { return weightedMean(subjectMarks.filter((value): value is number => value !== null)); }
export function promotionReadiness(grade: number, average: number | null): PromotionReadiness {
  phaseForGrade(grade);
  if (average === null || average < 40) return "At Risk";
  if (grade === 1 || grade === 4 || grade === 8 || grade === 10) return average >= 50 ? "On Track" : "Borderline Review";
  if (average >= 50) return "On Track";
  return average >= 40 ? "Borderline Review" : "At Risk";
}
