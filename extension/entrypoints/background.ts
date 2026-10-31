import { refreshBadge } from '../lib/badge';
import { ExtensionStorage } from '../lib/extensionStorage';

export default defineBackground(() => {
  const refresh = () => refreshBadge();

  // Badge must be right after install, browser restart, and any settings change (R-11).
  void refresh();
  browser.runtime.onInstalled.addListener(() => void refresh());
  browser.runtime.onStartup.addListener(() => void refresh());
  ExtensionStorage.items.settings.watch(() => void refresh());
  ExtensionStorage.items.consent.watch(() => void refresh());
});
