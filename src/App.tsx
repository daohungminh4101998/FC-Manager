import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "./contexts/AuthContext";
import { TeamProvider } from "./contexts/TeamContext";
import { ToastProvider } from "./contexts/ToastContext";
import { ProtectedRoute } from "./components/auth/ProtectedRoute";
import { TeamScope } from "./components/auth/TeamScope";
import { AppLayout } from "./components/layout/AppLayout";
import { ToastContainer } from "./components/ui/ToastContainer";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { ChangePasswordPage } from "./pages/ChangePasswordPage";
import { IntroPage } from "./pages/IntroPage";
import { DashboardPage } from "./pages/DashboardPage";
import { PlayersPage } from "./pages/PlayersPage";
import { MatchesPage } from "./pages/MatchesPage";
import { AttendancePage } from "./pages/AttendancePage";
import { StatisticsPage } from "./pages/StatisticsPage";
import { PerformancePage } from "./pages/PerformancePage";
import { ContributionsPage } from "./pages/ContributionsPage";
import { ContributionDetailPage } from "./pages/ContributionDetailPage";
import { ChatPage } from "./pages/ChatPage";
import { LineUpPage } from "./pages/LineUpPage";
import { TeamsPage } from "./pages/TeamsPage";

function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <TeamProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/intro" element={<IntroPage />} />
              <Route path="/change-password" element={<ProtectedRoute requireAuth><ChangePasswordPage /></ProtectedRoute>} />
              <Route element={<ProtectedRoute requireAuth><AppLayout /></ProtectedRoute>}>
                <Route
                  path="/teams"
                  element={
                    <ProtectedRoute allowedRoles={['SuperAdmin']}>
                      <TeamsPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="/chat" element={<ChatPage />} />
                <Route element={<TeamScope />}>
                  <Route path="/" element={<DashboardPage />} />
                  <Route path="/players" element={<PlayersPage />} />
                  <Route path="/matches" element={<MatchesPage />} />
                  <Route path="/attendance" element={<AttendancePage />} />
                  <Route path="/statistics" element={<StatisticsPage />} />
                  <Route path="/lineup" element={<LineUpPage />} />
                  <Route
                    path="/performance"
                    element={
                      <ProtectedRoute allowedRoles={['SuperAdmin', 'Admin']}>
                        <PerformancePage />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="/contributions" element={<ContributionsPage />} />
                  <Route path="/contributions/:id" element={<ContributionDetailPage />} />
                </Route>
              </Route>
            </Routes>
          </BrowserRouter>
          <ToastContainer />
        </TeamProvider>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
