import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";

import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource-variable/source-serif-4/opsz.css";
import "@fontsource-variable/source-serif-4/opsz-italic.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./styles/app.css";

import { Shell } from "./components/Shell";
import { TooltipProvider } from "./components/ui";

const DashboardPage = lazy(() => import("./features/dashboard/DashboardPage").then((m) => ({ default: m.DashboardPage })));
const BoardUpdatePage = lazy(() => import("./features/report/BoardUpdatePage").then((m) => ({ default: m.BoardUpdatePage })));
const StrategyPage = lazy(() => import("./features/strategy/StrategyPage").then((m) => ({ default: m.StrategyPage })));
const GoalsPage = lazy(() => import("./features/goals/GoalsPage").then((m) => ({ default: m.GoalsPage })));
const InitiativesPage = lazy(() => import("./features/initiatives/InitiativesPage").then((m) => ({ default: m.InitiativesPage })));
const RoadmapPage = lazy(() => import("./features/roadmap/RoadmapPage").then((m) => ({ default: m.RoadmapPage })));
const GanttPage = lazy(() => import("./features/gantt/GanttPage").then((m) => ({ default: m.GanttPage })));
const IdeasPage = lazy(() => import("./features/ideas/IdeasPage").then((m) => ({ default: m.IdeasPage })));
const BrainstormPage = lazy(() => import("./features/brainstorm/BrainstormPage").then((m) => ({ default: m.BrainstormPage })));
const PrioritizePage = lazy(() => import("./features/prioritize/PrioritizePage").then((m) => ({ default: m.PrioritizePage })));
const ResourcesPage = lazy(() => import("./features/resources/ResourcesPage").then((m) => ({ default: m.ResourcesPage })));
const AccountPage = lazy(() => import("./features/auth/AccountPage").then((m) => ({ default: m.AccountPage })));
const Auth = () => import("./features/auth/AuthPages");
const LoginPage = lazy(() => Auth().then((m) => ({ default: m.LoginPage })));
const SignupPage = lazy(() => Auth().then((m) => ({ default: m.SignupPage })));
const ForgotPasswordPage = lazy(() => Auth().then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => Auth().then((m) => ({ default: m.ResetPasswordPage })));
const InvitePage = lazy(() => Auth().then((m) => ({ default: m.InvitePage })));
const NewWorkspacePage = lazy(() => Auth().then((m) => ({ default: m.NewWorkspacePage })));
const LandingPage = lazy(() => import("./features/landing/LandingPage").then((m) => ({ default: m.LandingPage })));
const RequestAccessPage = lazy(() => import("./features/landing/RequestAccessPage").then((m) => ({ default: m.RequestAccessPage })));
const SettingsPage = lazy(() => import("./features/settings/SettingsPage").then((m) => ({ default: m.SettingsPage })));

const qc = new QueryClient({
  defaultOptions: { queries: { retry: (n, err: any) => n < 2 && !(err?.status >= 400 && err?.status < 500) } },
});

const router = createBrowserRouter([
  // Public pages (no workspace needed). Signed-out visitors to "/" also get the landing page (see Shell).
  { path: "welcome", element: <LandingPage /> },
  { path: "request-access", element: <RequestAccessPage /> },
  { path: "login", element: <LoginPage /> },
  { path: "signup", element: <SignupPage /> },
  { path: "forgot-password", element: <ForgotPasswordPage /> },
  { path: "reset-password", element: <ResetPasswordPage /> },
  { path: "invite/:id", element: <InvitePage /> },
  { path: "new-workspace", element: <NewWorkspacePage /> },
  {
    element: <Shell />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: "board-update", element: <BoardUpdatePage /> },
      { path: "strategy", element: <StrategyPage /> },
      { path: "goals", element: <GoalsPage /> },
      { path: "initiatives", element: <InitiativesPage /> },
      { path: "roadmap", element: <RoadmapPage /> },
      { path: "gantt", element: <GanttPage /> },
      { path: "ideas", element: <IdeasPage /> },
      { path: "brainstorm", element: <BrainstormPage /> },
      { path: "prioritize", element: <PrioritizePage /> },
      { path: "resources", element: <ResourcesPage /> },
      { path: "settings", element: <SettingsPage /> },
      { path: "account", element: <AccountPage /> },
      { path: "*", element: <DashboardPage /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <Suspense fallback={null}>
          <RouterProvider router={router} />
        </Suspense>
        <Toaster
          position="bottom-right"
          toastOptions={{
            style: {
              background: "var(--ink)",
              color: "var(--bg)",
              border: "none",
              borderRadius: 4,
              fontFamily: "var(--font-sans)",
              fontSize: 13,
            },
          }}
        />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
