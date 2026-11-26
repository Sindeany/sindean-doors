// ============================================================
// OrderSpecificationPanel — عرض موحّد لمواصفات الطلب التجاري للقراءة فقط
// يعرض كل مقاس واختيار مخزّن كما هو مع تسميته من كتالوج الخيارات، دون أي قيمة افتراضية.
// يُستخدم في مكاتب الاعتماد والدفعات وصرف المواد حتى يرى الموظف ما يعتمده أو يجهّزه.
// ============================================================
import { useMemo } from "react";
import { AlertTriangle, FileText, Ruler, ShieldCheck } from "lucide-react";
import { trpc } from "@/lib/trpc";
import {
  catalogRequiredGaps,
  describeOrderSpecification,
  jsonRecord,
} from "@shared/order-specification";
import { arabicDoorCount } from "@/lib/arabicDoorCount";
import { catalogValueLabel } from "@/lib/catalogLabels";

export type SpecificationSource = "draft" | "review" | "approved" | "registered";

const SOURCE_LABEL: Record<SpecificationSource, string> = {
  draft: "مسودة — قابلة للتعديل قبل الاعتماد",
  review: "قيد المراجعة — لم تُعتمد بعد",
  approved: "معتمدة تجارياً — مصدر أوامر التشغيل",
  registered: "معتمدة ومسجّلة في هويات الأبواب — ثابتة للإنتاج",
};

export function specificationSourceFor(commercialStatus: string | null | undefined, materialState?: string | null): SpecificationSource {
  if (commercialStatus === "approved") {
    return materialState === "released" ? "registered" : "approved";
  }
  if (commercialStatus === "coordinator_review" || commercialStatus === "admin_review") return "review";
  return "draft";
}

export default function OrderSpecificationPanel({
  productName,
  totalDoors,
  selections,
  dimensions,
  notes,
  source,
  manufacturingProblems,
  legacyNotes,
  coverageGaps,
}: {
  productName?: string | null;
  totalDoors?: number | null;
  selections: unknown;
  dimensions: unknown;
  notes?: string | null;
  source: SpecificationSource;
  /** Server-computed: problems that make the order impossible to manufacture. */
  manufacturingProblems?: string[];
  /** Display-only notes, such as a frame color missing on an order approved before that field. */
  legacyNotes?: string[];
  /** Server-computed: selected components the approved BOM snapshot does not cover. */
  coverageGaps?: string[];
}) {
  const catalog = trpc.productOptions.get.useQuery(undefined, { retry: false, staleTime: 60_000 });
  const selectionRecord = useMemo(() => jsonRecord(selections), [selections]);
  const dimensionRecord = useMemo(() => jsonRecord(dimensions), [dimensions]);
  const rows = useMemo(
    () => describeOrderSpecification(catalog.data, selectionRecord, dimensionRecord),
    [catalog.data, selectionRecord, dimensionRecord]
  );
  const catalogGaps = useMemo(
    () => (catalog.data ? catalogRequiredGaps(catalog.data, selectionRecord, dimensionRecord) : []),
    [catalog.data, selectionRecord, dimensionRecord]
  );
  const malformed =
    (selections != null && selectionRecord === null) || (dimensions != null && dimensionRecord === null);
  const dimensionRows = rows.filter(row => row.kind === "dimension");
  const selectionRows = rows.filter(row => row.kind === "selection");
  const blocking = manufacturingProblems ?? [];
  const notesForDisplay = legacyNotes ?? [];
  const frameColorDisplay = (stored: string, display: string) => {
    if (stored !== "same_as_door") return display;
    const doorColor = selectionRecord?.color_choice;
    if (typeof doorColor !== "string" || doorColor.trim() === "") return display;
    const doorLabel = catalogValueLabel(catalog.data, doorColor.trim());
    return doorLabel ? `${display} (${doorLabel})` : display;
  };

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 text-right space-y-3" aria-label="مواصفات الطلب">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-gray-800">
          <FileText className="h-4 w-4 text-gray-500" />
          مواصفات الطلب
          {productName ? <span className="font-normal text-gray-600">· {productName}</span> : null}
          {typeof totalDoors === "number" ? <span className="font-normal text-gray-600">· {arabicDoorCount(totalDoors)}</span> : null}
        </h3>
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">{SOURCE_LABEL[source]}</span>
      </div>

      {malformed && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-800">
          تعذر قراءة مواصفات الطلب المخزنة. لا تُعرض قيم بديلة.
        </p>
      )}

      {blocking.length > 0 ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-800">
          <div className="mb-1 flex items-center gap-1 font-bold">
            <AlertTriangle className="h-3.5 w-3.5" /> مواصفات تصنيعية ناقصة — يمنع الخادم الاعتماد وإصدار أمر التشغيل
          </div>
          <ul className="list-disc pr-4">
            {blocking.map(problem => <li key={problem}>{problem}</li>)}
          </ul>
        </div>
      ) : manufacturingProblems ? (
        <p className="flex items-center gap-1 text-xs text-emerald-700">
          <ShieldCheck className="h-3.5 w-3.5" /> المواصفات التصنيعية الإلزامية (العرض، طول الدرفة، اللون، العدد) مكتملة.
        </p>
      ) : null}

      {notesForDisplay.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
          <ul className="list-disc pr-4">
            {notesForDisplay.map(note => <li key={note}>{note}</li>)}
          </ul>
        </div>
      )}

      {catalogGaps.length > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">
          خيارات مطلوبة في الكتالوج بلا إجابة: {catalogGaps.map(gap => gap.label).join("، ")}
        </p>
      )}

      {(coverageGaps ?? []).length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
          <div className="mb-1 font-bold">تغطية BOM ناقصة</div>
          <ul className="list-disc pr-4">
            {coverageGaps!.map(gap => <li key={gap}>{gap}</li>)}
          </ul>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <div className="mb-1 flex items-center gap-1 text-xs font-bold text-gray-600">
            <Ruler className="h-3.5 w-3.5" /> المقاسات
          </div>
          {dimensionRows.length === 0 ? (
            <p className="text-xs text-red-700">لا توجد مقاسات مخزنة في الطلب.</p>
          ) : (
            <dl className="space-y-1 text-sm">
              {dimensionRows.map(row => (
                <div key={row.key} className="flex justify-between gap-2">
                  <dt className="text-gray-600">{row.label}</dt>
                  <dd className="font-bold text-gray-900" dir="ltr">{row.display} {row.unit}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <div>
          <div className="mb-1 text-xs font-bold text-gray-600">الخيارات (اللون، الشكل، القفل، المفصلات...)</div>
          {selectionRows.length === 0 ? (
            <p className="text-xs text-red-700">لا توجد خيارات مخزنة في الطلب.</p>
          ) : (
            <dl className="space-y-1 text-sm">
              {selectionRows.map(row => (
                <div key={row.key} className="flex justify-between gap-2">
                  <dt className="text-gray-600">{row.label}</dt>
                  <dd className="font-bold text-gray-900" title={row.stored}>
                    {row.key === "frame_color" ? frameColorDisplay(row.stored, row.display) : row.display}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>

      {notes && notes.trim() !== "" && (
        <div>
          <div className="mb-1 text-xs font-bold text-gray-600">ملاحظات الطلب</div>
          <p className="whitespace-pre-wrap text-sm text-gray-800">{notes}</p>
        </div>
      )}
    </section>
  );
}
