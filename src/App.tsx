import { AboutDialog } from './components/AboutDialog';
import { LeftRack } from './components/LeftRack';
import { TelemetryBar } from './components/TelemetryBar';
import { TopBar } from './components/TopBar';
import { DashboardPage } from './pages/DashboardPage';
import { ExportPage } from './pages/ExportPage';
import { ModelsPage } from './pages/ModelsPage';
import { RecordingPage } from './pages/RecordingPage';
import { SessionsPage } from './pages/SessionsPage';
import { SettingsPage } from './pages/SettingsPage';
import { TelemetryPage } from './pages/TelemetryPage';
import { StudioProvider, useStudio } from './stores/studioStore';

function ConsoleShell() {
  const { activePage } = useStudio();

  return (
    <div className="saturn-shell">
      <TopBar />

      <div className="saturn-workspace">
        <LeftRack />

        <main className="saturn-main" aria-label="Primary Console Viewport">
          {activePage === 'dashboard' && <DashboardPage />}
          {activePage === 'recording' && <RecordingPage />}
          {activePage === 'sessions' && <SessionsPage />}
          {activePage === 'models' && <ModelsPage />}
          {activePage === 'telemetry' && <TelemetryPage />}
          {activePage === 'export' && <ExportPage />}
          {activePage === 'settings' && <SettingsPage />}
        </main>
      </div>

      <TelemetryBar />
      <AboutDialog />
    </div>
  );
}

export default function App() {
  return (
    <StudioProvider>
      <ConsoleShell />
    </StudioProvider>
  );
}
