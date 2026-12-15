// Presence is separate from Stage. Never send page data or call the native host here.
const PRESENCE_ALARM = 'limdex-presence';

async function announcePresence() {
  try {
    await fetch('http://127.0.0.1:5100/api/extensions/presence/catalog', {
      method: 'POST',
      body: 'limdex-presence-v1',
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Market is optional. The next alarm will try again.
  }
}

function startPresence() {
  // Reusing the name replaces the previous alarm, including after a restart.
  chrome.alarms.create(PRESENCE_ALARM, {periodInMinutes: 1});
  return announcePresence();
}

chrome.runtime.onInstalled.addListener(startPresence);
chrome.runtime.onStartup.addListener(startPresence);
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === PRESENCE_ALARM) return announcePresence();
});
