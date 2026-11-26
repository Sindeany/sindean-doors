import type { ReactNode } from "react";
import { Link } from "wouter";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function ShellSidebar({
  dir,
  collapsed,
  isRtl,
  collapseLabel,
  onToggleCollapsed,
  logo,
  footer,
  children,
}: {
  dir: string;
  collapsed: boolean;
  isRtl: boolean;
  collapseLabel: string;
  onToggleCollapsed: () => void;
  logo: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col h-full" dir={dir}>
      {logo}
      <nav className="flex-1 py-4 px-3 space-y-1 overflow-y-auto">{children}</nav>
      <div className="p-3 border-t border-white/10">
        {footer}
        <button
          onClick={onToggleCollapsed}
          className="hidden lg:flex w-full items-center justify-center gap-2 px-3 py-2 rounded-xl text-gray-500 hover:text-white hover:bg-white/5 transition-all text-xs"
        >
          {collapsed ? (
            isRtl ? (
              <ChevronLeft className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )
          ) : isRtl ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <ChevronLeft className="w-4 h-4" />
          )}
          {!collapsed && collapseLabel}
        </button>
      </div>
    </div>
  );
}

export function ShellNavGroup({
  label,
  collapsed,
  first,
}: {
  label: string;
  collapsed: boolean;
  first?: boolean;
}) {
  if (collapsed) {
    if (first) return null;
    return <div className="mx-2 my-2 border-t border-white/10" aria-hidden="true" />;
  }
  return (
    <div className={`px-3 pb-1 text-[11px] font-semibold text-gray-500 ${first ? "pt-1" : "pt-4"}`}>
      {label}
    </div>
  );
}

export function ShellNavLink({
  href,
  label,
  icon,
  active,
  collapsed,
  badge = 0,
  note,
  onClick,
}: {
  href: string;
  label: string;
  icon: ReactNode;
  active: boolean;
  collapsed: boolean;
  badge?: number;
  note?: string;
  onClick?: () => void;
}) {
  return (
    <Link
      href={href}
      title={note ? `${label} — ${note}` : undefined}
      className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all group relative ${
        active ? "text-white" : "text-gray-400 hover:text-white hover:bg-white/5"
      }`}
      style={active ? { background: "oklch(0.38 0.06 160 / 0.8)" } : {}}
      onClick={onClick}
    >
      <span
        className={`flex-shrink-0 transition-colors ${active ? "text-white" : "text-gray-500 group-hover:text-gray-300"}`}
      >
        {icon}
      </span>
      {!collapsed && !note && (
        <span className="text-sm font-medium flex-1 truncate">{label}</span>
      )}
      {!collapsed && note && (
        <span className="min-w-0 flex-1">
          <span className="text-sm font-medium truncate block">{label}</span>
          <span className="text-[10px] leading-4 text-amber-200/90 truncate block">{note}</span>
        </span>
      )}
      {!collapsed && badge > 0 && (
        <span
          className="text-xs font-bold px-1.5 py-0.5 rounded-full flex-shrink-0"
          style={{
            background: "oklch(0.68 0.10 60)",
            color: "oklch(0.15 0.03 160)",
          }}
        >
          {badge}
        </span>
      )}
      {collapsed && badge > 0 && (
        <span
          className="absolute top-1.5 end-1.5 w-2 h-2 rounded-full"
          style={{ background: "oklch(0.68 0.10 60)" }}
        />
      )}
    </Link>
  );
}
