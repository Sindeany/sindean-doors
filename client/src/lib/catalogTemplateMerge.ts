/**
 * Adds catalog groups that exist in the template and are absent from a saved catalog.
 * Existing sections, groups, values, and their order are left untouched.
 */

export type CatalogTemplateGroup = {
  id: string;
  label: string;
  values?: unknown;
  defaultValueId?: string;
};

export type CatalogTemplateSection<G extends CatalogTemplateGroup = CatalogTemplateGroup> = {
  id: string;
  label: string;
  groups: G[];
};

export type CatalogTemplateAddition = {
  sectionId: string;
  sectionLabel: string;
  groupId: string;
  groupLabel: string;
  sectionAdded: boolean;
};

export function mergeMissingCatalogTemplate<S extends CatalogTemplateSection>(
  catalog: readonly S[],
  template: readonly S[]
): { sections: S[]; additions: CatalogTemplateAddition[] } {
  const presentGroupIds = new Set<string>();
  for (const section of catalog) {
    for (const group of section.groups) presentGroupIds.add(group.id);
  }

  const sections = catalog.map((section) => structuredClone(section));
  const sectionIndex = new Map(sections.map((section, index) => [section.id, index]));
  const additions: CatalogTemplateAddition[] = [];

  for (const templateSection of template) {
    const missing = templateSection.groups.filter((group) => !presentGroupIds.has(group.id));
    if (missing.length === 0) continue;

    const clonedGroups = missing.map((group) => {
      presentGroupIds.add(group.id);
      return structuredClone(group);
    });

    const existingIndex = sectionIndex.get(templateSection.id);
    if (existingIndex === undefined) {
      const created = structuredClone(templateSection);
      created.groups = clonedGroups;
      sections.push(created);
      sectionIndex.set(created.id, sections.length - 1);
      for (const group of clonedGroups) {
        additions.push({
          sectionId: created.id,
          sectionLabel: created.label,
          groupId: group.id,
          groupLabel: group.label,
          sectionAdded: true,
        });
      }
      continue;
    }

    sections[existingIndex].groups.push(...clonedGroups);
    for (const group of clonedGroups) {
      additions.push({
        sectionId: templateSection.id,
        sectionLabel: sections[existingIndex].label,
        groupId: group.id,
        groupLabel: group.label,
        sectionAdded: false,
      });
    }
  }

  return { sections, additions };
}
