/**
 * P1-2: comments.listByRfq must derive the reader's identity from server-side
 * sessions only. Fully isolated: db and admin sessions are mocked, no network.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  comments: [] as Array<Record<string, unknown>>,
  supplierSessions: new Map<string, { supplierId: number; expiresAt: number }>(),
  suppliers: new Map<number, { id: number; status: string }>(),
  invitations: [] as Array<{ rfqId: number; supplierId: number }>,
  adminTokens: new Set<string>(),
}));

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  return {
    schema,
    pool: {},
    db: {
      query: {
        supplierSessions: {
          findFirst: vi.fn(async () => undefined as unknown),
        },
        suppliers: { findFirst: vi.fn(async () => undefined as unknown) },
        rfqInvitations: { findFirst: vi.fn(async () => undefined as unknown) },
        // Deliberately ignores `where`: proves the second, in-memory filter layer.
        rfqComments: { findMany: vi.fn(async () => state.comments) },
      },
    },
  };
});

vi.mock("./admin-sessions.js", () => ({
  validateAdminSession: vi.fn(async (token: string) => state.adminTokens.has(token)),
}));

vi.mock("./staff-sessions.js", () => ({
  validateStaffSession: vi.fn(async () => null),
}));

import { db } from "./db.js";
import { commentsRouter } from "./comments.router.js";

const mocked = db as unknown as {
  query: {
    supplierSessions: { findFirst: ReturnType<typeof vi.fn> };
    suppliers: { findFirst: ReturnType<typeof vi.fn> };
    rfqInvitations: { findFirst: ReturnType<typeof vi.fn> };
  };
};

function comment(id: number, isInternal: 0 | 1, parentId: number | null = null) {
  return {
    id,
    rfqId: 5,
    authorType: isInternal ? "admin" : "supplier",
    authorId: 0,
    authorName: "x",
    content: isInternal ? `INTERNAL-${id}` : `public-${id}`,
    isInternal,
    parentId,
    createdAt: 1000 + id,
    updatedAt: 1000 + id,
  };
}

function ids(result: Array<{ id: number; replies: Array<{ id: number }> }>) {
  return result.flatMap(c => [c.id, ...c.replies.map(r => r.id)]).sort((a, b) => a - b);
}

beforeEach(() => {
  state.comments = [
    comment(1, 0),
    comment(2, 1),
    comment(3, 0, 1),
    comment(4, 1, 1),
  ];
  state.adminTokens = new Set(["admin-ok"]);
  state.supplierSessions = new Map([
    ["sup-ok", { supplierId: 10, expiresAt: Date.now() + 60_000 }],
    ["sup-expired", { supplierId: 10, expiresAt: Date.now() - 1 }],
    ["sup-suspended", { supplierId: 11, expiresAt: Date.now() + 60_000 }],
    ["sup-uninvited", { supplierId: 12, expiresAt: Date.now() + 60_000 }],
  ]);
  state.suppliers = new Map([
    [10, { id: 10, status: "active" }],
    [11, { id: 11, status: "suspended" }],
    [12, { id: 12, status: "active" }],
  ]);
  state.invitations = [
    { rfqId: 5, supplierId: 10 },
    { rfqId: 5, supplierId: 11 },
  ];

  // The real code passes drizzle conditions; resolve the session by the token it was asked about.
  let lastToken = "";
  mocked.query.supplierSessions.findFirst.mockImplementation(async () => {
    const s = state.supplierSessions.get(lastToken);
    return s && s.expiresAt > Date.now() ? { ...s, token: lastToken } : undefined;
  });
  mocked.query.suppliers.findFirst.mockImplementation(async () => {
    const sess = state.supplierSessions.get(lastToken);
    return sess ? state.suppliers.get(sess.supplierId) : undefined;
  });
  mocked.query.rfqInvitations.findFirst.mockImplementation(async () => {
    const sess = state.supplierSessions.get(lastToken);
    return state.invitations.find(
      i => i.rfqId === 5 && i.supplierId === sess?.supplierId
    );
  });
  callerFor = (ctx: Record<string, unknown>) => {
    lastToken = (ctx.supplierToken as string | undefined) ?? "";
    return commentsRouter.createCaller(ctx as never);
  };
});

let callerFor: (ctx: Record<string, unknown>) => ReturnType<typeof commentsRouter.createCaller>;

describe("comments.listByRfq authorization", () => {
  it("rejects an anonymous caller, including one claiming viewerType=admin", async () => {
    const caller = callerFor({});
    await expect(caller.listByRfq({ rfqId: 5 })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    // The original exploit payload: viewerType=admin with no supplier fields.
    await expect(
      caller.listByRfq({ rfqId: 5, viewerType: "admin" } as never)
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller.listByRfq({
        rfqId: 5,
        viewerType: "admin",
        supplierId: 10,
        supplierToken: "anything",
      } as never)
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("rejects an invalid admin token and an invalid supplier token", async () => {
    await expect(
      callerFor({ adminToken: "forged" }).listByRfq({ rfqId: 5 })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      callerFor({ supplierToken: "nope" }).listByRfq({ rfqId: 5 })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("rejects expired and suspended supplier sessions", async () => {
    await expect(
      callerFor({ supplierToken: "sup-expired" }).listByRfq({ rfqId: 5 })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      callerFor({ supplierToken: "sup-suspended" }).listByRfq({ rfqId: 5 })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("rejects a valid supplier that was not invited to the RFQ", async () => {
    await expect(
      callerFor({ supplierToken: "sup-uninvited" }).listByRfq({ rfqId: 5 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("never returns internal comments to a supplier, even when it claims viewerType=admin", async () => {
    const caller = callerFor({ supplierToken: "sup-ok" });
    const plain = await caller.listByRfq({ rfqId: 5 });
    const spoofed = await caller.listByRfq({
      rfqId: 5,
      viewerType: "admin",
      supplierId: 10,
      supplierToken: "sup-ok",
    } as never);
    for (const result of [plain, spoofed]) {
      expect(ids(result)).toEqual([1, 3]);
      expect(JSON.stringify(result)).not.toContain("INTERNAL");
    }
  });

  it("returns all comments, including internal ones, to a valid admin session", async () => {
    const result = await callerFor({ adminToken: "admin-ok" }).listByRfq({ rfqId: 5 });
    expect(ids(result)).toEqual([1, 2, 3, 4]);
    expect(JSON.stringify(result)).toContain("INTERNAL-2");
  });

  it("does not let a supplier-only caller gain admin view by sending a viewerType", async () => {
    const result = await callerFor({ supplierToken: "sup-ok" }).listByRfq({
      rfqId: 5,
      viewerType: "admin",
    } as never);
    expect(JSON.stringify(result)).not.toContain("INTERNAL");
  });

  it("keeps the mutation guards: addByAdmin and delete reject non-admins", async () => {
    await expect(
      callerFor({ supplierToken: "sup-ok" }).addByAdmin({ rfqId: 5, content: "x" })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      callerFor({}).delete({ commentId: 2 })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
