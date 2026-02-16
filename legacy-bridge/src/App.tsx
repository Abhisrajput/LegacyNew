import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { useAuthStore } from "@/store/useAuthStore";
import { useProjectStore } from "@/store/useProjectStore";
import Login from "@/pages/Login";
import ResetPassword from "@/pages/ResetPassword";
import Dashboard from "@/pages/Dashboard";
import AdminDashboard from "@/pages/AdminDashboard";
import ProjectView from "@/pages/ProjectView";
import ProjectSettings from "@/pages/ProjectSettings";
import AuditLog from "@/pages/AuditLog";
import ProjectOverview from "@/pages/ProjectOverview";
import CodeComparison from "@/pages/CodeComparison";
import NotFound from "./pages/NotFound";
import { useEffect } from "react";

const queryClient = new QueryClient();

const App = () => {
  const { user, signOut, initialize, loading, isPasswordRecovery } = useAuthStore();
  const { loadProjectsFromApi } = useProjectStore();

  useEffect(() => {
    initialize();
  }, [initialize]);

  useEffect(() => {
    if (loading || !user || isPasswordRecovery) return;
    void loadProjectsFromApi(user.role === 'admin' ? undefined : user.email);
  }, [loading, user?.id, user?.role, user?.email, isPasswordRecovery, loadProjectsFromApi]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  if (!user || isPasswordRecovery) {
    return (
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter>
            <Routes>
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="*" element={isPasswordRecovery ? <ResetPassword /> : <Login />} />
            </Routes>
          </BrowserRouter>
        </TooltipProvider>
      </QueryClientProvider>
    );
  }

  const isAdmin = user.role === 'admin';

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <AppLayout onLogout={signOut}>
            <Routes>
              <Route path="/" element={isAdmin ? <AdminDashboard /> : <Dashboard />} />
              <Route path="/project/:id" element={<ProjectOverview />} />
              <Route path="/project/:id/stages" element={<ProjectView />} />
              <Route path="/project/:id/settings" element={<ProjectSettings />} />
              <Route path="/project/:id/audit" element={<AuditLog />} />
              <Route path="/project/:id/compare" element={<CodeComparison />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </AppLayout>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
};

export default App;
