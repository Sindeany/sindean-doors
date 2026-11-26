import { z } from "zod/v4";
import { buildAuditPage, type AuditActor, type AuditEventRow } from "../shared/audit-log.js";
import { db, schema } from "./db.js";
import { adminProcedure, router } from "./trpc.js";

const listInput = z
  .object({
    page: z.number().int().min(1).max(10_000).optional(),
    canonicalNumber: z.string().trim().max(64).optional(),
    eventType: z.string().trim().max(100).optional(),
    actor: z.string().trim().max(255).optional(),
    from: z.number().int().nonnegative().optional(),
    to: z.number().int().nonnegative().optional(),
  })
  .strict()
  .optional();

/**
 * Read-only audit log. Same gate as the other legacy admin pages: the admin session cookie.
 * There is no update or delete on this router.
 */
export const auditRouter = router({
  list: adminProcedure.input(listInput).query(async ({ input }) => {
    const events = (await db.select().from(schema.auditEvents)) as AuditEventRow[];
    const staff = await db
      .select({
        id: schema.staffUsers.id,
        name: schema.staffUsers.name,
        loginName: schema.staffUsers.loginName,
      })
      .from(schema.staffUsers);
    const roleRows = await db
      .select({
        userId: schema.staffUserRoles.userId,
        role: schema.staffUserRoles.role,
      })
      .from(schema.staffUserRoles);
    const actors = new Map<number, AuditActor>();
    for (const person of staff) {
      actors.set(person.id, { ...person, roles: [] });
    }
    for (const row of roleRows) {
      const actor = actors.get(row.userId);
      if (actor) actor.roles = [...actor.roles, row.role];
    }
    return buildAuditPage(events, actors, input ?? {});
  }),
});
