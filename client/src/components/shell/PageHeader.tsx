import type { ReactNode } from "react";
import { Link } from "wouter";
import { ChevronRight } from "lucide-react";

export default function PageHeader({
  title,
  description,
  actions,
  backHref,
  onBack,
  backLabel,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  backHref?: string;
  onBack?: () => void;
  backLabel?: string;
}) {
  const backClass =
    "p-1.5 rounded-lg hover:bg-gray-100 transition-colors flex-shrink-0 inline-flex items-center gap-1 text-gray-500";

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between mb-6">
      <div className="flex items-start gap-2 min-w-0">
        {backHref ? (
          <Link href={backHref} className={backClass} aria-label={backLabel ?? "رجوع"}>
            <ChevronRight className="w-4 h-4" />
            {backLabel ? <span className="text-sm">{backLabel}</span> : null}
          </Link>
        ) : onBack ? (
          <button type="button" onClick={onBack} className={backClass}>
            <ChevronRight className="w-4 h-4" />
            {backLabel ? <span className="text-sm">{backLabel}</span> : null}
          </button>
        ) : null}
        <div className="min-w-0">
          <h1
            className="font-bold text-gray-900 text-lg"
            style={{ fontFamily: "DM Serif Display, serif" }}
          >
            {title}
          </h1>
          {description ? <div className="text-sm text-gray-500 mt-1">{description}</div> : null}
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 flex-shrink-0">{actions}</div> : null}
    </div>
  );
}
