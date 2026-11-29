import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { SkeletonList } from "./components/Skeleton";
import { AuthProvider, useAuth } from "./features/auth/AuthContext";
import { ForcePasswordChange } from "./features/auth/ForcePasswordChange";
import { LoginPage } from "./features/auth/LoginPage";
import { RegisterPage } from "./features/auth/RegisterPage";
import { VerifyPage } from "./features/verify/VerifyPage";
import { useLanguage } from "./lib/i18n";
import { LandingPage } from "./pages/LandingPage";

/**
 * Route code-splitting: the shell (landing, auth, verify) stays small
 * and each heavy feature loads on demand. See the Phase 6 report for
 * the measured per-chunk gzipped sizes from `pnpm build`.
 */
const FocusPage = lazy(() =>
  import("./features/focus/FocusPage").then((m) => ({ default: m.FocusPage })),
);
const GpaPage = lazy(() => import("./features/gpa/GpaPage").then((m) => ({ default: m.GpaPage })));
const AnnouncementsPage = lazy(() =>
  import("./features/announcements/AnnouncementsPage").then((m) => ({
    default: m.AnnouncementsPage,
  })),
);
const FlashcardsPage = lazy(() =>
  import("./features/flashcards/FlashcardsPage").then((m) => ({ default: m.FlashcardsPage })),
);
const QuizzesPage = lazy(() =>
  import("./features/quiz/QuizzesPage").then((m) => ({ default: m.QuizzesPage })),
);
const QuizReviewPage = lazy(() =>
  import("./features/quiz/QuizReviewPage").then((m) => ({ default: m.QuizReviewPage })),
);
const QuizTakePage = lazy(() =>
  import("./features/quiz/QuizTakePage").then((m) => ({ default: m.QuizTakePage })),
);
const RoomsPage = lazy(() =>
  import("./features/rooms/RoomsPage").then((m) => ({ default: m.RoomsPage })),
);
const RoomPage = lazy(() =>
  import("./features/rooms/RoomPage").then((m) => ({ default: m.RoomPage })),
);
const GamesPage = lazy(() =>
  import("./features/games/GamesPage").then((m) => ({ default: m.GamesPage })),
);
const AcceptInvitePage = lazy(() =>
  import("./features/admin/AcceptInvitePage").then((m) => ({ default: m.AcceptInvitePage })),
);
const AdminPage = lazy(() => import("./pages/AdminPage").then((m) => ({ default: m.AdminPage })));
const AboutPage = lazy(() => import("./pages/AboutPage").then((m) => ({ default: m.AboutPage })));

function RouteFallback() {
  const { t } = useLanguage();
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10">
      <SkeletonList rows={4} label={t("common.loading")} />
    </div>
  );
}

function NotFound() {
  const { t } = useLanguage();
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 text-center">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
        {t("notFound.title")}
      </h1>
      <p className="mt-2 text-slate-600 dark:text-slate-300">{t("notFound.text")}</p>
    </div>
  );
}

export function App() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const location = useLocation();

  // Forced password change (Phase 1 gap, closed in Phase 6): a user
  // whose account has mustChangePassword=true cannot use the app until
  // they set a new password. Public certificate verification stays
  // available — it needs no login and must keep working.
  const mustChange = user?.mustChangePassword === true;
  const isPublicVerify = location.pathname.startsWith("/verify/");
  const blocked = mustChange && !isPublicVerify;

  return (
    <div className="flex min-h-screen flex-col bg-[#eef0f4] text-[#1c2434] dark:bg-slate-950 dark:text-slate-100">
      <a href="#main-content" className="skip-link">
        {t("common.skipToContent")}
      </a>
      <Header />
      <main id="main-content" className="flex-1" tabIndex={-1}>
        {blocked ? (
          <ForcePasswordChange forced />
        ) : (
          // Keyed wrapper: the route transition (fade + 6px rise,
          // transform/opacity only) re-runs on every navigation.
          <div key={location.pathname} className="page-enter">
            <Suspense fallback={<RouteFallback />}>
              <Routes location={location}>
                <Route path="/" element={<LandingPage />} />
                <Route path="/verify/:token" element={<VerifyPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/accept-invite" element={<AcceptInvitePage />} />
                <Route path="/focus" element={<FocusPage />} />
                <Route path="/gpa" element={<GpaPage />} />
                <Route path="/announcements" element={<AnnouncementsPage />} />
                <Route path="/flashcards" element={<FlashcardsPage />} />
                <Route path="/quizzes" element={<QuizzesPage />} />
                <Route path="/quizzes/:id/review" element={<QuizReviewPage />} />
                <Route path="/quizzes/:id/take" element={<QuizTakePage />} />
                <Route path="/rooms" element={<RoomsPage />} />
                <Route path="/rooms/:id" element={<RoomPage />} />
                <Route path="/games" element={<GamesPage />} />
                <Route path="/admin" element={<AdminPage />} />
                <Route path="/about" element={<AboutPage />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}

export function RootApp() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  );
}
