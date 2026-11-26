/**
 * AdminProductOptions — لوحة تحكم إدارة خيارات طلب الباب
 * تتيح: تفعيل/تعطيل الأقسام والمجموعات والقيم، تحديد الإلزامية، تعديل الأسعار، إضافة خيارات جديدة
 */
import { useEffect, useRef, useState } from "react";
import {
  Settings, ToggleLeft, ToggleRight, DollarSign, Plus, Trash2,
  ChevronDown, ChevronUp, Eye, EyeOff, Lock, Unlock,
  GripVertical, Edit2, Check, X, AlertTriangle, Package,
  Layers, Tag, Save, RotateCcw, Cloud, Loader2,
} from "lucide-react";
import { toast } from "sonner";
import AdminLayout from "@/components/admin/AdminLayout";
import { trpc } from "@/lib/trpc";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { mergeMissingCatalogTemplate, type CatalogTemplateAddition } from "@/lib/catalogTemplateMerge";
import {
  DEFAULT_SECTIONS,
  productOptionsStore,
  useProductOptions,
  type Section,
  type OptionGroup,
  type OptionValue,
} from "@/stores/productOptionsStore";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

// ─── Color helpers ────────────────────────────────────────────────────────────

const STATUS_COLORS = {
  enabled:  "bg-green-100 text-green-700 border-green-200",
  disabled: "bg-gray-100 text-gray-500 border-gray-200",
  required: "bg-red-100 text-red-700 border-red-200",
  optional: "bg-blue-100 text-blue-700 border-blue-200",
};

// ─── Inline Edit Input ────────────────────────────────────────────────────────

function InlineEdit({
  value,
  onSave,
  className = "",
}: {
  value: string | number;
  onSave: (v: string) => void;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));

  if (!editing) {
    return (
      <button
        onClick={() => { setDraft(String(value)); setEditing(true); }}
        className={`text-right hover:bg-gray-50 rounded px-1 py-0.5 transition-colors group ${className}`}
      >
        {value}
        <Edit2 className="w-3 h-3 text-gray-300 group-hover:text-gray-500 inline mr-1" />
      </button>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") { onSave(draft); setEditing(false); }
          if (e.key === "Escape") setEditing(false);
        }}
        className="border border-oak rounded px-2 py-0.5 text-sm focus:outline-none w-40"
      />
      <button onClick={() => { onSave(draft); setEditing(false); }} className="text-green-600 hover:text-green-700">
        <Check className="w-4 h-4" />
      </button>
      <button onClick={() => setEditing(false)} className="text-gray-400 hover:text-gray-600">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

// ─── Price Input ──────────────────────────────────────────────────────────────

