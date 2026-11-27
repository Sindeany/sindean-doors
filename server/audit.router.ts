import { and, count, desc, eq, gte, inArray, like, lte, or, type SQL } from "drizzle-orm";
import { z } from "zod/v4";
import { AUDIT_PAGE_SIZE, presentAuditRows, type AuditActor } from "../shared/audit-log.js";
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

/** LIKE pattern that treats % and _ in the staff text as ordinary characters. */
function containsPattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

const eventColumns = {
  id: schema.auditEvents.id,
  eventType: schema.auditEvents.eventType,
  canonicalNumber: schema.auditEvents.canonicalNumber,
  actorStaffUserId: schema.auditEvents.actorStaffUserId,
  occurredAt: schema.auditEvents.occurredAt,
  beforeJson: schema.auditEvents.beforeJson,
  afterJson: schema.auditEvents.afterJson,
};

/**
 * Read-only audit log. Same gate as the other legacy admin pages: the admin session cookie.
 * Filters, order, and the page window run in SQL. Staff names are loaded only for the rows on
 * the current page. There is no update or delete on this router.
 */
export const auditRouter = router({
  list: adminProcedure.input(listInput).query(async ({ input }) => {
    const query = input ?? {};
    const page = query.page ?? 1;
    const filters: SQL[] = [];

    const canonicalNumber = query.canonicalNumber?.trim();
    if (canonicalNumber) {
      filters.push(like(schema.auditEvents.canonicalNumber, containsPattern(canonicalNumber)));
    }
    const eventType = query.eventType?.trim();
    if (eventType) filters.push(eq(schema.auditEvents.eventType, eventType));
    if (query.from != null) filters.push(gte(schema.auditEvents.occurredAt, query.from));
    if (query.to != null) filters.push(lte(schema.auditEvents.occurredAt, query.to));

    const actorText = query.actor?.trim();
    if (actorText) {
      const pattern = containsPattern(actorText);
      const matched = await db
        .select({ id: schema.staffUsers.id })
        .from(schema.staffUsers)
        .where(or(like(schema.staffUsers.name, pattern), like(schema.staffUsers.loginName, pattern)));
      if (matched.length === 0) {
        return { page, pageSize: AUDIT_PAGE_SIZE, total: 0, rows: [] };
      }
      filters.push(
        inArray(
          schema.auditEvents.actorStaffUserId,
          matched.map((person) => person.id)
        )
      );
    }

    const where = filters.length > 0 ? and(...filters) : undefined;
    const counted = db.select({ total: count() }).from(schema.auditEvents);
    const [countRow] = await (where ? counted.where(where) : counted);
    const listed = db.select(eventColumns).from(schema.auditEvents);
    const filtered = where ? listed.where(where) : listed;
    const events = await filtered
      .orderBy(desc(schema.auditEvents.occurredAt), desc(schema.auditEvents.id))
      .limit(AUDIT_PAGE_SIZE)
      .offset((page - 1) * AUDIT_PAGE_SIZE);

    const visibleIds = [
      ...new Set(
        events.flatMap((event) => (event.actorStaffUserId == null ? [] : [event.actorStaffUserId]))
      ),
    ];
    const actors = new Map<number, AuditActor>();
    if (visibleIds.length > 0) {
      const people = await db
        .select({
          id: schema.staffUsers.id,
          name: schema.staffUsers.name,
          loginName: schema.staffUsers.loginName,
        })
        .from(schema.staffUsers)
        .where(inArray(schema.staffUsers.id, visibleIds));
      const roleRows = await db
        .select({
          userId: schema.staffUserRoles.userId,
          role: schema.staffUserRoles.role,
        })
        .from(schema.staffUserRoles)
        .where(inArray(schema.staffUserRoles.userId, visibleIds));
      for (const person of people) actors.set(person.id, { ...person, roles: [] });
      for (const row of roleRows) {
        const actor = actors.get(row.userId);
        if (actor) actor.roles = [...actor.roles, row.role];
      }
    }

    return {
      page,
      pageSize: AUDIT_PAGE_SIZE,
      total: Number(countRow?.total ?? 0),
      rows: presentAuditRows(events, actors),
    };
  }),
});
