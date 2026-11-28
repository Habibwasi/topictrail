import { useEffect } from 'react';
import { sendToBackground } from '../../lib/messages';
import AccountSwitchWarning from './AccountSwitchWarning';
import ConsentScreen from './ConsentScreen';
import MainScreen from './MainScreen';
import SignInScreen from './SignInScreen';
import { useExtensionState } from './useExtensionState';

function App() {
  const state = useExtensionState();
  const uid = state.account?.uid;

  // Opening the popup refreshes settings and uploads what is waiting (BAC-32 R-18).
  useEffect(() => {
    if (uid) sendToBackground({ type: 'sync-now' }).catch(() => undefined);
  }, [uid]);

  // Render nothing until storage has been read, so the wrong screen never flashes (BAC-26 R-1).
  if (state.loading) return null;
  // Sign-in comes first (BAC-32 R-1); a switch to another account must be answered (R-7).
  if (!state.account) {
    return state.pendingSwitch ? <AccountSwitchWarning pending={state.pendingSwitch} /> : <SignInScreen notice={state.notice} />;
  }
  if (!state.hasConsent) return <ConsentScreen account={state.account} />;
  return (
    <MainScreen
      account={state.account}
      trackingPaused={state.trackingPaused}
      excludedSites={state.excludedSites}
      allowedTypes={state.allowedTypes}
      pendingCount={state.pendingCount}
      failedItems={state.failedItems}
      syncState={state.syncState}
    />
  );
}

export default App;
