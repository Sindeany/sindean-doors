import { describe, expect, it } from "vitest";
import { evaluateTeamSequence } from "../shared/team-sequence.js";
import { evaluatePredecessors, evaluateSequenceForAction } from "./workOrders.router.js";
import { taskSequenceReadiness } from "../client/src/lib/shopFloor.js";

type Status = "issued" | "in_progress" | "completed";

function tasks(statuses: Partial<Record<string, Status>>) {
  return ["laminating", "cutting", "auto_line", "frame_architrave", "packing"].map((deptId) => ({
    deptId,
    status: statuses[deptId] ?? "issued",
  }));
}

describe("strict sequence keeps the pre-phase-2 rule and messages", () => {
  it("delegates to evaluatePredecessors for start and complete", () => {
    const list = tasks({ laminating: "in_progress" });
    for (const action of ["start", "complete"] as const) {
      expect(evaluateSequenceForAction("cutting", list, action, "strict")).toEqual(evaluatePredecessors("cutting", list));
    }
    expect(evaluateSequenceForAction("cutting", list, "start", "strict").reason).toBe(
      "لا يمكن بدء أو إتمام مرحلة القص قبل اكتمال مرحلة التلبيس"
    );
  });
});

describe("flexible sequence", () => {
  it("starts a door-path team after the previous one started", () => {
    expect(evaluateTeamSequence("cutting", tasks({}), "start", "flexible")).toEqual({
      ok: false,
      reason: "لا يمكن بدء القص: لم يبدأ فريق التلبيس بعد",
    });
    expect(evaluateTeamSequence("cutting", tasks({ laminating: "in_progress" }), "start", "flexible").ok).toBe(true);
    expect(evaluateTeamSequence("auto_line", tasks({ cutting: "in_progress" }), "start", "flexible").ok).toBe(true);
  });

  it("completes a door-path team only after the previous one completed", () => {
    expect(evaluateTeamSequence("auto_line", tasks({ cutting: "in_progress" }), "complete", "flexible")).toEqual({
      ok: false,
      reason: "لا يمكن إتمام الخط الآلي: لم يُتم فريق القص عمله بعد",
    });
    expect(evaluateTeamSequence("auto_line", tasks({ cutting: "completed" }), "complete", "flexible").ok).toBe(true);
  });

  it("keeps frame and architrave independent", () => {
    expect(evaluateTeamSequence("frame_architrave", tasks({}), "start", "flexible").ok).toBe(true);
    expect(evaluateTeamSequence("frame_architrave", tasks({}), "complete", "flexible").ok).toBe(true);
  });

  it("starts packing after both inputs started and names each missing team", () => {
    expect(evaluateTeamSequence("packing", tasks({}), "start", "flexible")).toEqual({
      ok: false,
      reason: "لا يمكن بدء التغليف: لم يبدأ الخط الآلي والحلق والبرواز بعد",
    });
    expect(evaluateTeamSequence("packing", tasks({ auto_line: "in_progress" }), "start", "flexible")).toEqual({
      ok: false,
      reason: "لا يمكن بدء التغليف: لم يبدأ الحلق والبرواز بعد",
    });
    expect(
      evaluateTeamSequence("packing", tasks({ auto_line: "in_progress", frame_architrave: "completed" }), "start", "flexible").ok
    ).toBe(true);
  });

  it("completes packing only after both inputs completed", () => {
    expect(
      evaluateTeamSequence("packing", tasks({ auto_line: "completed", frame_architrave: "in_progress" }), "complete", "flexible")
    ).toEqual({ ok: false, reason: "لا يمكن إتمام التغليف: لم يُتم الحلق والبرواز بعد" });
  });

  it("maps legacy department ids onto the five teams", () => {
    const legacy = [
      { deptId: "door_line", status: "issued" },
      { deptId: "accessories", status: "issued" },
      { deptId: "frame_line", status: "completed" },
      { deptId: "qc", status: "issued" },
    ];
    expect(evaluateTeamSequence("qc", legacy, "complete", "flexible")).toEqual({
      ok: false,
      reason: "لا يمكن إتمام التغليف: لم يُتم الخط الآلي بعد",
    });
  });
});

describe("free sequence", () => {
  it("has no start condition for any team", () => {
    for (const team of ["laminating", "cutting", "auto_line", "frame_architrave", "packing"]) {
      expect(evaluateTeamSequence(team, tasks({}), "start", "free").ok).toBe(true);
    }
  });

  it("keeps the packing completion condition", () => {
    expect(evaluateTeamSequence("packing", tasks({ auto_line: "completed" }), "complete", "free")).toEqual({
      ok: false,
      reason: "لا يمكن إتمام التغليف: لم يُتم الحلق والبرواز بعد",
    });
    expect(
      evaluateTeamSequence("packing", tasks({ auto_line: "completed", frame_architrave: "completed" }), "complete", "free").ok
    ).toBe(true);
  });
});

describe("shop-floor readiness follows the server reasons", () => {
  it("blocks the start button with the server's start reason", () => {
    const readiness = taskSequenceReadiness(
      { teamId: "cutting", status: "issued", startBlockedReason: "لا يمكن بدء القص: لم يبدأ فريق التلبيس بعد" },
      tasks({})
    );
    expect(readiness).toEqual({ ready: false, reasonAr: "لا يمكن بدء القص: لم يبدأ فريق التلبيس بعد", variant: "waiting" });
  });

  it("blocks the complete button of a started task with the server's complete reason", () => {
    const readiness = taskSequenceReadiness(
      { teamId: "cutting", status: "in_progress", completeBlockedReason: "لا يمكن إتمام القص: لم يُتم فريق التلبيس عمله بعد" },
      tasks({ laminating: "in_progress", cutting: "in_progress" })
    );
    expect(readiness.ready).toBe(false);
  });

  it("lets a task start when the server reports no reason even if the strict hint would wait", () => {
    const readiness = taskSequenceReadiness(
      { teamId: "cutting", status: "issued", startBlockedReason: null },
      tasks({ laminating: "in_progress" })
    );
    expect(readiness.ready).toBe(true);
  });
});

describe("production gate material modes (pure)", () => {
  it("block refuses, warn and off allow with materialsPending, approval still required", async () => {
    const { evaluateProductionExecution, finalInspectionBlockers } = await import("./production-gate.js");
    const wo = { status: "issued" };
    const order = { status: "confirmed", commercialStatus: "approved", materialState: "partially_reserved" };
    expect(evaluateProductionExecution(wo, order)).toMatchObject({ ok: false, code: "PRECONDITION_FAILED" });
    expect(evaluateProductionExecution(wo, order, "block")).toMatchObject({ ok: false });
    expect(evaluateProductionExecution(wo, order, "warn")).toEqual({ ok: true, mode: "commercial", materialsPending: true });
    expect(evaluateProductionExecution(wo, order, "off")).toEqual({ ok: true, mode: "commercial", materialsPending: true });
    expect(
      evaluateProductionExecution(wo, { ...order, commercialStatus: "admin_review" }, "off")
    ).toMatchObject({ ok: false, message: "الطلب التجاري المرتبط لم يُعتمد بعد" });
    const notCompleted = { status: "in_progress", totalDoors: 1, deptTasks: [] };
    expect(finalInspectionBlockers(notCompleted, order, "warn").join(" ")).not.toContain("صرف المواد");
    expect(finalInspectionBlockers(notCompleted, order, "block").join(" ")).toContain("صرف المواد");
  });
});
