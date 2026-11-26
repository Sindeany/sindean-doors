import { AnimatePresence, motion } from "framer-motion";
import type { ReactNode } from "react";

/**
 * Visual frame shared by the admin shell and the staff shell:
 * desktop sidebar, mobile drawer, top bar slot, and scrollable content.
 */
export default function AppShell({
  dir,
  collapsed,
  mobileOpen,
  onMobileClose,
  renderSidebar,
  header,
  children,
  floating,
}: {
  dir: string;
  collapsed: boolean;
  mobileOpen: boolean;
  onMobileClose: () => void;
  renderSidebar: () => ReactNode;
  header: ReactNode;
  children: ReactNode;
  floating?: ReactNode;
}) {
  const isRtl = dir === "rtl";

  return (
    <div
      className="flex h-screen overflow-hidden"
      style={{ background: "#F8F9FA" }}
      dir={dir}
    >
      <motion.aside
        animate={{ width: collapsed ? 72 : 240 }}
        transition={{ duration: 0.2, ease: "easeInOut" }}
        className="hidden lg:flex flex-col flex-shrink-0 overflow-hidden"
        style={{ background: "oklch(0.18 0.03 160)" }}
      >
        {renderSidebar()}
      </motion.aside>

      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              className="fixed inset-0 z-40 bg-black/50 lg:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onMobileClose}
            />
            <motion.aside
              className="fixed inset-y-0 z-50 w-64 flex flex-col lg:hidden overflow-hidden"
              style={{
                background: "oklch(0.18 0.03 160)",
                [isRtl ? "right" : "left"]: 0,
              }}
              initial={{ x: isRtl ? 256 : -256 }}
              animate={{ x: 0 }}
              exit={{ x: isRtl ? 256 : -256 }}
              transition={{ duration: 0.25, ease: "easeInOut" }}
            >
              {renderSidebar()}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        {header}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6">{children}</main>
      </div>

      {floating}
    </div>
  );
}
