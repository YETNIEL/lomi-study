import { Navigate } from "react-router-dom";
import { useAuth } from "../features/auth/AuthContext";
import { useLanguage } from "../lib/i18n";
import { CertificateList } from "../features/admin/CertificateList";
import { InviteIssuerForm } from "../features/admin/InviteIssuerForm";
import { IssueForm } from "../features/admin/IssueForm";

export function AdminPage() {
  const { t } = useLanguage();
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-10" role="status">
        <p className="text-slate-600 dark:text-slate-300">{t("common.loading")}</p>
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (user.role !== "ADMIN") {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <div
          className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/30 p-6 text-center"
          role="alert"
        >
          <h1 className="text-xl font-bold text-red-900 dark:text-red-200">
            {t("auth.adminOnly")}
          </h1>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t("admin.title")}</h1>
      <div className="mt-6">
        <IssueForm />
        <InviteIssuerForm />
        <CertificateList />
      </div>
    </div>
  );
}
