import { FormEvent, useEffect, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Eye, EyeOff, Lock, ShieldCheck, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { staffLandingPath, safeStaffNextPath } from "@/lib/staffDeskNav";
import { trpc } from "@/lib/trpc";

function arabicLoginError(message: string): string {
  if (!message) return "تعذر تسجيل الدخول. حاول مرة أخرى.";
  if (message.includes("8") || /at least 8/i.test(message)) {
    return "كلمة المرور يجب ألا تقل عن 8 أحرف.";
  }
  if (/[A-Za-z]/.test(message) && !/[\u0600-\u06FF]/.test(message)) {
    return "تعذر تسجيل الدخول. تحقق من اسم الدخول وكلمة المرور.";
  }
  return message;
}

export default function StaffLogin() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const next = safeStaffNextPath(new URLSearchParams(search).get("next"));
  const [loginName, setLoginName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const me = trpc.staffAuth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (!me.isSuccess || !me.data) return;
    const destination = staffLandingPath(me.data.roles, next);
    if (destination) navigate(destination);
  }, [me.isSuccess, me.data, next, navigate]);

  const logout = trpc.staffAuth.logout.useMutation({
    onSettled: () => {
      utils.staffAuth.me.reset();
    },
  });

  const login = trpc.staffAuth.login.useMutation({
    onSuccess: async () => {
      setPassword("");
      setError(null);
      await utils.staffAuth.me.invalidate();
    },
    onError: (err) => {
      setPassword("");
      setError(arabicLoginError(err.message));
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const name = loginName.trim();
    if (!name || !password) {
      setError("أدخل اسم الدخول وكلمة المرور");
      return;
    }
    if (password.length < 8) {
      setError("كلمة المرور يجب ألا تقل عن 8 أحرف.");
      return;
    }
    setError(null);
    login.mutate({ loginName: name, password });
  };

  if (me.isLoading || (me.isSuccess && staffLandingPath(me.data.roles, next))) {
    return (
      <div className="min-h-screen bg-stone-950 flex items-center justify-center p-4 text-stone-400 text-sm">
        جاري التحقق من الجلسة...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-950 flex items-center justify-center p-4" dir="rtl">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center mb-8">
          <div className="w-16 h-16 bg-amber-600 rounded-2xl flex items-center justify-center mb-4">
            <ShieldCheck className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-2xl font-bold text-white">دخول الموظفين</h1>
          <p className="text-stone-400 text-sm mt-1">سنديان للأبواب الخشبية</p>
        </div>

        {me.isSuccess && !staffLandingPath(me.data.roles, next) ? (
          <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 space-y-4 text-center">
            <p className="text-sm text-stone-300 leading-6">
              تم تسجيل الدخول باسم {me.data.name}، ولا يوجد مكتب متاح لهذا الدور.
            </p>
            <Button
              type="button"
              className="w-full bg-amber-600 hover:bg-amber-500 text-white font-semibold"
              disabled={logout.isPending}
              onClick={() => logout.mutate()}
            >
              {logout.isPending ? "جارٍ الخروج" : "خروج"}
            </Button>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="bg-stone-900 border border-stone-800 rounded-2xl p-6 space-y-4"
          >
            <div className="space-y-2">
              <Label htmlFor="staff-portal-login-name" className="text-stone-300">
                اسم الدخول
              </Label>
              <div className="relative">
                <User className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-500" />
                <Input
                  id="staff-portal-login-name"
                  value={loginName}
                  onChange={(event) => setLoginName(event.target.value)}
                  className="pr-10 bg-stone-800 border-stone-700 text-white placeholder:text-stone-500"
                  placeholder="اسم الدخول"
                  autoComplete="username"
                  dir="ltr"
                  autoFocus
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="staff-portal-password" className="text-stone-300">
                كلمة المرور
              </Label>
              <div className="relative">
                <Lock className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-500" />
                <Input
                  id="staff-portal-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="pr-10 pl-10 bg-stone-800 border-stone-700 text-white placeholder:text-stone-500 text-right"
                  placeholder="كلمة المرور"
                  autoComplete="current-password"
                  dir="ltr"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 hover:text-stone-300"
                  aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error ? <p className="text-sm text-red-400">{error}</p> : null}

            <Button
              type="submit"
              disabled={login.isPending}
              className="w-full bg-amber-600 hover:bg-amber-500 text-white font-semibold"
            >
              {login.isPending ? "جاري التحقق..." : "دخول"}
            </Button>
          </form>
        )}

        <Link
          href="/admin/login"
          className="mt-6 block text-center text-sm text-amber-500 hover:text-amber-400"
        >
          دخول الإدارة
        </Link>
      </div>
    </div>
  );
}
