/**
 * قواعد المواد — admin staff page over the existing bomRules procedures (createDraft, updateDraft,
 * setRules, publish, createNextVersion) plus read-only list/get/preview. A published version is
 * read only; changes go into the next version. The server re-validates every rule.
 */
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import StaffLayout from "@/components/admin/StaffLayout";
import StaffRoleGate from "@/components/admin/StaffRoleGate";
import PageHeader from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { Eye, Layers, Plus, Save, Send, Trash2 } from "lucide-react";
import { BOM_RULE_KIND_LABELS, wastePercentToFraction, type RuleKind } from "@/lib/bomRules";

type DraftRule = {
  kind: RuleKind;
  inventoryItemId: number | null;
  quantity: string;
  dimensionKey: string;
  secondaryDimensionKey: string;
  selectionKey: string;
  selectionValue: string;
  appliesPer: "order" | "door";
  wastePercent: string;
  enabled: boolean;
};

function emptyRule(): DraftRule {
  return {
    kind: "fixed_per_door",
    inventoryItemId: null,
    quantity: "1",
    dimensionKey: "",
    secondaryDimensionKey: "",
    selectionKey: "",
    selectionValue: "",
    appliesPer: "door",
    wastePercent: "0",
    enabled: true,
  };
}

function fractionToPercent(numerator: number, denominator: number): string {
  if (!denominator) return "0";
  const value = (numerator / denominator) * 100;
  return String(Math.round(value * 100) / 100);
}

function toPayload(rule: DraftRule): Record<string, unknown> | string {
  if (rule.inventoryItemId == null) return "اختر المادة لكل قاعدة";
  const quantity = Number(rule.quantity);
  if (!Number.isInteger(quantity) || quantity <= 0) return "الكمية يجب أن تكون عدداً صحيحاً موجباً";
  const waste = wastePercentToFraction(rule.wastePercent);
  if (!waste) return "نسبة الهدر غير صالحة";
  const base = {
    kind: rule.kind,
    inventoryItemId: rule.inventoryItemId,
    quantity,
    enabled: rule.enabled,
    wasteNumerator: waste.numerator,
    wasteDenominator: waste.denominator,
  };
  if (rule.kind === "linear_dimension") return { ...base, dimensionKey: rule.dimensionKey.trim() };
  if (rule.kind === "area_dimensions") {
    return { ...base, dimensionKey: rule.dimensionKey.trim(), secondaryDimensionKey: rule.secondaryDimensionKey.trim() };
  }
  if (rule.kind === "when_selection") {
    return {
      ...base,
      selectionKey: rule.selectionKey.trim(),
      selectionValue: rule.selectionValue.trim(),
      appliesPer: rule.appliesPer,
    };
  }
  return base;
}

