import { AboutDialog } from './components/AboutDialog';
import { FixedTopBar } from './components/FixedTopBar';
import { PlaybackEditingModePage } from './pages/PlaybackEditingModePage';
import { RecordingModePage } from './pages/RecordingModePage';
import { SettingsModePage } from './pages/SettingsModePage';
import { StudioProvider, useStudio } from './stores/studioStore';

function ConsoleShell() {
  const { activePage } = useStudio();

  return (
    <div className="proear-shell">
      <FixedTopBar />

      <main className="proear-main" aria-label="Pro-Ear Saturn Edition Workspace">
        {activePage === 'settings' && <SettingsModePage />}
        {activePage === 'recording' && <RecordingModePage />}
        {activePage === 'editing' && <PlaybackEditingModePage />}
      </main>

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
