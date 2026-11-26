import { describe, expect, it } from "vitest";
import { mergeMissingCatalogTemplate } from "../client/src/lib/catalogTemplateMerge.js";
import { DEFAULT_SECTIONS, type Section } from "../client/src/stores/productOptionsStore.js";

function cloneCatalog(): Section[] {
  return structuredClone(DEFAULT_SECTIONS);
}

describe("mergeMissingCatalogTemplate", () => {
  it("appends a missing template group without touching an existing group whose values differ", () => {
    const catalog = cloneCatalog();
    const color = catalog.find((section) => section.id === "door_color");
    if (!color) throw new Error("door_color");
    const choice = color.groups.find((group) => group.id === "color_choice");
    if (!choice) throw new Error("color_choice");
    choice.label = "لون خاص";
    choice.values = [{ id: "custom_only", label: "مخصص", priceAdj: 0, enabled: true }];
    const preserved = structuredClone(choice);
    color.groups = color.groups.filter((group) => group.id !== "frame_color");
    const beforeIds = catalog.map((section) => section.id);

    const result = mergeMissingCatalogTemplate(catalog, DEFAULT_SECTIONS);
    const merged = result.sections.find((section) => section.id === "door_color");
    if (!merged) throw new Error("merged door_color");

    expect(result.sections.map((section) => section.id)).toEqual(beforeIds);
    expect(merged.groups.map((group) => group.id)).toEqual(["color_choice", "frame_color"]);
    expect(merged.groups[0]).toEqual(preserved);
    const frame = merged.groups[1];
    const templateFrame = DEFAULT_SECTIONS.find((section) => section.id === "door_color")?.groups.find(
      (group) => group.id === "frame_color"
    );
    expect(frame?.defaultValueId).toBe("same_as_door");
    expect(frame?.values).toEqual(templateFrame?.values);
    expect(result.additions).toEqual([
      {
        sectionId: "door_color",
        sectionLabel: color.label,
        groupId: "frame_color",
        groupLabel: "لون الإطار",
        sectionAdded: false,
      },
    ]);
    expect(catalog.find((section) => section.id === "door_color")?.groups.some((group) => group.id === "frame_color")).toBe(
      false
    );
  });

  it("appends a missing section and does not reorder the sections already in the catalog", () => {
    const catalog = cloneCatalog().filter((section) => section.id !== "door_color");
    const result = mergeMissingCatalogTemplate(catalog, DEFAULT_SECTIONS);
    expect(result.sections.slice(0, catalog.length).map((section) => section.id)).toEqual(
      catalog.map((section) => section.id)
    );
    expect(result.sections.at(-1)?.id).toBe("door_color");
    expect(result.sections.at(-1)?.groups.map((group) => group.id)).toEqual(["color_choice", "frame_color"]);
    expect(result.additions.every((item) => item.sectionAdded)).toBe(true);
    expect(result.additions.map((item) => item.groupId)).toEqual(["color_choice", "frame_color"]);
  });

  it("adds nothing when the catalog already matches the template", () => {
    const catalog = cloneCatalog();
    const result = mergeMissingCatalogTemplate(catalog, DEFAULT_SECTIONS);
    expect(result.additions).toEqual([]);
    expect(result.sections).toEqual(catalog);
  });
});