function RuleSetEditor({ ruleSetId, onChanged }: { ruleSetId: number; onChanged: (nextId?: number) => void }) {
  const utils = trpc.useUtils();
  const setQuery = trpc.bomRules.get.useQuery({ ruleSetId });
  const materialsQuery = trpc.bomRules.materials.useQuery();
  const ordersQuery = trpc.bomRules.previewOrders.useQuery();
  const [name, setName] = useState("");
  const [rules, setRules] = useState<DraftRule[]>([]);
  const [previewOrderId, setPreviewOrderId] = useState<number | null>(null);
  const [confirmPublish, setConfirmPublish] = useState(false);

  useEffect(() => {
    const data = setQuery.data;
    if (!data) return;
    setName(data.name);
    setRules(
      data.rules.map((rule) => ({
        kind: rule.kind as RuleKind,
        inventoryItemId: rule.inventoryItemId,
        quantity: String(rule.quantity),
        dimensionKey: rule.dimensionKey ?? "",
        secondaryDimensionKey: rule.secondaryDimensionKey ?? "",
        selectionKey: rule.selectionKey ?? "",
        selectionValue: rule.selectionValue ?? "",
        appliesPer: (rule.appliesPer as "order" | "door" | null) ?? "door",
        wastePercent: fractionToPercent(rule.wasteNumerator, rule.wasteDenominator),
        enabled: rule.enabled,
      }))
    );
  }, [setQuery.data]);

  const preview = trpc.bomRules.previewForOrder.useQuery(
    { ruleSetId, orderId: previewOrderId ?? 0 },
    { enabled: previewOrderId != null }
  );

  const refresh = () => {
    utils.bomRules.list.invalidate();
    utils.bomRules.get.invalidate({ ruleSetId });
    utils.bomRules.previewForOrder.invalidate();
  };
  const updateDraft = trpc.bomRules.updateDraft.useMutation({ onSuccess: refresh, onError: (e) => toast.error(e.message) });
  const setRulesMutation = trpc.bomRules.setRules.useMutation({
    onSuccess: () => {
      toast.success("تم حفظ قواعد المسودة");
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const publish = trpc.bomRules.publish.useMutation({
    onSuccess: () => {
      toast.success("تم نشر الإصدار؛ أصبح للقراءة فقط");
      setConfirmPublish(false);
      refresh();
      onChanged();
    },
    onError: (e) => toast.error(e.message),
  });
  const nextVersion = trpc.bomRules.createNextVersion.useMutation({
    onSuccess: (result) => {
      toast.success(`أُنشئ الإصدار ${result.version} كمسودة`);
      refresh();
      onChanged(result.ruleSetId);
    },
    onError: (e) => toast.error(e.message),
  });

  if (setQuery.isLoading || !setQuery.data) return <div className="p-6 text-sm text-slate-400">جارٍ التحميل...</div>;
  const set = setQuery.data;
  const readOnly = set.readOnly;
  const materials = materialsQuery.data?.items ?? [];

  const saveRules = () => {
    const payload: Record<string, unknown>[] = [];
    for (const rule of rules) {
      const result = toPayload(rule);
      if (typeof result === "string") {
        toast.error(result);
        return;
      }
      payload.push(result);
    }
    if (payload.length === 0) {
      toast.error("أضف قاعدة واحدة على الأقل");
      return;
    }
    if (name.trim() && name.trim() !== set.name) updateDraft.mutate({ ruleSetId, name: name.trim() });
    setRulesMutation.mutate({ ruleSetId, rules: payload as never });
  };

  const update = (index: number, patch: Partial<DraftRule>) =>
    setRules((current) => current.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)));

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="text-xs text-slate-500">الإصدار {set.version}</div>
          {readOnly ? (
            <div className="text-base font-bold text-slate-900">{set.name}</div>
          ) : (
            <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 text-sm w-72" />
          )}
          <span
            className={`inline-block text-[11px] font-bold rounded px-2 py-0.5 ${
              readOnly ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
            }`}
          >
            {readOnly ? "منشور — للقراءة فقط" : "مسودة"}
          </span>
        </div>
        <div className="flex gap-2">
          {readOnly ? (
            <Button size="sm" onClick={() => nextVersion.mutate({ ruleSetId })} disabled={nextVersion.isPending} className="gap-1">
              <Plus className="w-4 h-4" />
              إنشاء إصدار تالٍ
            </Button>
          ) : (
            <>
              <Button size="sm" variant="outline" onClick={saveRules} disabled={setRulesMutation.isPending} className="gap-1">
                <Save className="w-4 h-4" />
                حفظ المسودة
              </Button>
              <Button size="sm" onClick={() => setConfirmPublish(true)} className="gap-1 bg-emerald-700 hover:bg-emerald-800 text-white">
                <Send className="w-4 h-4" />
                نشر
              </Button>
            </>
          )}
        </div>
      </div>

      {confirmPublish && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 space-y-2" data-testid="publish-confirm">
          <p className="text-sm text-emerald-900">
            بعد النشر تصبح هذه النسخة للقراءة فقط، وتُستخدم للطلبات التي تُعتمد من الآن. احفظ المسودة أولاً إن غيّرت شيئاً.
          </p>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => publish.mutate({ ruleSetId })} disabled={publish.isPending} className="bg-emerald-700 text-white">
              تأكيد النشر
            </Button>
            <Button size="sm" variant="outline" onClick={() => setConfirmPublish(false)}>
              تراجع
            </Button>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="p-2 text-right">المادة</th>
              <th className="p-2 text-right">طريقة الحساب</th>
              <th className="p-2 text-right">الكمية</th>
              <th className="p-2 text-right">الشروط / الأبعاد</th>
              <th className="p-2 text-right">الهدر %</th>
              <th className="p-2 text-right">مفعّلة</th>
              {!readOnly && <th className="p-2" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rules.map((rule, index) => (
              <tr key={index}>
                <td className="p-2">
                  <select
                    disabled={readOnly}
                    value={rule.inventoryItemId ?? ""}
                    onChange={(e) => update(index, { inventoryItemId: e.target.value ? Number(e.target.value) : null })}
                    className="border rounded p-1 w-48"
                  >
                    <option value="">اختر المادة</option>
                    {materials.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.code} — {item.name} ({item.unit})
                      </option>
                    ))}
                  </select>
                </td>
                <td className="p-2">
                  <select
                    disabled={readOnly}
                    value={rule.kind}
                    onChange={(e) => update(index, { kind: e.target.value as RuleKind })}
                    className="border rounded p-1"
                  >
                    {Object.entries(BOM_RULE_KIND_LABELS).map(([kind, label]) => (
                      <option key={kind} value={kind}>
                        {label}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="p-2">
                  <Input disabled={readOnly} value={rule.quantity} onChange={(e) => update(index, { quantity: e.target.value })} className="h-7 w-20" dir="ltr" />
                </td>
                <td className="p-2 space-y-1">
                  {(rule.kind === "linear_dimension" || rule.kind === "area_dimensions") && (
                    <Input disabled={readOnly} placeholder="مفتاح البُعد مثل width" value={rule.dimensionKey} onChange={(e) => update(index, { dimensionKey: e.target.value })} className="h-7 w-40" dir="ltr" />
                  )}
                  {rule.kind === "area_dimensions" && (
                    <Input disabled={readOnly} placeholder="البُعد الثاني مثل door_leaf_height" value={rule.secondaryDimensionKey} onChange={(e) => update(index, { secondaryDimensionKey: e.target.value })} className="h-7 w-40" dir="ltr" />
                  )}
                  {rule.kind === "when_selection" && (
                    <div className="flex flex-wrap gap-1">
                      <Input disabled={readOnly} placeholder="مفتاح الخيار" value={rule.selectionKey} onChange={(e) => update(index, { selectionKey: e.target.value })} className="h-7 w-32" dir="ltr" />
                      <Input disabled={readOnly} placeholder="القيمة" value={rule.selectionValue} onChange={(e) => update(index, { selectionValue: e.target.value })} className="h-7 w-32" />
                      <select disabled={readOnly} value={rule.appliesPer} onChange={(e) => update(index, { appliesPer: e.target.value as "order" | "door" })} className="border rounded p-1">
                        <option value="door">لكل باب</option>
                        <option value="order">لكل طلب</option>
                      </select>
                    </div>
                  )}
                  {(rule.kind === "fixed_per_order" || rule.kind === "fixed_per_door") && <span className="text-slate-400">—</span>}
                </td>
                <td className="p-2">
                  <Input disabled={readOnly} value={rule.wastePercent} onChange={(e) => update(index, { wastePercent: e.target.value })} className="h-7 w-16" dir="ltr" />
                </td>
                <td className="p-2">
                  <input type="checkbox" disabled={readOnly} checked={rule.enabled} onChange={(e) => update(index, { enabled: e.target.checked })} />
                </td>
                {!readOnly && (
                  <td className="p-2">
                    <button type="button" onClick={() => setRules((current) => current.filter((_, i) => i !== index))} className="text-rose-600" aria-label="حذف القاعدة">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!readOnly && (
          <div className="p-2">
            <Button size="sm" variant="outline" onClick={() => setRules((current) => [...current, emptyRule()])} className="gap-1 text-xs">
              <Plus className="w-3.5 h-3.5" />
              إضافة قاعدة
            </Button>
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3" data-testid="bom-preview">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Eye className="w-4 h-4" />
          معاينة على طلب قائم (المحفوظ فقط)
        </div>
        <select
          value={previewOrderId ?? ""}
          onChange={(e) => setPreviewOrderId(e.target.value ? Number(e.target.value) : null)}
          className="border rounded p-1 text-xs w-full max-w-md"
        >
          <option value="">اختر طلباً</option>
          {(ordersQuery.data?.orders ?? []).map((order) => (
            <option key={order.id} value={order.id}>
              {order.canonicalNumber} — {order.customerName} — {order.productName} ({order.totalDoors ?? 1})
            </option>
          ))}
        </select>
        {preview.data && !preview.data.ok && <p className="text-xs text-rose-700">{preview.data.message}</p>}
        {preview.data && preview.data.ok && (
          <table className="w-full text-xs">
            <thead className="text-slate-500">
              <tr>
                <th className="text-right p-1">المادة</th>
                <th className="text-right p-1">الكمية المحسوبة</th>
              </tr>
            </thead>
            <tbody>
              {preview.data.lines.map((line) => (
                <tr key={line.ruleId} className="border-t border-slate-100">
                  <td className="p-1">
                    {line.itemCode} — {line.itemName}
                  </td>
                  <td className="p-1 font-mono">
                    {line.requiredQty} {line.unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function BomRulesWorkspace() {
  const list = trpc.bomRules.list.useQuery();
  const [selected, setSelected] = useState<number | null>(null);
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newProduct, setNewProduct] = useState("");
  const utils = trpc.useUtils();
  const createDraft = trpc.bomRules.createDraft.useMutation({
    onSuccess: (result) => {
      toast.success("أُنشئت مجموعة قواعد جديدة كمسودة");
      setNewCode("");
      setNewName("");
      setNewProduct("");
      utils.bomRules.list.invalidate();
      setSelected(result.ruleSetId);
    },
    onError: (e) => toast.error(e.message),
  });
  const lineages = list.data?.lineages ?? [];
  const firstId = useMemo(() => lineages[0]?.versions[0]?.id ?? null, [lineages]);
  const activeId = selected ?? firstId;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      <div className="lg:col-span-4 space-y-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
          <div className="text-xs font-bold text-slate-700">مجموعة قواعد جديدة</div>
          <Input placeholder="رمز السلالة (مثل WPC-STD)" value={newCode} onChange={(e) => setNewCode(e.target.value)} className="h-8 text-xs" dir="ltr" />
          <Input placeholder="الاسم" value={newName} onChange={(e) => setNewName(e.target.value)} className="h-8 text-xs" />
          <Input placeholder="معرّف المنتج (فارغ = كل المصنع)" value={newProduct} onChange={(e) => setNewProduct(e.target.value)} className="h-8 text-xs" dir="ltr" />
          <Button
            size="sm"
            disabled={!newCode.trim() || !newName.trim() || createDraft.isPending}
            onClick={() =>
              createDraft.mutate({ lineageCode: newCode.trim(), name: newName.trim(), productId: newProduct.trim() || null })
            }
            className="gap-1 text-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            إنشاء
          </Button>
        </div>
        {lineages.length === 0 && !list.isLoading && (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
            لا توجد مجموعات قواعد بعد.
          </div>
        )}
        {lineages.map((lineage) => (
          <div key={lineage.id} className="bg-white rounded-xl border border-slate-200 p-3 space-y-1">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Layers className="w-4 h-4" />
              <span dir="ltr">{lineage.lineageCode}</span>
            </div>
            <div className="text-[11px] text-slate-500">
              {lineage.scopeKind === "factory" ? "كل منتجات المصنع" : `منتج: ${lineage.productId}`}
            </div>
            {lineage.versions.map((version) => (
              <button
                type="button"
                key={version.id}
                onClick={() => setSelected(version.id)}
                className={`w-full text-right text-xs rounded px-2 py-1 flex justify-between ${
                  version.id === activeId ? "bg-blue-50 border border-blue-300" : "hover:bg-slate-50"
                }`}
              >
                <span>
                  الإصدار {version.version} — {version.name} ({version.ruleCount} قاعدة)
                </span>
                <span className={version.status === "published" ? "text-emerald-700" : "text-amber-700"}>
                  {version.status === "published" ? "منشور" : "مسودة"}
                </span>
              </button>
            ))}
          </div>
        ))}
      </div>
      <div className="lg:col-span-8">
        {activeId ? (
          <RuleSetEditor key={activeId} ruleSetId={activeId} onChanged={(nextId) => nextId && setSelected(nextId)} />
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-400">
            اختر إصداراً أو أنشئ مجموعة قواعد.
          </div>
        )}
      </div>
    </div>
  );
}

export default function StaffBomRulesPage() {
  return (
    <StaffLayout>
      <PageHeader
        title="قواعد المواد"
        description="ما تستهلكه الأبواب من المواد الخام. المسودة تُعدَّل وتُعايَن على طلب قائم ثم تُنشر؛ المنشور للقراءة فقط."
      />
      <StaffRoleGate roles={["admin"]}>{() => <BomRulesWorkspace />}</StaffRoleGate>
    </StaffLayout>
  );
}
