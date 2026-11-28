/** Internal rule ids such as (R23) are not part of the instruction a team carries out. */
const INTERNAL_RULE_MARK = /\s*\(R\d+\)/g;

export function stripInternalRuleMarks(text: string): string {
  return text.replace(INTERNAL_RULE_MARK, "").replace(/[ \t]{2,}/g, " ").trim();
}
