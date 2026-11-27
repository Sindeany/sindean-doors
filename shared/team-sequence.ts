/**
 * Team sequence rules for the five factory teams. Pure; shared by the server (authoritative,
 * evaluated under row locks) and the shop-floor desk (display only).
 *
 * Door path: التلبيس ← القص ← الخط الآلي. الحلق والبرواز is an independent path.
 * التغليف joins both paths.
 *
 *  - strict:   a team neither starts nor completes before the previous team has COMPLETED.
 *  - flexible: a team starts after the previous team has STARTED, and completes only after
 *              the previous team has COMPLETED.
 *  - free:     no start condition at all.
 * In every mode, packing completes only after auto_line and frame_architrave are complete.
 * A predecessor that is absent from the work order (legacy four-stage orders) never blocks.
 */
import type { TeamSequence } from "./factory-settings.js";

export type SequenceAction = "start" | "complete";
export type SequenceDecision = { ok: true } | { ok: false; reason: string };

export const TEAM_NAMES_AR: Readonly<Record<string, string>> = {
  laminating: "التلبيس",
  cutting: "القص",
  auto_line: "الخط الآلي",
  frame_architrave: "الحلق والبرواز",
  packing: "التغليف",
};

/** Legacy department ids map onto the five teams. Mirrors mapDeptToTeam on the server. */
export function sequenceTeamOf(deptId: string): string {
  switch (deptId) {
    case "frame_line":
      return "frame_architrave";
    case "qc":
      return "packing";
    case "door_line":
      return "laminating";
    case "accessories":
      return "auto_line";
    default:
      return deptId;
  }
}

const DOOR_PATH_PREVIOUS: Readonly<Record<string, string>> = {
  cutting: "laminating",
  auto_line: "cutting",
};

const PACKING_INPUTS = ["auto_line", "frame_architrave"] as const;

function started(status: string | undefined): boolean {
  return status === "in_progress" || status === "completed";
}

function completed(status: string | undefined): boolean {
  return status === "completed";
}

function joinNames(teams: readonly string[]): string {
  const names = teams.map((team) => TEAM_NAMES_AR[team] ?? team);
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join("، ")} و${names[names.length - 1]}`;
}

export function evaluateTeamSequence(
  targetDeptId: string,
  tasks: ReadonlyArray<{ deptId: string; status: string }>,
  action: SequenceAction,
  mode: TeamSequence
): SequenceDecision {
  const team = sequenceTeamOf(targetDeptId);
  const statusOf = (teamId: string): string | undefined =>
    tasks.find((task) => task.deptId === teamId || sequenceTeamOf(task.deptId) === teamId)?.status;
  const present = (teamId: string) => statusOf(teamId) !== undefined;
  const actionAr = action === "start" ? "بدء" : "إتمام";
  const targetAr = TEAM_NAMES_AR[team] ?? targetDeptId;

  if (team === "packing") {
    const inputs = PACKING_INPUTS.filter(present);
    if (action === "complete" || mode === "strict") {
      const notDone = inputs.filter((input) => !completed(statusOf(input)));
      if (notDone.length > 0) {
        return {
          ok: false,
          reason: `لا يمكن ${actionAr} ${targetAr}: لم يُتم ${joinNames(notDone)} بعد`,
        };
      }
      return { ok: true };
    }
    if (mode === "flexible") {
      const notStarted = inputs.filter((input) => !started(statusOf(input)));
      if (notStarted.length > 0) {
        return {
          ok: false,
          reason: `لا يمكن بدء ${targetAr}: لم يبدأ ${joinNames(notStarted)} بعد`,
        };
      }
    }
    return { ok: true };
  }

  const previous = DOOR_PATH_PREVIOUS[team];
  if (!previous || !present(previous)) return { ok: true };
  const previousStatus = statusOf(previous);
  const previousAr = TEAM_NAMES_AR[previous];

  if (mode === "strict" || (mode === "flexible" && action === "complete")) {
    if (!completed(previousStatus)) {
      return { ok: false, reason: `لا يمكن ${actionAr} ${targetAr}: لم يُتم فريق ${previousAr} عمله بعد` };
    }
    return { ok: true };
  }
  if (mode === "flexible" && action === "start" && !started(previousStatus)) {
    return { ok: false, reason: `لا يمكن بدء ${targetAr}: لم يبدأ فريق ${previousAr} بعد` };
  }
  return { ok: true };
}
