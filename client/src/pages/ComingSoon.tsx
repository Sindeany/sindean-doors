import { Link } from "wouter";
import { useLanguage } from "@/contexts/LanguageContext";

export default function ComingSoon() {
  const { dir } = useLanguage();

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center bg-[#FAF8F5]"
      dir={dir}
    >
      <div className="text-center px-4">
        <h1 className="text-xl font-bold mb-4" style={{ color: "#2C4A3E" }}>
          هذه الخدمة غير متاحة حالياً
        </h1>
        <Link
          href="/"
          className="text-sm font-medium hover:underline"
          style={{ color: "#C4956A" }}
        >
          العودة إلى الصفحة الرئيسية
        </Link>
      </div>
    </div>
  );
}
