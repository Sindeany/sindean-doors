import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { stockDeskShell } from "@/lib/stockDeskShell";

const settled = { staffLoading: false, adminChecking: false };

describe("stock page shell", () => {
  it("waits while either session is still being checked", () => {
    expect(stockDeskShell({ ...settled, staffLoading: true, staffRoles: null, adminLoggedIn: false })).toBe("loading");
    expect(stockDeskShell({ ...settled, adminChecking: true, staffRoles: ["stock_manager"], adminLoggedIn: false })).toBe(
      "loading"
    );
  });

  it("opens the staff shell for stock_manager and admin staff, even with an admin session too", () => {
    expect(stockDeskShell({ ...settled, staffRoles: ["stock_manager"], adminLoggedIn: false })).toBe("staff");
    expect(stockDeskShell({ ...settled, staffRoles: ["admin"], adminLoggedIn: true })).toBe("staff");
  });

  it("keeps AdminLayout for the legacy admin session", () => {
    expect(stockDeskShell({ ...settled, staffRoles: null, adminLoggedIn: true })).toBe("admin");
    expect(stockDeskShell({ ...settled, staffRoles: ["sales_person"], adminLoggedIn: true })).toBe("admin");
  });

  it("shows a forbidden notice to other staff and sends anonymous visitors to staff login", () => {
    expect(stockDeskShell({ ...settled, staffRoles: ["sales_person"], adminLoggedIn: false })).toBe("forbidden");
    expect(stockDeskShell({ ...settled, staffRoles: [], adminLoggedIn: false })).toBe("forbidden");
    expect(stockDeskShell({ ...settled, staffRoles: null, adminLoggedIn: false })).toBe("login");
  });

  it("is the shell of both stock pages", () => {
    for (const page of ["AdminInventory", "AdminStocktaking"]) {
      const source = readFileSync(`client/src/pages/admin/${page}.tsx`, "utf8");
      expect(source).toContain('import StockDeskLayout from "@/components/admin/StockDeskLayout"');
      expect(source).not.toContain("AdminLayout");
    }
    const layout = readFileSync("client/src/components/admin/StockDeskLayout.tsx", "utf8");
    expect(layout).toContain("/staff/login?next=");
  });
});
