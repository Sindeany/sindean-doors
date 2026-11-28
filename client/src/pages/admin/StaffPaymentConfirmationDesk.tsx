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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { confirmPaymentPayload } from "@/lib/paymentConfirmation";
import { formatMinorAsSar, formatReceivedAt } from "@/lib/staffOrderPayment";
import { commercialStatusLabelAr } from "@shared/status-labels";
import { trpc } from "@/lib/trpc";
import { CheckCircle2, RefreshCw } from "lucide-react";

function PendingList() {
  const utils = trpc.useUtils();
  const pending = trpc.advance.pendingConfirmations.useQuery(undefined, { refetchInterval: 20000 });
  const [targetId, setTargetId] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const confirm = trpc.advance.confirmPayment.useMutation({
    onSuccess: (result) => {
      toast.success(
        result.replayed
          ? "الدفعة مؤكدة مسبقاً"
          : `تم تأكيد دفعة ${formatMinorAsSar(result.amountMinor)} ر.س للطلب ${result.canonicalNumber ?? ""}`
      );
      setTargetId(null);
      setNote("");
      utils.advance.pendingConfirmations.invalidate();
      utils.advance.paymentDesk.invalidate();
      utils.orders.commercialDetails.invalidate();
    },
    onError: (error) => toast.error(error.message),
  });

  if (pending.isLoading) return <div className="py-12 text-center text-sm text-slate-400">جارٍ التحميل...</div>;
  const rows = pending.data?.rows ?? [];
  const target = rows.find((row) => row.paymentId === targetId) ?? null;
  const orderLabel = target ? (target.canonicalNumber ?? `طلب #${target.orderId}`) : "";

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
            <Button
              size="sm"
              data-testid={`open-confirm-${row.paymentId}`}
              onClick={() => {
                setNote("");
                setTargetId(row.paymentId);
              }}
              className="gap-1 bg-emerald-700 hover:bg-emerald-800 text-white text-xs"
            >
              <CheckCircle2 className="w-4 h-4" />
              تأكيد الاستلام
            </Button>
          </div>
        </div>
      ))}

      <Dialog
        open={target != null}
        onOpenChange={(open) => {
          if (!open && !confirm.isPending) {
            setTargetId(null);
            setNote("");
          }
        }}
      >
        <DialogContent data-testid="confirm-payment-dialog" className="sm:max-w-md text-right" dir="rtl" showCloseButton={false}>
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>تأكيد استلام الدفعة</DialogTitle>
            <DialogDescription>لن يُحتسب المبلغ مدفوعاً إلا بعد هذا التأكيد.</DialogDescription>
          </DialogHeader>
          {target && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <span className="text-slate-500">الطلب</span>
                <span className="font-mono font-bold text-slate-900" data-testid="confirm-order">
                  {orderLabel}
                </span>
                <span className="text-slate-500">المبلغ</span>
                <span className="font-mono font-bold text-emerald-700" data-testid="confirm-amount">
                  {formatMinorAsSar(target.amountMinor)} ر.س
                </span>
                <span className="text-slate-500">المرجع</span>
                <span className="font-bold text-slate-900" data-testid="confirm-reference">
                  {target.reference?.trim() ? target.reference : "بدون مرجع"}
                </span>
              </div>
              <label className="block space-y-1" htmlFor="confirm-payment-note">
                <span className="text-xs font-bold text-slate-700">ملاحظة (اختياري)</span>
                <Input
                  id="confirm-payment-note"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="ملاحظة تُحفظ مع التأكيد"
                  maxLength={500}
                  className="h-9 text-sm"
                />
              </label>
            </div>
          )}
          <DialogFooter className="sm:justify-start gap-2">
            <Button
              data-testid="confirm-payment-submit"
              disabled={!target || confirm.isPending}
              onClick={() => {
                if (!target) return;
                confirm.mutate(confirmPaymentPayload(target.paymentId, note));
              }}
              className="gap-1 bg-emerald-700 hover:bg-emerald-800 text-white"
            >
              <CheckCircle2 className="w-4 h-4" />
              تأكيد الاستلام
            </Button>
            <Button
              variant="outline"
              disabled={confirm.isPending}
              onClick={() => {
                setTargetId(null);
                setNote("");
              }}
            >
              تراجع
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
