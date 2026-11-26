/**
 * سجل التدقيق — قراءة فقط. لا تعديل ولا حذف.
 */
import { Fragment, useMemo, useState } from "react";
import AdminLayout from "@/components/admin/AdminLayout";
import PageHeader from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { staffRoleLabelAr } from "@/lib/staffRoles";
import { auditEventTypeOptions, auditFieldChanges } from "@shared/audit-log";

function dayStart(value: string): number | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? undefined : date.getTime();
}

function dayEnd(value: string): number | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T23:59:59.999`);
  return Number.isNaN(date.getTime()) ? undefined : date.getTime();
}

function formatWhen(value: number): string {
  return new Intl.DateTimeFormat("ar-SA", { dateStyle: "medium", timeStyle: "short" }).format(value);
}

export default function AdminAuditLog() {
  const eventOptions = useMemo(() => auditEventTypeOptions(), []);
  const [page, setPage] = useState(1);
  const [orderNumber, setOrderNumber] = useState("");
  const [eventType, setEventType] = useState("");
  const [actor, setActor] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);

  const query = trpc.audit.list.useQuery({
    page,
    canonicalNumber: orderNumber.trim() || undefined,
    eventType: eventType.trim() || undefined,
    actor: actor.trim() || undefined,
    from: dayStart(fromDate),
    to: dayEnd(toDate),
  });

  const total = query.data?.total ?? 0;
  const pageSize = query.data?.pageSize ?? 50;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  const resetPage = () => setPage(1);

  return (
    <AdminLayout title="سجل التدقيق" subtitle="قراءة أحداث النظام. لا يمكن تعديلها أو حذفها من هذه الشاشة.">
      <div className="space-y-4 text-right" dir="rtl">
        <PageHeader title="سجل التدقيق" description="الأحدث أولاً. خمسون حدثاً في كل صفحة." />

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3 bg-white border border-slate-200 rounded-xl p-4">
          <label className="space-y-1 text-xs font-semibold text-slate-700">
            رقم الطلب
            <Input
              value={orderNumber}
              onChange={(event) => {
                setOrderNumber(event.target.value);
                resetPage();
              }}
              placeholder="SD-2026-000001"
              dir="ltr"
            />
          </label>
          <label className="space-y-1 text-xs font-semibold text-slate-700">
            نوع الحدث
            <select
              value={eventType}
              onChange={(event) => {
                setEventType(event.target.value);
                resetPage();
              }}
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-sm"
            >
              <option value="">الكل</option>
              {eventOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs font-semibold text-slate-700">
            من تاريخ
            <Input
              type="date"
              value={fromDate}
              onChange={(event) => {
                setFromDate(event.target.value);
                resetPage();
              }}
            />
          </label>
          <label className="space-y-1 text-xs font-semibold text-slate-700">
            إلى تاريخ
            <Input
              type="date"
              value={toDate}
              onChange={(event) => {
                setToDate(event.target.value);
                resetPage();
              }}
            />
          </label>
          <label className="space-y-1 text-xs font-semibold text-slate-700">
            الموظف
            <Input
              value={actor}
              onChange={(event) => {
                setActor(event.target.value);
                resetPage();
              }}
              placeholder="الاسم أو اسم الدخول"
            />
          </label>
        </div>

        {query.isLoading && <p className="text-sm text-slate-500">جارٍ تحميل السجل...</p>}
        {query.isError && <p className="text-sm text-red-700">{query.error.message}</p>}

        {query.data && (
          <>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">الوقت</th>
                    <th className="px-3 py-2 font-semibold">الموظف</th>
                    <th className="px-3 py-2 font-semibold">الدور</th>
                    <th className="px-3 py-2 font-semibold">نوع الحدث</th>
                    <th className="px-3 py-2 font-semibold">رقم الطلب</th>
                  </tr>
                </thead>
                <tbody>
                  {query.data.rows.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-8 text-center text-slate-500">
                        لا توجد أحداث مطابقة
                      </td>
                    </tr>
                  )}
                  {query.data.rows.map((row) => {
                    const open = openId === row.id;
                    const changes = open ? auditFieldChanges(row.beforeJson, row.afterJson) : [];
                    return (
                      <Fragment key={row.id}>
                        <tr
                          className="border-t border-slate-100 cursor-pointer hover:bg-slate-50"
                          onClick={() => setOpenId(open ? null : row.id)}
                        >
                          <td className="px-3 py-2 whitespace-nowrap">{formatWhen(row.occurredAt)}</td>
                          <td className="px-3 py-2">{row.actorName}</td>
                          <td className="px-3 py-2">
                            {row.actorRoles.length > 0
                              ? row.actorRoles.map((role) => staffRoleLabelAr(role)).join("، ")
                              : "—"}
                          </td>
                          <td className="px-3 py-2">{row.eventLabel}</td>
                          <td className="px-3 py-2 font-mono" dir="ltr">
                            {row.canonicalNumber ?? "—"}
                          </td>
                        </tr>
                        {open && (
                          <tr className="bg-slate-50">
                            <td colSpan={5} className="px-3 py-3">
                              {changes.length === 0 ? (
                                <p className="text-xs text-slate-500">لا توجد حقول متغيرة</p>
                              ) : (
                                <table className="w-full text-xs">
                                  <thead>
                                    <tr className="text-slate-500">
                                      <th className="py-1 font-semibold">الحقل</th>
                                      <th className="py-1 font-semibold">قبل</th>
                                      <th className="py-1 font-semibold">بعد</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {changes.map((change) => (
                                      <tr key={change.field} className="border-t border-slate-200">
                                        <td className="py-1">{change.label}</td>
                                        <td className="py-1">{change.before}</td>
                                        <td className="py-1 font-semibold">{change.after}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between text-sm text-slate-600">
              <span>
                الصفحة {query.data.page} من {pageCount} — {total} حدث
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  السابق
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= pageCount}
                  onClick={() => setPage((current) => current + 1)}
                >
                  التالي
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </AdminLayout>
  );
}
