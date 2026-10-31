import ConsentScreen from './ConsentScreen';
import MainScreen from './MainScreen';
import { useExtensionState } from './useExtensionState';

function App() {
  const { loading, hasConsent, trackingPaused } = useExtensionState();

  // Render nothing until storage has been read, so the wrong screen never flashes (R-1).
  if (loading) return null;
  return hasConsent ? <MainScreen trackingPaused={trackingPaused} /> : <ConsentScreen />;
}

export default App;