function PriceInput({ value, onChange }: { value: number | undefined; onChange: (v: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value ?? 0));

  const display = value !== undefined && value !== 0
    ? `${value > 0 ? "+" : ""}${value} ر.س`
    : "—";

  if (!editing) {
    return (
      <button
        onClick={() => { setDraft(String(value ?? 0)); setEditing(true); }}
        className={`text-xs px-2 py-1 rounded-lg border transition-colors ${
          value && value !== 0
            ? "bg-copper/10 text-copper border-copper/20 font-bold"
            : "bg-gray-50 text-gray-400 border-gray-200 hover:border-copper/30"
        }`}
      >
        <DollarSign className="w-3 h-3 inline ml-0.5" />
        {display}
      </button>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <input
        autoFocus
        type="number"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") { onChange(Number(draft)); setEditing(false); }
          if (e.key === "Escape") setEditing(false);
        }}
        className="border border-copper rounded px-2 py-0.5 text-sm focus:outline-none w-20"
        placeholder="0"
      />
      <button onClick={() => { onChange(Number(draft)); setEditing(false); }} className="text-green-600">
        <Check className="w-4 h-4" />
      </button>
      <button onClick={() => setEditing(false)} className="text-gray-400">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

// ─── Value Row ────────────────────────────────────────────────────────────────

function ValueRow({
  value,
  groupId,
  sectionId,
  isColor,
  onToggle,
  onPriceChange,
  onLabelChange,
  onHexChange,
  onDelete,
}: {
  value: OptionValue;
  groupId: string;
  sectionId: string;
  isColor?: boolean;
  onToggle: () => void;
  onPriceChange: (v: number) => void;
  onLabelChange: (v: string) => void;
  onHexChange: (v: string) => void;
  onDelete: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: value.id });

  const valueDragStyle = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={valueDragStyle}
      className={`flex items-center gap-3 p-2 rounded-lg border transition-all ${
        value.enabled ? "bg-white border-gray-100" : "bg-gray-50 border-gray-100 opacity-60"
      }`}
    >
      <button
        {...attributes}
        {...listeners}
        className="cursor-grab active:cursor-grabbing text-gray-300 hover:text-gray-500 flex-shrink-0 touch-none"
        title="اسحب لإعادة ترتيب الخيار"
      >
        <GripVertical className="w-4 h-4" />
      </button>
      {/* Color picker — يظهر لمجموعات الألوان فقط */}
      {isColor ? (
        <label className="relative flex-shrink-0 cursor-pointer" title="اختر كود اللون">
          <div
            className="w-6 h-6 rounded-full border border-gray-300"
            style={{ backgroundColor: value.hex || "#E0E0E0" }}
          />
          <input
            type="color"
            value={value.hex || "#E0E0E0"}
            onChange={(e) => onHexChange(e.target.value)}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
        </label>
      ) : value.hex ? (
        <div className="w-5 h-5 rounded-full border border-gray-200 flex-shrink-0"
          style={{ backgroundColor: value.hex }} />
      ) : null}
      {/* Label */}
      <div className="flex-1 min-w-0">
        <InlineEdit value={value.label} onSave={onLabelChange} className="text-sm font-medium text-gray-700" />
        {value.description && (
          <p className="text-xs text-gray-400 truncate">{value.description}</p>
        )}
      </div>
      {/* Price */}
      <PriceInput value={value.priceAdj} onChange={onPriceChange} />
      {/* Toggle */}
      <button
        onClick={onToggle}
        className={`p-1.5 rounded-lg transition-colors ${
          value.enabled ? "text-green-600 hover:bg-green-50" : "text-gray-400 hover:bg-gray-100"
        }`}
        title={value.enabled ? "تعطيل" : "تفعيل"}
      >
        {value.enabled ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
      </button>
      {/* Delete */}
      <button
        onClick={onDelete}
        className="p-1.5 rounded-lg text-red-400 hover:bg-red-50 transition-colors"
        title="حذف"
      >
        <Trash2 className="w-4 h-4" />
      </button>
    </div>
  );
}

// ─── Group Card ───────────────────────────────────────────────────────────────

