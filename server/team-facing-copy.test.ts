/**
 * Small desk cleanup: inventory does not show the customer phone,
 * the work-order department filter is the five teams, and internal
 * rule marks such as (R23) are not shown on team task text.
 */
import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { FACTORY_TEAMS } from "../client/src/lib/shopFloor.ts";
import { stripInternalRuleMarks } from "../shared/task-text.ts";

const releaseDesk = readFileSync(
  new URL("../client/src/pages/admin/StaffMaterialReleaseDesk.tsx", import.meta.url),
  "utf8"
);
const workOrders = readFileSync(
  new URL("../client/src/pages/admin/AdminWorkOrders.tsx", import.meta.url),
  "utf8"
);
const floor = readFileSync(
  new URL("../client/src/pages/admin/StaffShopFloorDesk.tsx", import.meta.url),
  "utf8"
);
const spec = readFileSync(new URL("./work-order-spec.ts", import.meta.url), "utf8");

const LEGACY_DEPTS = ["door_line", "frame_line", "accessories", "qc"];

describe("team-facing copy cleanup", () => {
  it("strips parenthesized R-codes and leaves the instruction", () => {
    expect(stripInternalRuleMarks("طباعة ملصق القص المؤقت (R23)")).toBe("طباعة ملصق القص المؤقت");
    expect(stripInternalRuleMarks("قبل (R7) وبعد (R108)")).toBe("قبل وبعد");
    expect(stripInternalRuleMarks("تركيب أشرطة الحواف ABS (فيلم)")).toBe("تركيب أشرطة الحواف ABS (فيلم)");
    expect(stripInternalRuleMarks("")).toBe("");
  });

  it("hides the customer phone on the material release desk", () => {
    expect(releaseDesk).not.toContain("customerPhone");
    expect(releaseDesk).not.toContain("هاتف");
    expect(releaseDesk).not.toContain("أو الجوال");
    expect(releaseDesk).toContain("بحث برقم الطلب الموحد أو العميل...");
  });

  it("offers only the five factory teams in the work-order department filter", () => {
    expect(FACTORY_TEAMS.map((team) => team.id)).toEqual([
      "laminating",
      "cutting",
      "auto_line",
      "frame_architrave",
      "packing",
    ]);
    const filterStart = workOrders.indexOf("{/* Dept Filter */}");
    const filterEnd = workOrders.indexOf("{/* Priority Filter */}", filterStart);
    const filter = workOrders.slice(filterStart, filterEnd);
    expect(filter).toContain("FACTORY_TEAMS.map");
    for (const legacy of LEGACY_DEPTS) {
      expect(filter).not.toContain(legacy);
    }
  });

  it("does not put an internal rule mark on new cutting instructions or the floor", () => {
    expect(spec).not.toMatch(/\(R\d+\)/);
    expect(floor).toContain("stripInternalRuleMarks(task.specs");
    expect(floor).toContain("stripInternalRuleMarks(task.notes)");
  });
});
