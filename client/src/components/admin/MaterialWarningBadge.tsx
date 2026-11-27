import { AlertTriangle } from "lucide-react";

/** Yellow, non-blocking notice: production may proceed but the warehouse has not issued materials yet. */
export const MATERIALS_NOT_RELEASED_LABEL = "المواد لم تُصرف بعد";

export default function MaterialWarningBadge({ label = MATERIALS_NOT_RELEASED_LABEL }: { label?: string }) {
  return (
    <span
      data-testid="material-warning-badge"
      className="inline-flex items-center gap-1 rounded-md border border-yellow-300 bg-yellow-100 px-2 py-0.5 text-[11px] font-bold text-yellow-900"
    >
      <AlertTriangle className="w-3.5 h-3.5" />
      {label}
    </span>
  );
}