function GroupCard({
  group,
  sectionId,
  onUpdate,
}: {
  group: OptionGroup;
  sectionId: string;
  onUpdate: (updates: Partial<OptionGroup>) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [newValueLabel, setNewValueLabel] = useState("");
  const { store } = useProductOptions();
  // نستدعي عبر store مباشرةً للحفاظ على سياق this

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: group.id });
  const dragStyle = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const valueSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

  const handleAddValue = () => {
    if (!newValueLabel.trim()) return;
    store.addValue(sectionId, group.id, {
      id: `val_${Date.now()}`,
      label: newValueLabel.trim(),
      enabled: true,
    });
    setNewValueLabel("");
    toast.success("تم إضافة الخيار");
  };

  return (
    <div
      ref={setNodeRef}
      style={dragStyle}
      className={`border-2 rounded-xl transition-all ${
        group.enabled ? "border-gray-200 bg-white" : "border-dashed border-gray-200 bg-gray-50"
      }`}
    >
      {/* Group Header */}
      <div className="flex items-center gap-3 p-3">
        <button
          {...attributes}
          {...listeners}
          className="cursor-grab active:cursor-grabbing touch-none flex-shrink-0 text-gray-300 hover:text-gray-500"
          title="اسحب لإعادة الترتيب"
        >
          <GripVertical className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <InlineEdit
              value={group.label}
              onSave={(v) => onUpdate({ label: v })}
              className="font-semibold text-sm text-gray-800"
            />
            <span className={`text-xs px-2 py-0.5 rounded-full border ${
              group.enabled ? STATUS_COLORS.enabled : STATUS_COLORS.disabled
            }`}>
              {group.enabled ? "مفعّل" : "معطّل"}
            </span>
            <span className={`text-xs px-2 py-0.5 rounded-full border ${
              group.required ? STATUS_COLORS.required : STATUS_COLORS.optional
            }`}>
              {group.required ? "إلزامي" : "اختياري"}
            </span>
            <span className="text-xs text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">
              {group.type}
            </span>
          </div>
        </div>
        {/* Actions */}
        <div className="flex items-center gap-1 flex-shrink-0">
          {/* Price (for toggle type) */}
          {group.type === "toggle" && (
            <PriceInput value={group.priceAdj} onChange={(v) => onUpdate({ priceAdj: v })} />
          )}
          {/* Required toggle */}
          <button
            onClick={() => onUpdate({ required: !group.required })}
            className={`p-1.5 rounded-lg transition-colors ${
              group.required ? "text-red-500 hover:bg-red-50" : "text-gray-400 hover:bg-gray-100"
            }`}
            title={group.required ? "جعله اختيارياً" : "جعله إلزامياً"}
          >
            {group.required ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
          </button>
          {/* Enable toggle */}
          <button
            onClick={() => onUpdate({ enabled: !group.enabled })}
            className={`p-1.5 rounded-lg transition-colors ${
              group.enabled ? "text-green-600 hover:bg-green-50" : "text-gray-400 hover:bg-gray-100"
            }`}
            title={group.enabled ? "تعطيل" : "تفعيل"}
          >
            {group.enabled
              ? <ToggleRight className="w-5 h-5" />
              : <ToggleLeft className="w-5 h-5" />}
          </button>
          {/* Expand — يظهر دائماً حتى تُتاح إضافة أول خيار */}
          <button
            onClick={() => setExpanded(!expanded)}
            className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 transition-colors"
            title="عرض/إضافة الخيارات"
          >
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Values list + Add new value */}
      {expanded && (
        <div className="px-3 pb-3 space-y-2 border-t border-gray-100 pt-3">
          {group.values.length > 0 ? (
            <>
              <p className="text-xs text-gray-500 font-medium mb-2 flex items-center gap-1">
                <Tag className="w-3 h-3" /> الخيارات المتاحة ({group.values.length})
              </p>
              <DndContext
                sensors={valueSensors}
                collisionDetection={closestCenter}
                onDragEnd={(e: DragEndEvent) => {
                  const { active, over } = e;
                  if (!over || active.id === over.id) return;
                  const ordered = [...group.values].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
                  const oldIndex = ordered.findIndex((v) => v.id === active.id);
                  const newIndex = ordered.findIndex((v) => v.id === over.id);
                  if (oldIndex === -1 || newIndex === -1) return;
                  const newOrder = arrayMove(ordered, oldIndex, newIndex).map((v) => v.id);
                  store.reorderValues(sectionId, group.id, newOrder);
                }}
              >
                <SortableContext
                  items={[...group.values].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((v) => v.id)}
                  strategy={verticalListSortingStrategy}
                >
                  {[...group.values]
                    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
                    .map((val) => (
                      <ValueRow
                        key={val.id}
                        value={val}
                        groupId={group.id}
                        sectionId={sectionId}
                        isColor={group.type === "color_swatches"}
                        onToggle={() => store.updateValue(sectionId, group.id, val.id, { enabled: !val.enabled })}
                        onPriceChange={(v) => store.updateValue(sectionId, group.id, val.id, { priceAdj: v })}
                        onLabelChange={(v) => store.updateValue(sectionId, group.id, val.id, { label: v })}
                        onHexChange={(v) => store.updateValue(sectionId, group.id, val.id, { hex: v })}
                        onDelete={() => {
                          store.deleteValue(sectionId, group.id, val.id);
                          toast.success("تم حذف الخيار");
                        }}
                      />
                    ))}
                </SortableContext>
              </DndContext>
            </>
          ) : (
            <p className="text-xs text-gray-400 mb-2">لا توجد خيارات بعد — أضف أول خيار بالأسفل.</p>
          )}
          {/* Add new value — يظهر دائماً عند التوسيع */}
          <div className="flex items-center gap-2 mt-2 pt-2 border-t border-dashed border-gray-200">
            <input
              value={newValueLabel}
              onChange={(e) => setNewValueLabel(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAddValue()}
              placeholder="اسم الخيار الجديد..."
              className="flex-1 px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-oak"
            />
            <button
              onClick={handleAddValue}
              className="px-3 py-1.5 bg-oak text-white rounded-lg text-sm font-medium hover:bg-oak/90 transition-colors flex items-center gap-1"
            >
              <Plus className="w-3 h-3" /> إضافة
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Section Card ─────────────────────────────────────────────────────────────

function SectionCard({ section: sectionProp }: { section: Section }) {
  const [expanded, setExpanded] = useState(false);
  const { sections, store: store2 } = useProductOptions();
  // نستدعي الدوال عبر store2 مباشرةً للحفاظ على سياق this داخل الـ store
  // اقرأ النسخة الحيّة من الـ store لضمان التفاعل الفوري عند الإضافة/الحذف
  const section = sections.find((s) => s.id === sectionProp.id) ?? sectionProp;
  const [newGroupLabel, setNewGroupLabel] = useState("");
  const [newGroupType, setNewGroupType] = useState<OptionGroup["type"]>("chips");
  const groupSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

  const {
    attributes: sectionAttributes,
    listeners: sectionListeners,
    setNodeRef: setSectionNodeRef,
    transform: sectionTransform,
    transition: sectionTransition,
    isDragging: sectionIsDragging,
  } = useSortable({ id: section.id });

  const sectionDragStyle = {
    transform: CSS.Transform.toString(sectionTransform),
    transition: sectionTransition,
    opacity: sectionIsDragging ? 0.5 : 1,
  };

  const handleAddGroup = () => {
    if (!newGroupLabel.trim()) return;
    store2.addGroup(section.id, {
      id: `grp_${Date.now()}`,
      label: newGroupLabel.trim(),
      type: newGroupType,
      enabled: true,
      required: false,
      values: [],
      sectionId: section.id,
      order: section.groups.length,
    });
    setNewGroupLabel("");
    toast.success("تم إضافة المجموعة");
  };

  const enabledCount = section.groups.filter((g) => g.enabled).length;

  return (
    <div
      ref={setSectionNodeRef}
      style={sectionDragStyle}
      className={`rounded-2xl border-2 overflow-hidden transition-all ${
        section.enabled ? "border-oak/20 shadow-sm" : "border-dashed border-gray-200 opacity-70"
      }`}
    >
      {/* Section Header */}
      <div className={`flex items-center gap-3 px-4 py-3 ${
        section.enabled ? "bg-oak/5" : "bg-gray-50"
      }`}>
        <button
          {...sectionAttributes}
          {...sectionListeners}
          className="cursor-grab active:cursor-grabbing text-gray-400 hover:text-gray-600 touch-none"
          title="اسحب لإعادة ترتيب القسم"
        >
          <GripVertical className="w-5 h-5" />
        </button>
        <span className="text-xl">{section.icon}</span>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <InlineEdit
              value={section.label}
              onSave={(v) => store2.updateSection(section.id, { label: v })}
              className="font-bold text-gray-800"
            />
            <span className={`text-xs px-2 py-0.5 rounded-full border ${
              section.enabled ? STATUS_COLORS.enabled : STATUS_COLORS.disabled
            }`}>
              {section.enabled ? "مفعّل" : "معطّل"}
            </span>
          </div>
          <p className="text-xs text-gray-500 mt-0.5">
            {enabledCount}/{section.groups.length} مجموعة مفعّلة
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => store2.updateSection(section.id, { enabled: !section.enabled })}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              section.enabled
                ? "bg-green-100 text-green-700 hover:bg-green-200"
                : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            {section.enabled
              ? <><ToggleRight className="w-4 h-4" /> مفعّل</>
              : <><ToggleLeft className="w-4 h-4" /> معطّل</>}
          </button>
          <button
            onClick={() => setExpanded(!expanded)}
            className="p-1.5 rounded-lg text-gray-500 hover:bg-white/50 transition-colors"
          >
            {expanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
          </button>
          <button
            onClick={() => {
              if (confirm(`هل تريد حذف القسم "${section.label}" وكل مجموعاته؟`)) {
                store2.deleteSection(section.id);
                toast.success("تم حذف القسم");
              }
            }}
            className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 transition-colors"
            title="حذف القسم"
          >
            <Trash2 className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Groups */}
      {expanded && (
        <div className="p-4 space-y-3 bg-white">
          <DndContext
            sensors={groupSensors}
            collisionDetection={closestCenter}
            onDragEnd={(e: DragEndEvent) => {
              const { active, over } = e;
              if (!over || active.id === over.id) return;
              const ordered = [...section.groups].sort((a, b) => a.order - b.order);
              const oldIndex = ordered.findIndex((g) => g.id === active.id);
              const newIndex = ordered.findIndex((g) => g.id === over.id);
              if (oldIndex === -1 || newIndex === -1) return;
              const newOrder = arrayMove(ordered, oldIndex, newIndex).map((g) => g.id);
              store2.reorderGroups(section.id, newOrder);
            }}
          >
            <SortableContext
              items={[...section.groups].sort((a, b) => a.order - b.order).map((g) => g.id)}
              strategy={verticalListSortingStrategy}
            >
              {[...section.groups].sort((a, b) => a.order - b.order).map((grp) => (
                <div key={grp.id} className="relative group/wrap">
                  <GroupCard
                    group={grp}
                    sectionId={section.id}
                    onUpdate={(updates) => store2.updateGroup(section.id, grp.id, updates)}
                  />
                  <button
                    onClick={() => {
                      if (confirm(`هل تريد حذف المجموعة "${grp.label}"؟`)) {
                        store2.deleteGroup(section.id, grp.id);
                        toast.success("تم حذف المجموعة");
                      }
                    }}
                    title="حذف المجموعة"
                    className="absolute top-2 left-2 p-1.5 rounded-lg text-red-500 hover:bg-red-50 transition-colors opacity-0 group-hover/wrap:opacity-100"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </SortableContext>
          </DndContext>

          {/* Add new group */}
          <div className="flex items-center gap-2 pt-2 border-t border-dashed border-gray-200">
            <input
              value={newGroupLabel}
              onChange={(e) => setNewGroupLabel(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAddGroup()}
              placeholder="اسم المجموعة الجديدة..."
              className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-oak"
            />
            <select
              value={newGroupType}
              onChange={(e) => setNewGroupType(e.target.value as OptionGroup["type"])}
              className="px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-oak bg-white"
            >
              <option value="chips">chips</option>
              <option value="radio_cards">radio_cards</option>
              <option value="checkbox_cards">checkbox_cards</option>
              <option value="color_swatches">color_swatches</option>
              <option value="toggle">toggle</option>
              <option value="number_input">number_input</option>
              <option value="text_input">text_input</option>
              <option value="file_upload">file_upload</option>
            </select>
            <button
              onClick={handleAddGroup}
              className="px-3 py-2 bg-oak text-white rounded-lg text-sm font-medium hover:bg-oak/90 transition-colors flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" /> إضافة مجموعة
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function AdminProductOptions() {
  const { sections, store: store3 } = useProductOptions();
  // نستدعي عبر store3 مباشرةً للحفاظ على سياق this
  const utils = trpc.useUtils();
  const editQuery = trpc.productOptions.getForEdit.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [newSectionLabel, setNewSectionLabel] = useState("");
  const [showAddSection, setShowAddSection] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [baselineUpdatedAt, setBaselineUpdatedAt] = useState<number | null>(null);
  const [baselineJson, setBaselineJson] = useState<string | null>(null);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [confirmCreate, setConfirmCreate] = useState(false);
  const [confirmReload, setConfirmReload] = useState(false);
  const [templateMerge, setTemplateMerge] = useState<
    | null
    | { kind: "current" }
    | { kind: "confirm"; additions: CatalogTemplateAddition[]; next: Section[] }
  >(null);
  const pendingTemplateMerge = useRef<Section[] | null>(null);
  const [reloading, setReloading] = useState(false);
  const sectionSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

  useEffect(() => {
    if (!editQuery.isSuccess) return;
    if (editQuery.data === null) {
      productOptionsStore.hydrate([]);
      setBaselineUpdatedAt(null);
      setBaselineJson(null);
      return;
    }
    if (!Array.isArray(editQuery.data.sections)) return;
    if (!reloading && editQuery.data.updatedAt === baselineUpdatedAt) return;
    productOptionsStore.hydrate(editQuery.data.sections as Section[]);
    setBaselineUpdatedAt(editQuery.data.updatedAt);
    setBaselineJson(JSON.stringify(productOptionsStore.getSections()));
  }, [editQuery.data, editQuery.dataUpdatedAt, editQuery.isSuccess, reloading, baselineUpdatedAt]);

  const malformed =
    editQuery.isSuccess &&
    editQuery.data !== null &&
    !Array.isArray(editQuery.data.sections);

  const screen: "loading" | "error" | "empty" | "ready" =
    editQuery.isLoading || (editQuery.isPending && !editQuery.isError)
      ? "loading"
      : editQuery.isError || malformed || editQuery.data === undefined
        ? "error"
        : editQuery.data === null
          ? "empty"
          : "ready";

  const view =
    reloading || (screen === "ready" && baselineJson === null) ? "loading" : screen;

  const dirty =
    view === "ready" && baselineJson !== null && JSON.stringify(sections) !== baselineJson;
  const saveDisabled = view !== "ready" || isSyncing || baselineUpdatedAt === null;

  const saveOptionsMutation = trpc.productOptions.save.useMutation({
    onSuccess: (result) => {
      const saved = productOptionsStore.getSections();
      setBaselineJson(JSON.stringify(saved));
      setBaselineUpdatedAt(result.updatedAt);
      setConflictMessage(null);
      setIsSyncing(false);
      utils.productOptions.getForEdit.setData(undefined, {
        sections: saved,
        updatedAt: result.updatedAt,
        updatedBy: "admin",
      });
      toast.success("تم حفظ الخيارات ومزامنتها", {
        description: "ستنعكس التغييرات على نموذج الموزع فوراً",
      });
      void utils.productOptions.get.invalidate();
      void utils.productOptions.getForEdit.invalidate();
    },
    onError: (error) => {
      setIsSyncing(false);
      if (editQuery.data == null) productOptionsStore.hydrate([]);
      if (error.data?.code === "CONFLICT") {
        setConflictMessage(error.message);
        return;
      }
      toast.error("تعذّر الحفظ", { description: error.message });
    },
  });

  const handleSave = () => {
    if (saveDisabled || baselineUpdatedAt === null) return;
    setIsSyncing(true);
    setConflictMessage(null);
    saveOptionsMutation.mutate({
      sectionsJson: JSON.stringify(productOptionsStore.getSections()),
      updatedBy: "admin",
      expectedUpdatedAt: baselineUpdatedAt,
    });
  };

  const createFromTemplate = () => {
    setConfirmCreate(false);
    const next = structuredClone(DEFAULT_SECTIONS);
    productOptionsStore.hydrate(next);
    setIsSyncing(true);
    setConflictMessage(null);
    saveOptionsMutation.mutate({
      sectionsJson: JSON.stringify(next),
      updatedBy: "admin",
      expectedUpdatedAt: null,
    });
  };

  const reloadLatest = async () => {
    setConfirmReload(false);
    setReloading(true);
    setConflictMessage(null);
    try {
      await editQuery.refetch();
    } finally {
      setReloading(false);
    }
  };

  const enabledSectionsCount = sections.filter((s) => s.enabled).length;
  const totalGroups = sections.reduce((sum, s) => sum + s.groups.length, 0);
  const enabledGroups = sections.reduce((sum, s) => sum + s.groups.filter((g) => g.enabled).length, 0);
  const requiredGroups = sections.reduce((sum, s) => sum + s.groups.filter((g) => g.required && g.enabled).length, 0);

  const handleAddSection = () => {
    if (!newSectionLabel.trim()) return;
    store3.addSection({
      id: `sec_${Date.now()}`,
      label: newSectionLabel.trim(),
      icon: "📦",
      order: sections.length + 1,
      enabled: true,
      groups: [],
    });
    setNewSectionLabel("");
    setShowAddSection(false);
    toast.success("تم إضافة القسم الجديد");
  };

  const previewTemplateMerge = () => {
    const result = mergeMissingCatalogTemplate(sections, DEFAULT_SECTIONS);
    if (result.additions.length === 0) {
      setTemplateMerge({ kind: "current" });
      return;
    }
    pendingTemplateMerge.current = result.sections;
    setTemplateMerge({ kind: "confirm", additions: result.additions, next: result.sections });
  };

  const applyTemplateMerge = () => {
    const next = pendingTemplateMerge.current;
    pendingTemplateMerge.current = null;
    if (next) productOptionsStore.hydrate(next);
    setTemplateMerge(null);
  };

  const handleReset = () => {
    if (confirm("هل تريد إعادة ضبط جميع الخيارات للإعدادات الافتراضية؟ سيتم فقدان جميع التعديلات.")) {
      store3.resetToDefaults();
      toast.success("تم إعادة الضبط للإعدادات الافتراضية");
    }
  };

  return (
    <AdminLayout title="إدارة خيارات الطلب">
      <div className="max-w-4xl mx-auto space-y-6" dir="rtl">

        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-black text-gray-800 flex items-center gap-2 flex-wrap">
              <Settings className="w-6 h-6 text-oak" />
              إدارة خيارات الطلب
              {dirty && (
                <span className="text-xs font-semibold px-2 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                  تغييرات غير محفوظة
                </span>
              )}
            </h1>
            <p className="text-gray-500 text-sm mt-1">
              تحكم في خيارات نموذج طلب الباب — تفعيل/تعطيل، إلزامية، تسعير
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={previewTemplateMerge}
              disabled={view !== "ready"}
              className="flex items-center gap-1.5 px-3 py-2 border border-gray-200 rounded-xl text-sm text-gray-700 hover:border-oak/40 hover:text-oak transition-colors disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              إضافة الخيارات الجديدة من القالب
            </button>
            <div className="flex flex-col items-end gap-1">
              <button
                onClick={handleReset}
                disabled={view !== "ready"}
                className="flex items-center gap-1.5 px-3 py-2 border border-gray-200 rounded-xl text-sm text-gray-600 hover:border-red-300 hover:text-red-600 transition-colors disabled:opacity-60"
              >
                <RotateCcw className="w-4 h-4" />
                إعادة الضبط
              </button>
              <p className="max-w-[16rem] text-right text-[11px] leading-4 text-amber-800">
                يستبدل الكتالوج كاملاً ويمسح تخصيصات الإدارة
              </p>
            </div>
            <button
              onClick={handleSave}
              disabled={saveDisabled}
              className="flex items-center gap-1.5 px-4 py-2 bg-oak text-white rounded-xl text-sm font-semibold hover:bg-oak/90 transition-colors disabled:opacity-60"
            >
              {isSyncing ? <Cloud className="w-4 h-4 animate-pulse" /> : <Save className="w-4 h-4" />}
              {isSyncing ? "جارٍ المزامنة..." : "حفظ ومزامنة"}
            </button>
          </div>
        </div>

        {conflictMessage && (
          <div className="flex items-start justify-between gap-3 bg-red-50 border border-red-200 rounded-xl p-4">
            <div>
              <p className="text-sm font-semibold text-red-800">تعارض في الحفظ</p>
              <p className="text-xs text-red-700 mt-0.5">{conflictMessage}</p>
            </div>
            <button
              type="button"
              onClick={() => setConfirmReload(true)}
              className="shrink-0 px-3 py-2 bg-red-700 text-white rounded-xl text-sm font-semibold hover:bg-red-800"
            >
              تحميل أحدث نسخة
            </button>
          </div>
        )}

        {view === "loading" && (
          <div className="flex flex-col items-center justify-center gap-3 py-16 bg-white rounded-2xl border border-gray-100">
            <Loader2 className="w-8 h-8 animate-spin text-oak" />
            <p className="text-sm text-gray-500">جارٍ تحميل الكتالوج</p>
          </div>
        )}

        {view === "error" && (
          <div className="flex flex-col items-center justify-center gap-3 py-16 bg-white rounded-2xl border border-red-100 text-center px-6">
            <AlertTriangle className="w-8 h-8 text-red-500" />
            <p className="text-sm font-semibold text-gray-800">تعذّر تحميل كتالوج الخيارات من الخادم</p>
            <p className="text-xs text-gray-500">لم يُعرض قالب افتراضي. أعد المحاولة عندما يعود الاتصال.</p>
            <button
              type="button"
              onClick={() => void editQuery.refetch()}
              className="px-4 py-2 bg-oak text-white rounded-xl text-sm font-semibold hover:bg-oak/90"
            >
              إعادة المحاولة
            </button>
          </div>
        )}

        {view === "empty" && (
          <div className="flex flex-col items-center justify-center gap-3 py-16 bg-white rounded-2xl border border-gray-100 text-center px-6">
            <Package className="w-8 h-8 text-oak" />
            <p className="text-sm font-semibold text-gray-800">لا يوجد كتالوج محفوظ بعد</p>
            <button
              type="button"
              onClick={() => setConfirmCreate(true)}
              disabled={isSyncing}
              className="px-4 py-2 bg-oak text-white rounded-xl text-sm font-semibold hover:bg-oak/90 disabled:opacity-60"
            >
              إنشاء الكتالوج من القالب الافتراضي
            </button>
          </div>
        )}

        {view === "ready" && (
        <>
        {/* KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "الأقسام المفعّلة", value: `${enabledSectionsCount}/${sections.length}`, icon: <Layers className="w-5 h-5" />, color: "text-oak" },
            { label: "المجموعات المفعّلة", value: `${enabledGroups}/${totalGroups}`, icon: <Package className="w-5 h-5" />, color: "text-blue-600" },
            { label: "الحقول الإلزامية", value: requiredGroups, icon: <Lock className="w-5 h-5" />, color: "text-red-500" },
            { label: "الحقول الاختيارية", value: enabledGroups - requiredGroups, icon: <Unlock className="w-5 h-5" />, color: "text-green-600" },
          ].map((kpi, i) => (
            <div key={i} className="bg-white rounded-xl border border-gray-100 p-4 flex items-center gap-3">
              <div className={`${kpi.color} opacity-80`}>{kpi.icon}</div>
              <div>
                <p className="text-xl font-black text-gray-800">{kpi.value}</p>
                <p className="text-xs text-gray-500">{kpi.label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Warning */}
        <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl p-4">
          <AlertTriangle className="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-amber-800">ملاحظة مهمة</p>
            <p className="text-xs text-amber-700 mt-0.5">
              التغييرات تنعكس فوراً على نموذج الطلب للعملاء. تأكد من مراجعة التعديلات قبل الحفظ.
            </p>
          </div>
        </div>

        {/* Sections */}
        <div className="space-y-4">
          <DndContext
            sensors={sectionSensors}
            collisionDetection={closestCenter}
            onDragEnd={(e: DragEndEvent) => {
              const { active, over } = e;
              if (!over || active.id === over.id) return;
              const ordered = [...sections].sort((a, b) => a.order - b.order);
              const oldIndex = ordered.findIndex((s) => s.id === active.id);
              const newIndex = ordered.findIndex((s) => s.id === over.id);
              if (oldIndex === -1 || newIndex === -1) return;
              const newOrder = arrayMove(ordered, oldIndex, newIndex).map((s) => s.id);
              store3.reorderSections(newOrder);
            }}
          >
            <SortableContext
              items={[...sections].sort((a, b) => a.order - b.order).map((s) => s.id)}
              strategy={verticalListSortingStrategy}
            >
              {[...sections]
                .sort((a, b) => a.order - b.order)
                .map((section) => (
                  <SectionCard key={section.id} section={section} />
                ))}
            </SortableContext>
          </DndContext>
        </div>

        {/* Add new section */}
        {showAddSection ? (
          <div className="bg-white border-2 border-dashed border-oak/30 rounded-2xl p-4">
            <h3 className="font-semibold text-gray-700 mb-3 flex items-center gap-2">
              <Plus className="w-4 h-4 text-oak" /> قسم جديد
            </h3>
            <div className="flex items-center gap-2">
              <input
                autoFocus
                value={newSectionLabel}
                onChange={(e) => setNewSectionLabel(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAddSection()}
                placeholder="اسم القسم الجديد..."
                className="flex-1 px-4 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-oak"
              />
              <button
                onClick={handleAddSection}
                className="px-4 py-2 bg-oak text-white rounded-xl text-sm font-semibold hover:bg-oak/90 transition-colors"
              >
                إضافة
              </button>
              <button
                onClick={() => setShowAddSection(false)}
                className="px-4 py-2 border border-gray-200 rounded-xl text-sm text-gray-600 hover:border-gray-300 transition-colors"
              >
                إلغاء
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={() => setShowAddSection(true)}
            className="w-full py-4 border-2 border-dashed border-gray-200 rounded-2xl text-gray-500 hover:border-oak/40 hover:text-oak transition-colors flex items-center justify-center gap-2 font-medium"
          >
            <Plus className="w-5 h-5" />
            إضافة قسم رئيسي جديد
          </button>
        )}
        </>
        )}

        <AlertDialog
          open={templateMerge !== null}
          onOpenChange={(open) => {
            if (!open) setTemplateMerge(null);
          }}
        >
          <AlertDialogContent dir="rtl">
            <AlertDialogHeader>
              <AlertDialogTitle>
                {templateMerge?.kind === "confirm" ? "إضافة الخيارات الجديدة من القالب؟" : "الكتالوج محدَّث"}
              </AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="text-sm text-muted-foreground">
                  {templateMerge?.kind === "confirm" ? (
                    <>
                      <p>ستُضاف هذه المجموعات فقط. المجموعات والقيم الحالية تبقى كما هي.</p>
                      <ul className="mt-2 list-disc pr-4 text-right">
                        {templateMerge.additions.map((item) => (
                          <li key={`${item.sectionId}:${item.groupId}`}>
                            {item.sectionAdded ? `قسم ${item.sectionLabel} — ` : `${item.sectionLabel} — `}
                            {item.groupLabel}
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p>الكتالوج محدَّث</p>
                  )}
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2 sm:justify-start">
              <AlertDialogCancel>إغلاق</AlertDialogCancel>
              {templateMerge?.kind === "confirm" && (
                <AlertDialogAction onClick={applyTemplateMerge}>إضافة إلى المحرر</AlertDialogAction>
              )}
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog open={confirmCreate} onOpenChange={setConfirmCreate}>
          <AlertDialogContent dir="rtl">
            <AlertDialogHeader>
              <AlertDialogTitle>إنشاء الكتالوج من القالب الافتراضي؟</AlertDialogTitle>
              <AlertDialogDescription>
                لا يوجد كتالوج محفوظ على الخادم. سيتم إنشاء الكتالوج من القالب الافتراضي وحفظه الآن.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2 sm:justify-start">
              <AlertDialogCancel>إلغاء</AlertDialogCancel>
              <AlertDialogAction onClick={createFromTemplate}>
                إنشاء الكتالوج
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog open={confirmReload} onOpenChange={setConfirmReload}>
          <AlertDialogContent dir="rtl">
            <AlertDialogHeader>
              <AlertDialogTitle>تحميل أحدث نسخة؟</AlertDialogTitle>
              <AlertDialogDescription>
                ستُفقد التعديلات المحلية غير المحفوظة، وتُستبدل بنسخة الكتالوج المحفوظة على الخادم.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2 sm:justify-start">
              <AlertDialogCancel>إلغاء</AlertDialogCancel>
              <AlertDialogAction onClick={() => void reloadLatest()}>
                تحميل أحدث نسخة
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </AdminLayout>
  );
}
