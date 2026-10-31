import { useEffect, useState } from 'react';
import { isActive } from '../../lib/consentManager';
import { ExtensionStorage } from '../../lib/extensionStorage';

export interface ExtensionState {
  loading: boolean;
  hasConsent: boolean;
  trackingPaused: boolean;
}

/** Reads settings and consent, and re-renders when either changes. */
export function useExtensionState(): ExtensionState {
  const [state, setState] = useState<ExtensionState>({ loading: true, hasConsent: false, trackingPaused: true });

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const [settings, consent] = await Promise.all([ExtensionStorage.getSettings(), ExtensionStorage.getConsent()]);
      if (!cancelled) {
        setState({ loading: false, hasConsent: isActive(consent), trackingPaused: settings.trackingPaused });
      }
    };
    void load();
    const stopSettings = ExtensionStorage.items.settings.watch(() => void load());
    const stopConsent = ExtensionStorage.items.consent.watch(() => void load());
    return () => {
      cancelled = true;
      stopSettings();
      stopConsent();
    };
  }, []);

  return state;
}
