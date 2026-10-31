/** Toolbar badge: green "ON" while tracking, nothing while paused (R-11, NFR-9). */
export async function updateBadge(trackingPaused: boolean): Promise<void> {
  await browser.action.setBadgeText({ text: trackingPaused ? '' : 'ON' });
  if (!trackingPaused) {
    await browser.action.setBadgeBackgroundColor({ color: '#1a7f37' });
  }
}
