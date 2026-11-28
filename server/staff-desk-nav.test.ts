import { describe, expect, it } from "vitest";
import { firstStaffDeskPath, safeStaffNextPath, visibleStaffDeskIds } from "@/lib/staffDeskNav";

describe("staff desk navigation by role", () => {
  it("shows the sales desks a sales person can open", () => {
    expect(visibleStaffDeskIds(["sales_person"])).toEqual([
      "factory-order",
      "commercial-approval",
    ]);
  });

  it("shows the sales workflow a coordinator can open", () => {
    expect(visibleStaffDeskIds(["sales_coordinator"])).toEqual([
      "factory-order",
      "commercial-approval",
      "payments",
      "commercial-release",
    ]);
  });

  it("shows material release and the stock pages to the warehouse role", () => {
    expect(visibleStaffDeskIds(["stock_manager"])).toEqual(["material-release", "inventory", "stocktaking"]);
  });

  it("keeps the stock pages away from sales, production and department roles", () => {
    for (const role of ["sales_person", "sales_coordinator", "production_manager", "packing", "cutting"]) {
      expect(visibleStaffDeskIds([role])).not.toContain("inventory");
      expect(visibleStaffDeskIds([role])).not.toContain("stocktaking");
    }
  });

  it("shows production desks and the admin-session work-order link to the production manager", () => {
    expect(visibleStaffDeskIds(["production_manager"])).toEqual([
      "material-release",
      "shop-floor",
      "qc",
      "delivery",
      "work-orders",
    ]);
  });

  it("shows the shop floor to each department role, and quality control to packing as well", () => {
    for (const role of ["laminating", "cutting", "auto_line", "frame_architrave"]) {
      expect(visibleStaffDeskIds([role])).toEqual(["shop-floor"]);
    }
    expect(visibleStaffDeskIds(["packing"])).toEqual(["shop-floor", "qc"]);
  });

  it("shows every desk the system admin can open, and not the two that exclude admin", () => {
    expect(visibleStaffDeskIds(["admin"])).toEqual([
      "commercial-approval",
      "advance-policy",
      "commercial-release",
      "material-release",
      "inventory",
      "stocktaking",
      "shop-floor",
      "qc",
      "delivery",
      "work-orders",
      "payment-confirmations",
      "bom-rules",
      "factory-settings",
    ]);
    expect(visibleStaffDeskIds(["admin"])).not.toContain("factory-order");
    expect(visibleStaffDeskIds(["admin"])).not.toContain("payments");
  });

  it("lands on the first desk in workflow order", () => {
    expect(firstStaffDeskPath(["sales_person"])).toBe("/admin/orders/new");
    expect(firstStaffDeskPath(["stock_manager"])).toBe("/admin/inventory/material-release");
    expect(firstStaffDeskPath(["packing"])).toBe("/admin/production/floor");
    expect(firstStaffDeskPath(["admin"])).toBe("/admin/orders/approval");
  });
});

describe("safe staff next path", () => {
  it("accepts an internal admin desk path", () => {
    expect(safeStaffNextPath("/admin/orders/payments")).toBe("/admin/orders/payments");
  });

  it("rejects external, protocol-relative, and script URLs", () => {
    expect(safeStaffNextPath("https://evil.example")).toBeNull();
    expect(safeStaffNextPath("//evil.example")).toBeNull();
    expect(safeStaffNextPath("javascript:")).toBeNull();
    expect(safeStaffNextPath("javascript:alert(1)")).toBeNull();
  });
});
