/**
 * Staff payment desk for sales coordinators.
 *
 * Two separate financial commands, both through existing procedures:
 *   advance.setAcceptedTotal  one-time contractual total
 *   advance.recordPayment     confirmed payment
 * advance.paymentDesk is a read-only snapshot. It is informational: the
 * server re-validates every mutation under the order lock.
 * The staff session (staffAuth.me) is the only authority here. This page
 * never uses the legacy admin shell or admin session.
 */
import { FormEvent, useRef, useState } from "react";
import StaffIdentityControl from "@/components/admin/StaffIdentityControl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { STAFF_IDENTITY_OPEN_EVENT } from "@/lib/staffIdentity";
import { staffRoleLabelAr } from "@/lib/staffRoles";
import {
  REFRESH_FAILED_AFTER_PAYMENT_WARNING,
  STALE_FINANCIALS_WARNING,
  UNCERTAIN_PAYMENT_MESSAGE,
  acceptedTotalSubmitBlock,
  classifyPaymentFailure,
  commercialStatusLabelAr,
  formatMinorAsSar,
  formatReceivedAt,
  minorExceeds,
  normalizeCanonicalInput,
  paymentDeskPageAccess,
  paymentSubmitBlock,
  updateOrderSessionMap,
  validateAcceptedTotalForm,
  validatePaymentForm,
  type OrderSessionState,
  type PaymentFormErrors,
  type PaymentOutcome,
  type TotalOutcome,
} from "@/lib/staffOrderPayment";
import { trpc } from "@/lib/trpc";

export default function StaffOrderPaymentDesk() {
  const meQuery = trpc.staffAuth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });
  const access = paymentDeskPageAccess({
    staff: meQuery.data,
    staffStatus: meQuery.isLoading ? "pending" : meQuery.isSuccess ? "success" : "error",
    legacyAdminSession: false,
    customerSession: false,
  });

  const [lookupInput, setLookupInput] = useState("");
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookup, setLookup] = useState<string | null>(null);
  const [deskBusy, setDeskBusy] = useState(false);
  const [orderSessions, setOrderSessions] = useState<Record<string, OrderSessionState>>({});

  const onLookup = (event: FormEvent) => {
    event.preventDefault();
    if (access !== "allowed") return;
    if (deskBusy) return;
    const normalized = normalizeCanonicalInput(lookupInput);
    if (!normalized.ok) {
      setLookupError(normalized.message);
      return;
    }
    setLookupError(null);
    setLookup(normalized.value);
  };

  return (
    <div className="min-h-screen" style={{ background: "#F8F9FA" }} dir="rtl">
      <header className="border-b border-gray-200 bg-white">
        <div className="max-w-3xl mx-auto px-4 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-gray-900">مكتب الدفعات</h1>
            <p className="text-sm text-gray-500 leading-6">
              تحديد الإجمالي التعاقدي مرة واحدة وتسجيل الدفعات المؤكدة بعد الاعتماد التجاري.
            </p>
          </div>
          <StaffIdentityControl />
        </div>
      </header>

      <div className="max-w-3xl mx-auto px-4 py-6 space-y-4">
        {access === "loading" && (
          <p className="text-sm text-gray-500">جاري التحقق من هوية الموظف...</p>
        )}

        {access === "needs_staff_identity" && (
          <div
            className="rounded-xl border border-amber-200 bg-amber-50/80 p-6 space-y-3"
            data-testid="payment-desk-access"
          >
            <h2 className="text-lg font-semibold text-gray-900">يلزم تسجيل هوية الموظف</h2>
            <p className="text-sm text-gray-600 leading-6">
              هذه الصفحة تقرأ جلسة الموظف فقط. جلسة المدير أو حساب العميل لا يفتحانها.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => window.dispatchEvent(new Event(STAFF_IDENTITY_OPEN_EVENT))}
            >
              فتح لوحة هوية الموظف
            </Button>
          </div>
        )}

        {access === "forbidden" && (
          <div
            className="rounded-xl border border-red-200 bg-red-50/70 p-6 space-y-2"
            data-testid="payment-desk-access"
          >
            <h2 className="text-lg font-semibold text-red-900">لا يمكن استخدام مكتب الدفعات بهذا الدور</h2>
            <p className="text-sm text-red-800 leading-6">
              الصفحة متاحة لمنسق المبيعات فقط. دور المدير أو مندوب المبيعات وحده لا يكفي.
            </p>
            {meQuery.data?.roles?.length ? (
              <p className="text-xs text-red-800">
                أدوار هذه الجلسة: {meQuery.data.roles.map((role) => staffRoleLabelAr(role)).join("، ")}
              </p>
            ) : null}
          </div>
        )}

        {access === "allowed" && (
          <>
            <form
              className="rounded-xl border border-gray-200 bg-white p-4 space-y-3"
              onSubmit={onLookup}
              noValidate
              data-testid="payment-desk-lookup"
            >
              <label className="block text-sm font-medium text-gray-900" htmlFor="payment-desk-canonical">
                الرقم المرجعي للطلب
              </label>
              <div className="flex gap-2">
                <Input
                  id="payment-desk-canonical"
                  value={lookupInput}
                  onChange={(event) => setLookupInput(event.target.value)}
                  dir="ltr"
                  placeholder="SD-2026-000123"
                  maxLength={32}
                  autoComplete="off"
                  disabled={deskBusy}
                />
                <Button type="submit" disabled={deskBusy || access !== "allowed"} aria-busy={deskBusy}>
                  {deskBusy ? "جاري المعالجة..." : "بحث"}
                </Button>
              </div>
              {deskBusy && (
                <p className="text-xs text-amber-800" role="status" data-testid="payment-desk-busy-warning">
                  جاري تنفيذ العملية المالية وتحديث السجل. لا يمكن تغيير الطلب حتى تكتمل العملية.
                </p>
              )}
              {lookupError && (
                <p className="text-xs text-red-600" role="alert" data-testid="payment-desk-lookup-error">
                  {lookupError}
                </p>
              )}
            </form>

            {lookup && <OrderPaymentDesk
              key={lookup}
              canonicalNumber={lookup}
              sessionState={orderSessions[lookup]}
              onSessionStateChange={(patch) =>
                setOrderSessions((prev) => updateOrderSessionMap(prev, lookup, patch))
              }
              onBusyChange={setDeskBusy}
            />}
          </>
        )}
      </div>
    </div>
  );
}

