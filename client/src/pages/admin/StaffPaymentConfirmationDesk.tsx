/**
 * مكتب تأكيد الدفعات — admin only. Lists every recorded payment that the admin has not confirmed
 * yet. Confirming writes order_payment_confirmations (never order_payments) and an audit row; only
 * confirmed money counts as paid for release and advance decisions.
 */
import { useState } from "react";
import { toast } from "sonner";
import StaffLayout from "@/components/admin/StaffLayout";
import StaffRoleGate from "@/components/admin/StaffRoleGate";
import PageHeader from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMinorAsSar, formatReceivedAt } from "@/lib/staffOrderPayment";
import { commercialStatusLabelAr } from "@shared/status-labels";
import { trpc } from "@/lib/trpc";
import { CheckCircle2, RefreshCw } from "lucide-react";

function PendingList() {
  const utils = trpc.useUtils();
  const pending = trpc.advance.pendingConfirmations.useQuery(undefined, { refetchInterval: 20000 });
  const [notes, setNotes] = useState<Record<number, string>>({});
  const confirm = trpc.advance.confirmPayment.useMutation({
    onSuccess: (result) => {
      toast.success(
        result.replayed
          ? "الدفعة مؤكدة مسبقاً"
          : `تم تأكيد دفعة ${formatMinorAsSar(result.amountMinor)} ر.س للطلب ${result.canonicalNumber ?? ""}`
      );
      utils.advance.pendingConfirmations.invalidate();
      utils.advance.paymentDesk.invalidate();
      utils.orders.commercialDetails.invalidate();
    },
    onError: (error) => toast.error(error.message),
  });

  if (pending.isLoading) return <div className="py-12 text-center text-sm text-slate-400">جارٍ التحميل...</div>;
  const rows = pending.data?.rows ?? [];
  return (
    <div className="space-y-3 max-w-4xl">
      <div className="flex items-center justify-between">
        <span className="text-sm font-bold text-slate-700">دفعات بانتظار التأكيد ({rows.length})</span>
        <Button variant="outline" size="sm" onClick={() => pending.refetch()} className="gap-1 text-xs">
          <RefreshCw className={`w-3.5 h-3.5 ${pending.isFetching ? "animate-spin" : ""}`} />
          تحديث
        </Button>
      </div>
      {rows.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          لا توجد دفعات بانتظار التأكيد.
        </div>
      )}
      {rows.map((row) => (
        <div
          key={row.paymentId}
          data-testid={`pending-payment-${row.paymentId}`}
          className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
        >
          <div className="space-y-1 text-sm">
            <div className="font-mono font-bold text-slate-900">{row.canonicalNumber ?? `طلب #${row.orderId}`}</div>
            <div className="text-slate-700">{row.customerName}</div>
            <div className="text-xs text-slate-500">
              {commercialStatusLabelAr(row.commercialStatus)} — استُلمت {formatReceivedAt(row.receivedAt)}
              {row.reference ? ` — المرجع: ${row.reference}` : ""}
            </div>
          </div>
          <div className="flex flex-col gap-2 md:items-end">
            <div className="font-mono text-lg font-bold text-emerald-700">{formatMinorAsSar(row.amountMinor)} ر.س</div>
            <div className="flex items-center gap-2">
              <Input
                value={notes[row.paymentId] ?? ""}
                onChange={(event) => setNotes((prev) => ({ ...prev, [row.paymentId]: event.target.value }))}
                placeholder="ملاحظة (اختياري)"
                maxLength={500}
                className="h-8 text-xs w-48"
              />
              <Button
                size="sm"
                disabled={confirm.isPending}
                onClick={() => confirm.mutate({ paymentId: row.paymentId, note: notes[row.paymentId]?.trim() || undefined })}
                className="gap-1 bg-emerald-700 hover:bg-emerald-800 text-white text-xs"
              >
                <CheckCircle2 className="w-4 h-4" />
                تأكيد الاستلام
              </Button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function StaffPaymentConfirmationDesk() {
  return (
    <StaffLayout>
      <PageHeader
        title="تأكيد الدفعات"
        description="الدفعات التي سجّلها منسق المبيعات ولم تؤكدها الإدارة بعد. المبلغ لا يُحتسب مدفوعاً حتى يُؤكَّد."
      />
      <StaffRoleGate roles={["admin"]}>{() => <PendingList />}</StaffRoleGate>
    </StaffLayout>
  );
}
