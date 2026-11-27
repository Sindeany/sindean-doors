import { z } from "zod/v4";
import {
  APPROVAL_ADVANCE_GATES,
  PRODUCTION_MATERIAL_GATES,
  RELEASE_BEFORE_FULL_PAYMENT,
  SALES_PERSON_VISIBILITY,
  TEAM_SEQUENCES,
} from "../shared/factory-settings.js";
import { db } from "./db.js";
import { readFactorySettingsView, saveFactorySettings } from "./factory-settings.js";
import { requireStaffRole, router, staffProcedure } from "./trpc.js";

export const factorySettingsRouter = router({
  /** Full view with the optimistic token, for the admin settings page. */
  get: requireStaffRole("admin").query(() => readFactorySettingsView()),

  /**
   * Read-only copy for staff screens that adapt their wording (badges, hints).
   * Informational only: every protected action re-reads the settings on the server.
   */
  current: staffProcedure.query(async () => {
    const view = await readFactorySettingsView();
    return {
      productionMaterialGate: view.productionMaterialGate,
      teamSequence: view.teamSequence,
      approvalAdvanceGate: view.approvalAdvanceGate,
      releaseBeforeFullPayment: view.releaseBeforeFullPayment,
      salesPersonVisibility: view.salesPersonVisibility,
    };
  }),

  save: requireStaffRole("admin")
    .input(
      z
        .object({
          productionMaterialGate: z.enum(PRODUCTION_MATERIAL_GATES),
          teamSequence: z.enum(TEAM_SEQUENCES),
          approvalAdvanceGate: z.enum(APPROVAL_ADVANCE_GATES),
          releaseBeforeFullPayment: z.enum(RELEASE_BEFORE_FULL_PAYMENT),
          salesPersonVisibility: z.enum(SALES_PERSON_VISIBILITY),
          expectedUpdatedAt: z.number().int().nullable(),
          reason: z.string().trim().max(500).optional(),
        })
        .strict()
    )
    .mutation(({ input, ctx }) => db.transaction((tx) => saveFactorySettings(tx, ctx.staff.userId, input))),
});