function OrderPaymentDesk({
  canonicalNumber,
  sessionState,
  onSessionStateChange,
  onBusyChange,
}: {
  canonicalNumber: string;
  sessionState?: OrderSessionState;
  onSessionStateChange?: (patch: Partial<OrderSessionState>) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const utils = trpc.useUtils();
  const deskQuery = trpc.advance.paymentDesk.useQuery(
    { canonicalNumber },
    { retry: false, refetchOnWindowFocus: false }
  );
  const desk = deskQuery.data;

  const refreshDesk = () => utils.advance.paymentDesk.invalidate({ canonicalNumber });

  // Payment state
  const paymentBusy = useRef(false);
  const [paymentForm, setPaymentForm] = useState({ amount: "", reference: "" });
  const [paymentErrors, setPaymentErrors] = useState<PaymentFormErrors>({});
  const [paymentOutcome, setPaymentOutcome] = useState<PaymentOutcome | null>(
    sessionState?.paymentOutcome ?? null
  );
  const [uncertain, setUncertain] = useState(sessionState?.uncertain ?? false);
  const [refreshFailed, setRefreshFailed] = useState(sessionState?.refreshFailed ?? false);
  const [refreshingHistory, setRefreshingHistory] = useState(false);

  const recordPayment = trpc.advance.recordPayment.useMutation({
    // A payment is never replayed automatically. Staff decide after reading the history.
    retry: false,
    onSuccess: async (result) => {
      const outcome: PaymentOutcome = {
        kind: "success",
        paymentId: result.paymentId,
        amountMinor: result.amountMinor,
        canonicalNumber: result.canonicalNumber,
      };
      setPaymentOutcome(outcome);
      setPaymentForm({ amount: "", reference: "" });
      setPaymentErrors({});
      setUncertain(false);
      onSessionStateChange?.({
        paymentOutcome: outcome,
        uncertain: false,
      });
      try {
        await refreshDesk();
        setRefreshFailed(false);
        onSessionStateChange?.({ refreshFailed: false });
      } catch {
        setRefreshFailed(true);
        onSessionStateChange?.({ refreshFailed: true });
      } finally {
        onBusyChange?.(false);
      }
    },
    onError: async (error) => {
      if (classifyPaymentFailure(error) === "uncertain") {
        setUncertain(true);
        setPaymentOutcome({ kind: "uncertain" });
        onSessionStateChange?.({
          uncertain: true,
          paymentOutcome: { kind: "uncertain" },
        });
        onBusyChange?.(false);
        return;
      }
      const outcome: PaymentOutcome = { kind: "rejected", message: error.message };
      setPaymentOutcome(outcome);
      onSessionStateChange?.({ paymentOutcome: outcome });
      try {
        await refreshDesk();
      } catch {
        setRefreshFailed(true);
        onSessionStateChange?.({ refreshFailed: true });
      } finally {
        onBusyChange?.(false);
      }
    },
    onSettled: () => {
      paymentBusy.current = false;
      onBusyChange?.(false);
    },
  });

  // Accepted-total state
  const totalBusy = useRef(false);
  const [totalInput, setTotalInput] = useState("");
  const [totalError, setTotalError] = useState<string | null>(null);
  const [pendingTotalMinor, setPendingTotalMinor] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [totalOutcome, setTotalOutcome] = useState<TotalOutcome | null>(
    sessionState?.totalOutcome ?? null
  );

  const setAcceptedTotal = trpc.advance.setAcceptedTotal.useMutation({
    retry: false,
    onSuccess: async (result) => {
      const outcome: TotalOutcome = {
        kind: "success",
        amountMinor: result.acceptedTotalMinor,
        applied: result.applied,
        canonicalNumber: result.canonicalNumber,
      };
      setTotalOutcome(outcome);
      onSessionStateChange?.({ totalOutcome: outcome });
      setPendingTotalMinor(null);
      setAcknowledged(false);
      setTotalInput("");
      try {
        await refreshDesk();
        setRefreshFailed(false);
        onSessionStateChange?.({ refreshFailed: false });
      } catch {
        setRefreshFailed(true);
        onSessionStateChange?.({ refreshFailed: true });
      } finally {
        onBusyChange?.(false);
      }
    },
    onError: async (error) => {
      const outcome: TotalOutcome = {
        kind: "error",
        message: error.message,
        uncertain: classifyPaymentFailure(error) === "uncertain",
      };
      setTotalOutcome(outcome);
      onSessionStateChange?.({ totalOutcome: outcome });
      setPendingTotalMinor(null);
      setAcknowledged(false);
      try {
        await refreshDesk();
      } catch {
        setRefreshFailed(true);
        onSessionStateChange?.({ refreshFailed: true });
      } finally {
        onBusyChange?.(false);
      }
    },
    onSettled: () => {
      totalBusy.current = false;
      onBusyChange?.(false);
    },
  });

  const onRefreshHistory = async () => {
    setRefreshingHistory(true);
    try {
      const result = await deskQuery.refetch();
      if (result.isSuccess) setUncertain(false);
      if (result.isSuccess) {
        setRefreshFailed(false);
        onSessionStateChange?.({ uncertain: false, refreshFailed: false });
      } else if (result.isError) {
        setRefreshFailed(true);
        onSessionStateChange?.({ refreshFailed: true });
      }
    } catch {
      setRefreshFailed(true);
      onSessionStateChange?.({ refreshFailed: true });
    } finally {
      setRefreshingHistory(false);
    }
  };

  const onSubmitPayment = (event: FormEvent) => {
    event.preventDefault();
    if (!desk || paymentBusy.current) return;
    const isUnverified = refreshFailed || (deskQuery.isError && Boolean(desk));
    const block = paymentSubmitBlock({
      pending: recordPayment.isPending,
      uncertain,
      canRecordPayment: desk.canRecordPayment,
      unverified: isUnverified,
    });
    if (block) return;
    const validated = validatePaymentForm(paymentForm);
    if (!validated.ok) {
      setPaymentErrors(validated.errors);
      return;
    }
    setPaymentErrors({});
    setPaymentOutcome(null);
    onSessionStateChange?.({ paymentOutcome: null });
    paymentBusy.current = true;
    onBusyChange?.(true);
    recordPayment.mutate({
      orderId: desk.orderId,
      amountMinor: validated.payload.amountMinor,
      reference: validated.payload.reference,
    });
  };

  const onReviewTotal = (event: FormEvent) => {
    event.preventDefault();
    if (!desk || !desk.canSetAcceptedTotal || setAcceptedTotal.isPending) return;
    const validated = validateAcceptedTotalForm(totalInput);
    if (!validated.ok) {
      setTotalError(validated.error);
      return;
    }
    setTotalError(null);
    setTotalOutcome(null);
    onSessionStateChange?.({ totalOutcome: null });
    setAcknowledged(false);
    setPendingTotalMinor(validated.amountMinor);
  };

  const onConfirmTotal = () => {
    if (!desk || pendingTotalMinor == null || totalBusy.current) return;
    const block = acceptedTotalSubmitBlock({
      pending: setAcceptedTotal.isPending,
      acknowledged,
      canSetAcceptedTotal: desk.canSetAcceptedTotal,
    });
    if (block) return;
    totalBusy.current = true;
    onBusyChange?.(true);
    setAcceptedTotal.mutate({ orderId: desk.orderId, acceptedTotalMinor: pendingTotalMinor });
  };

  if (!desk) {
    return (
      <div className="space-y-4" data-testid="payment-desk-order">
        {paymentOutcome?.kind === "success" && (
          <div
            className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 space-y-1"
            role="status"
            data-testid="payment-receipt-fallback"
          >
            <p className="text-sm font-semibold text-emerald-900">تم تسجيل الدفعة المؤكدة</p>
            <p className="text-sm text-emerald-900">
              رقم الدفعة <span dir="ltr">#{paymentOutcome.paymentId}</span> بمبلغ{" "}
              <span dir="ltr">
                {formatMinorAsSar(paymentOutcome.amountMinor)}
              </span>{" "}
              ر.س للطلب <span dir="ltr">{paymentOutcome.canonicalNumber}</span>
            </p>
          </div>
        )}
        {uncertain && (
          <div
            className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2"
            role="alert"
            data-testid="payment-uncertain"
          >
            <p className="text-sm text-amber-900">{UNCERTAIN_PAYMENT_MESSAGE}</p>
            <Button type="button" variant="outline" onClick={() => void onRefreshHistory()} disabled={refreshingHistory}>
              تحديث السجل ثم المتابعة
            </Button>
          </div>
        )}
        {deskQuery.isLoading ? (
          <p className="text-sm text-gray-500">جاري تحميل بيانات الطلب...</p>
        ) : (
          <div className="rounded-xl border border-red-200 bg-red-50/70 p-4 space-y-2" role="alert" data-testid="payment-desk-error">
            <p className="text-sm text-red-800">{deskQuery.error?.message ?? "تعذر تحميل بيانات الطلب."}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void onRefreshHistory()}
              disabled={refreshingHistory || deskQuery.isFetching}
            >
              إعادة المحاولة
            </Button>
          </div>
        )}
      </div>
    );
  }

  const isUnverified = refreshFailed || (deskQuery.isError && Boolean(desk));
  const paymentBlock = paymentSubmitBlock({
    pending: recordPayment.isPending,
    uncertain,
    canRecordPayment: desk.canRecordPayment,
    unverified: isUnverified,
  });
  const totalBlock = acceptedTotalSubmitBlock({
    pending: setAcceptedTotal.isPending,
    acknowledged,
    canSetAcceptedTotal: desk.canSetAcceptedTotal,
  });
  const recordedInHistory =
    paymentOutcome?.kind === "success" &&
    desk.payments.some((payment) => payment.id === paymentOutcome.paymentId);
  const belowPaid =
    pendingTotalMinor != null && minorExceeds(desk.minimumAcceptedTotalMinor ?? "0", pendingTotalMinor);

  return (
    <div className="space-y-4" data-testid="payment-desk-order">
      <section className="rounded-xl border border-gray-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-2xl font-semibold text-gray-900" dir="ltr" data-testid="payment-desk-canonical">
            {desk.canonicalNumber}
          </p>
          <span
            className="inline-flex items-center rounded-full bg-gray-100 px-3 py-1 text-sm text-gray-800"
            data-testid="payment-desk-status"
            data-status={desk.commercialStatus ?? "none"}
          >
            {commercialStatusLabelAr(desk.commercialStatus)}
          </span>
        </div>
        <p className="text-sm text-gray-700">
          العميل: <span data-testid="payment-desk-customer">{desk.customerName}</span>
        </p>
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
          <Amount label="الإجمالي التعاقدي" minor={desk.acceptedTotalMinor} testId="payment-desk-total" unverified={isUnverified} />
          <Amount label="المدفوع المؤكد" minor={desk.totalPaidMinor} testId="payment-desk-paid" unverified={isUnverified} />
          <Amount label="المتبقي" minor={desk.remainingMinor} testId="payment-desk-remaining" unverified={isUnverified} />
        </dl>
        {isUnverified && (
          <p className="text-xs text-amber-800" data-testid="payment-desk-stale-warning">
            {STALE_FINANCIALS_WARNING}
          </p>
        )}
        {desk.acceptedTotalMinor == null && !desk.canSetAcceptedTotal && (
          <p className="text-xs text-amber-800" data-testid="payment-desk-total-unavailable">
            لا يوجد إجمالي تعاقدي صالح لهذا الطلب.
          </p>
        )}
      </section>

      <section className="rounded-xl border border-gray-200 bg-white p-4 space-y-2" data-testid="payment-desk-history">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-gray-900">سجل الدفعات المؤكدة</h2>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void onRefreshHistory()}
            disabled={refreshingHistory || deskQuery.isFetching}
          >
            تحديث السجل
          </Button>
        </div>
        {desk.payments.length === 0 ? (
          <p className="text-sm text-gray-500">لا توجد دفعات مؤكدة بعد.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-gray-500">
                <th className="text-right font-medium py-1">رقم الدفعة</th>
                <th className="text-right font-medium py-1">المبلغ (ر.س)</th>
                <th className="text-right font-medium py-1">المرجع</th>
                <th className="text-right font-medium py-1">وقت الاستلام</th>
              </tr>
            </thead>
            <tbody>
              {desk.payments.map((payment) => (
                <tr key={payment.id} className="border-t border-gray-100" data-testid="payment-desk-history-row">
                  <td className="py-1" dir="ltr">
                    #{payment.id}
                  </td>
                  <td className="py-1" dir="ltr">
                    {formatMinorAsSar(payment.amountMinor)}
                  </td>
                  <td className="py-1" dir="ltr">
                    {payment.reference ?? "—"}
                  </td>
                  <td className="py-1" dir="ltr">
                    {formatReceivedAt(payment.receivedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {desk.paymentsTruncated && (
          <p className="text-xs text-gray-500">
            عُرضت أحدث الدفعات فقط. الإجماليات أعلاه تشمل كل الدفعات المؤكدة.
          </p>
        )}
      </section>

      {totalOutcome?.kind === "success" && (
        <div
          className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 space-y-1"
          role="status"
          data-testid="accepted-total-success"
        >
          <p className="text-sm font-semibold text-emerald-900">
            {totalOutcome.applied ? "تم حفظ الإجمالي التعاقدي" : "الإجمالي التعاقدي محفوظ مسبقاً بالقيمة نفسها"}
          </p>
          <p className="text-sm text-emerald-900">
            القيمة المحفوظة (من الخادم):{" "}
            <span dir="ltr" data-testid="accepted-total-saved">
              {formatMinorAsSar(totalOutcome.amountMinor)}
            </span>{" "}
            ر.س للطلب <span dir="ltr">{totalOutcome.canonicalNumber}</span>
          </p>
        </div>
      )}

      {totalOutcome?.kind === "error" && (
        <div className="rounded-xl border border-red-200 bg-red-50/70 p-4" role="alert" data-testid="accepted-total-error">
          <p className="text-sm text-red-800">{totalOutcome.message}</p>
          {totalOutcome.uncertain && (
            <p className="text-xs text-red-800 mt-1">
              تعذر التأكد من النتيجة. راجع الإجمالي التعاقدي المعروض أعلاه بعد التحديث.
            </p>
          )}
        </div>
      )}

      {desk.canSetAcceptedTotal && (
        <section
          className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 space-y-3"
          data-testid="accepted-total-section"
        >
          <h2 className="text-sm font-semibold text-gray-900">تحديد الإجمالي التعاقدي (مرة واحدة)</h2>
          <p className="text-xs text-gray-600 leading-6">
            هذا الإجمالي هو أساس الدفعات المؤكدة. يُحدد قبل الاعتماد أو بعده، ولا يمكن تعديله بعد الحفظ.
          </p>
          {desk.minimumAcceptedTotalMinor && (
            <p className="text-xs text-gray-600" data-testid="accepted-total-minimum">
              يوجد دفعات مؤكدة سابقة بمجموع {formatMinorAsSar(desk.minimumAcceptedTotalMinor)} ر.س؛ يجب ألا يقل
              الإجمالي عنها.
            </p>
          )}

          {pendingTotalMinor == null ? (
            <form className="space-y-2" onSubmit={onReviewTotal} noValidate>
              <label className="block text-xs text-gray-700" htmlFor="accepted-total-input">
                الإجمالي التعاقدي (ر.س)
              </label>
              <div className="flex gap-2">
                <Input
                  id="accepted-total-input"
                  value={totalInput}
                  onChange={(event) => setTotalInput(event.target.value)}
                  dir="ltr"
                  inputMode="decimal"
                  placeholder="0.00"
                  autoComplete="off"
                />
                <Button type="submit" variant="outline" disabled={setAcceptedTotal.isPending}>
                  مراجعة
                </Button>
              </div>
              {totalError && (
                <p className="text-xs text-red-600" role="alert" data-testid="accepted-total-field-error">
                  {totalError}
                </p>
              )}
            </form>
          ) : (
            <div className="space-y-3" data-testid="accepted-total-confirm">
              <p className="text-sm text-gray-900">
                سيُحفظ الإجمالي التعاقدي{" "}
                <span className="font-semibold" dir="ltr" data-testid="accepted-total-pending">
                  {formatMinorAsSar(pendingTotalMinor)}
                </span>{" "}
                ر.س للطلب <span dir="ltr">{desk.canonicalNumber}</span>.
              </p>
              {belowPaid && (
                <p className="text-xs text-amber-800" role="alert">
                  القيمة أقل من مجموع الدفعات المؤكدة السابقة وسيرفضها الخادم.
                </p>
              )}
              <label className="flex items-start gap-2 text-sm text-gray-800">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(event) => setAcknowledged(event.target.checked)}
                  disabled={setAcceptedTotal.isPending}
                  data-testid="accepted-total-ack"
                />
                <span>أفهم أن هذه القيمة نهائية ولا يمكن تعديلها لاحقاً.</span>
              </label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  onClick={onConfirmTotal}
                  disabled={totalBlock !== null}
                  aria-busy={setAcceptedTotal.isPending}
                  data-testid="accepted-total-submit"
                >
                  {setAcceptedTotal.isPending ? "جاري الحفظ..." : "تأكيد وحفظ"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setPendingTotalMinor(null);
                    setAcknowledged(false);
                  }}
                  disabled={setAcceptedTotal.isPending}
                >
                  رجوع
                </Button>
              </div>
            </div>
          )}
        </section>
      )}

      {paymentOutcome?.kind === "success" && (
        <div
          className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 space-y-1"
          role="status"
          data-testid="payment-success"
        >
          <p className="text-sm font-semibold text-emerald-900">تم تسجيل الدفعة المؤكدة</p>
          <p className="text-sm text-emerald-900">
            رقم الدفعة <span dir="ltr" data-testid="payment-success-id">#{paymentOutcome.paymentId}</span> بمبلغ{" "}
            <span dir="ltr" data-testid="payment-success-amount">
              {formatMinorAsSar(paymentOutcome.amountMinor)}
            </span>{" "}
            ر.س للطلب <span dir="ltr">{paymentOutcome.canonicalNumber}</span>
          </p>
          <p className="text-xs text-emerald-900">
            {recordedInHistory
              ? "ظهرت الدفعة في سجل الدفعات بعد التحديث."
              : "جاري تحديث السجل والأرصدة من الخادم..."}
          </p>
        </div>
      )}

      {paymentOutcome?.kind === "rejected" && (
        <div className="rounded-xl border border-red-200 bg-red-50/70 p-4" role="alert" data-testid="payment-error">
          <p className="text-sm text-red-800">{paymentOutcome.message}</p>
        </div>
      )}

      {isUnverified && (
        <div
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2"
          role="alert"
          data-testid="payment-refresh-failed"
        >
          <p className="text-sm font-semibold text-amber-900">
            {paymentOutcome?.kind === "success"
              ? REFRESH_FAILED_AFTER_PAYMENT_WARNING
              : "تعذر تحديث بيانات الطلب وسجل المدفوعات من الخادم."}
          </p>
          <p className="text-xs text-amber-800">
            الأرصدة المعروضة قد تكون غير محدثة. يلزم تحديث السجل بنجاح قبل تسجيل أي دفعة جديدة.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void onRefreshHistory()}
            disabled={refreshingHistory || deskQuery.isFetching}
            data-testid="payment-refresh-retry"
          >
            {refreshingHistory ? "جاري إعادة المحاولة..." : "إعادة محاولة تحديث السجل"}
          </Button>
        </div>
      )}

      {uncertain && (
        <div
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2"
          role="alert"
          data-testid="payment-uncertain"
        >
          <p className="text-sm text-amber-900">{UNCERTAIN_PAYMENT_MESSAGE}</p>
          <Button type="button" variant="outline" onClick={() => void onRefreshHistory()} disabled={refreshingHistory}>
            تحديث السجل ثم المتابعة
          </Button>
        </div>
      )}

      {desk.canRecordPayment ? (
        <form
          className="rounded-xl border border-gray-200 bg-white p-4 space-y-3"
          onSubmit={onSubmitPayment}
          noValidate
          data-testid="payment-form"
        >
          <h2 className="text-sm font-semibold text-gray-900">تسجيل دفعة مؤكدة</h2>
          <div className="space-y-1">
            <label className="block text-xs text-gray-700" htmlFor="payment-amount">
              مبلغ الدفعة (ر.س)
            </label>
            <Input
              id="payment-amount"
              value={paymentForm.amount}
              onChange={(event) => setPaymentForm((prev) => ({ ...prev, amount: event.target.value }))}
              dir="ltr"
              inputMode="decimal"
              placeholder="0.00"
              autoComplete="off"
              disabled={recordPayment.isPending}
            />
            {paymentErrors.amount && (
              <p className="text-xs text-red-600" role="alert" data-testid="payment-amount-error">
                {paymentErrors.amount}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <label className="block text-xs text-gray-700" htmlFor="payment-reference">
              مرجع العملية (اختياري)
            </label>
            <Input
              id="payment-reference"
              value={paymentForm.reference}
              onChange={(event) => setPaymentForm((prev) => ({ ...prev, reference: event.target.value }))}
              dir="ltr"
              maxLength={128}
              autoComplete="off"
              disabled={recordPayment.isPending}
            />
            {paymentErrors.reference && (
              <p className="text-xs text-red-600" role="alert">
                {paymentErrors.reference}
              </p>
            )}
          </div>
          <p className="text-xs text-gray-500">
            الخادم يتحقق من الاعتماد والمتبقي عند الحفظ. المتبقي المعروض للاطلاع فقط.
          </p>
          {isUnverified && (
            <p className="text-xs text-amber-800" role="alert" data-testid="payment-submit-blocked-unverified">
              لا يمكن تسجيل دفعة إضافية حتى يتم تحديث السجل والتحقق من الأرصدة بنجاح.
            </p>
          )}
          <Button
            type="submit"
            disabled={paymentBlock !== null}
            aria-busy={recordPayment.isPending}
            data-testid="payment-submit"
          >
            {recordPayment.isPending ? "جاري تسجيل الدفعة..." : "تسجيل الدفعة"}
          </Button>
        </form>
      ) : (
        <div
          className="rounded-xl border border-gray-200 bg-white p-4 space-y-1"
          data-testid="payment-blocked"
        >
          <h2 className="text-sm font-semibold text-gray-900">تسجيل دفعة مؤكدة غير متاح</h2>
          <p className="text-sm text-gray-700 leading-6" data-testid="payment-blocked-reason">
            {desk.recordPaymentBlockReason ?? "لا يمكن تسجيل دفعة لهذا الطلب حالياً."}
          </p>
        </div>
      )}
    </div>
  );
}

function Amount({
  label,
  minor,
  testId,
  unverified,
}: {
  label: string;
  minor: string | null;
  testId: string;
  unverified?: boolean;
}) {
  return (
    <div className="rounded-lg bg-gray-50 px-3 py-2">
      <div className="flex items-center justify-between gap-1">
        <dt className="text-xs text-gray-500">{label}</dt>
        {unverified && (
          <span
            className="inline-flex items-center text-[10px] font-medium text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded"
            data-testid={`${testId}-unverified`}
          >
            غير مؤكد
          </span>
        )}
      </div>
      <dd className="text-base font-semibold text-gray-900" dir="ltr" data-testid={testId}>
        {formatMinorAsSar(minor)} <span className="text-xs font-normal text-gray-500">SAR</span>
      </dd>
    </div>
  );
}
