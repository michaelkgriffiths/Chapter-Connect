import { Switch, Route, Redirect } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import Home from "@/pages/Home";
import Chapters from "@/pages/Chapters";
import ChapterDetail from "@/pages/ChapterDetail";
import DistrictDashboard from "@/pages/DistrictDashboard";
import Calendar from "@/pages/Calendar";
import Settings from "@/pages/Settings";
import ChapterManagement from "@/pages/ChapterManagement";
import Communications from "@/pages/Communications";
import Volunteers from "@/pages/Volunteers";
import VolunteerDetail from "@/pages/VolunteerDetail";
import VolunteerCommunications from "@/pages/VolunteerCommunications";
import DistrictLeadershipCommunications from "@/pages/DistrictLeadershipCommunications";
import VolunteerImport from "@/pages/VolunteerImport";
import FileRepository from "@/pages/FileRepository";
import VolunteerManagement from "@/pages/VolunteerManagement";
import ManageCommissions from "@/pages/ManageCommissions";
import JobBoard from "@/pages/JobBoard";
import TrainingMaterial from "@/pages/TrainingMaterial";
import AiAssistant from "@/pages/AiAssistant";
import AdminPage from "@/pages/AdminPage";
import Login from "@/pages/Login";
import PrivacyPolicy from "@/pages/PrivacyPolicy";
import AcceptableUse from "@/pages/AcceptableUse";
import TermsAndConditions from "@/pages/TermsAndConditions";
import PnmExchangePage from "@/pages/PnmExchangePage";
import Profile from "@/pages/Profile";
import MediaSubmissions from "@/pages/MediaSubmissions";
import { useAuth } from "@/hooks/use-auth";
import { DistrictProvider } from "@/contexts/DistrictContext";
import { ImpersonationBanner } from "@/components/ImpersonationBanner";
import { Loader2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

function ChapterMemberHome() {
  const { user } = useAuth();
  if (user?.chapterId) {
    return <Redirect to={`/chapters/${user.chapterId}`} />;
  }
  return <Home />;
}

function ProtectedRoutes() {
  const { user, isLoading, isError, error, isAuthenticated } = useAuth();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-50">
        <Loader2 className="w-10 h-10 animate-spin text-primary" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex items-center justify-center min-h-screen p-4 bg-slate-50">
        <div className="text-center space-y-4 max-w-md p-8 bg-white rounded-2xl shadow-xl border border-red-100">
          <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto">
            <ShieldAlert className="w-8 h-8 text-red-600" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900">Authentication Error</h1>
          <p className="text-slate-600">{(error as Error)?.message || "Failed to load user session. Please ensure you are logged in."}</p>
          <Button 
            className="w-full bg-primary hover:bg-primary/90 text-white rounded-xl h-12"
            onClick={() => window.location.reload()}
          >
            Retry Connection
          </Button>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Redirect to="/login" />;
  }

  return (
    <>
      <ImpersonationBanner />
      <Switch>
        <Route path="/" component={ChapterMemberHome} />
        <Route path="/welcome" component={Home} />
        <Route path="/districts/:id" component={DistrictDashboard} />
        <Route path="/chapters" component={Chapters} />
        <Route path="/chapters/:id" component={ChapterDetail} />
        <Route path="/calendar"><Calendar view="fraternity" /></Route>
        <Route path="/district-calendar"><Calendar view="district" /></Route>
        <Route path="/settings" component={Settings} />
        <Route path="/manage-chapters" component={ChapterManagement} />
        <Route path="/volunteers" component={Volunteers} />
        <Route path="/volunteers/:id" component={VolunteerDetail} />
        <Route path="/communications" component={Communications} />
        <Route path="/volunteer-communications" component={VolunteerCommunications} />
        <Route path="/leadership-communications" component={DistrictLeadershipCommunications} />
        <Route path="/import-volunteers" component={VolunteerImport} />
        <Route path="/volunteer-management" component={VolunteerManagement} />
        <Route path="/manage-commissions" component={ManageCommissions} />
        <Route path="/files" component={FileRepository} />
        <Route path="/job-board" component={JobBoard} />
        <Route path="/profile" component={Profile} />
        <Route path="/media-submissions" component={MediaSubmissions} />
        <Route path="/training" component={TrainingMaterial} />
        <Route path="/ai-assistant" component={AiAssistant} />
        <Route path="/admin" component={AdminPage} />
        <Route component={NotFound} />
      </Switch>
    </>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={Login} />
      <Route path="/privacy" component={PrivacyPolicy} />
      <Route path="/acceptable-use" component={AcceptableUse} />
      <Route path="/terms" component={TermsAndConditions} />
      <Route path="/pnm-exchange/:chapterId/:memberId" component={PnmExchangePage} />
      <Route path="/pnm-exchange/o/:chapterId/:officerId" component={PnmExchangePage} />
      <Route>
        <ProtectedRoutes />
      </Route>
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <DistrictProvider>
          <Toaster />
          <Router />
        </DistrictProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
