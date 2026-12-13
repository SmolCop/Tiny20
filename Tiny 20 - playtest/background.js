const ROLL_ENDPOINT = 'http://localhost:5173/api/roll';
const COOLDOWN_ENDPOINT = 'http://localhost:5173/api/cooldown';
const SHEET_STATUS_ENDPOINT = 'http://localhost:5173/api/sheet-status';

function applyAndRelayTheme(theme) {
  if (theme !== 'dark' && theme !== 'light') return;
  try {
    chrome.storage?.local?.set?.({ tiny20_theme: theme });
  } catch {
    // Ignore storage errors
  }
  if (chrome.tabs?.query) {
    chrome.tabs.query({}, (tabs) => {
      for (const tab of tabs || []) {
        if (typeof tab.id === 'number') {
          chrome.tabs.sendMessage(tab.id, { type: 'TINY20_THEME_SYNC', theme }, () => {
            void chrome.runtime.lastError;
          });
        }
      }
    });
  }
}

const activeSheetTabs = new Map();

function postSheetStatus(payload) {
  fetch(SHEET_STATUS_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

if (chrome.tabs?.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    const tracked = activeSheetTabs.get(tabId);
    if (!tracked) return;
    activeSheetTabs.delete(tabId);
    postSheetStatus({
      type: 'DDB_SHEET_DISCONNECTED',
      connected: false,
      characterId: tracked.characterId,
      characterName: tracked.characterName,
      timestamp: Date.now(),
    });
  });
}

if (chrome.tabs?.onUpdated) {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    const tracked = activeSheetTabs.get(tabId);
    if (!tracked || !changeInfo.url) return;
    const isStillCharSheet = /dndbeyond\.com\/.*\/characters\/\d+/i.test(changeInfo.url);
    if (!isStillCharSheet) {
      activeSheetTabs.delete(tabId);
      postSheetStatus({
        type: 'DDB_SHEET_DISCONNECTED',
        connected: false,
        characterId: tracked.characterId,
        characterName: tracked.characterName,
        timestamp: Date.now(),
      });
    }
  });
}

function forwardToOwlbearTabs(payload) {
  if (!chrome.tabs || !chrome.tabs.query) return;
  chrome.tabs.query({ url: 'https://www.owlbear.rodeo/*' }, (tabs) => {
    for (const tab of tabs || []) {
      if (typeof tab.id === 'number') {
        chrome.tabs.sendMessage(tab.id, { type: 'TINY_EXT_OBR_ROLL', payload }, () => {
          void chrome.runtime.lastError;
        });
      }
    }
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return false;

  if (message.type === 'DDB_SHEET_HEARTBEAT') {
    if (typeof sender?.tab?.id === 'number') {
      activeSheetTabs.set(sender.tab.id, {
        characterId: message.characterId || null,
        characterName: message.characterName || null,
      });
    }
    postSheetStatus({
      type: 'DDB_SHEET_HEARTBEAT',
      connected: true,
      characterId: message.characterId || null,
      characterName: message.characterName || null,
      timestamp: message.timestamp || Date.now(),
    });
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'DDB_SHEET_DISCONNECTED') {
    if (typeof sender?.tab?.id === 'number') {
      activeSheetTabs.delete(sender.tab.id);
    }
    postSheetStatus({
      type: 'DDB_SHEET_DISCONNECTED',
      connected: false,
      characterId: message.characterId || null,
      characterName: message.characterName || null,
      timestamp: message.timestamp || Date.now(),
    });
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'CHECK_WAR_CASTER' && message.characterId) {
    const charId = String(message.characterId).replace(/[^0-9]/g, '');
    if (!charId) {
      sendResponse({ hasWarCaster: false });
      return false;
    }
    fetch(`https://character-service.dndbeyond.com/character/v5/character/${charId}`, {
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        const charData = json?.data ?? json;
        const feats = Array.isArray(charData?.feats) ? charData.feats : [];
        const hasFeat = feats.some((f) => /\bwar\s*caster\b/i.test(f?.definition?.name || ''));
        const mods = Array.isArray(charData?.modifiers?.feat) ? charData.modifiers.feat : [];
        const hasMod = mods.some((m) =>
          /\bwar\s*caster\b/i.test(m?.friendlySubtypeName || m?.subType || ''),
        );
        sendResponse({ hasWarCaster: Boolean(hasFeat || hasMod) });
      })
      .catch(() => {
        sendResponse({ hasWarCaster: false });
      });
    return true;
  }

  if (message.type === 'TINY20_THEME_SYNC' && (message.theme === 'dark' || message.theme === 'light')) {
    applyAndRelayTheme(message.theme);
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'TINY_EXT_COOLDOWN') {
    fetch(COOLDOWN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cooldownUntil: message.cooldownUntil,
        cooldownStrikeCount: message.cooldownStrikeCount,
      }),
    })
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type !== 'TINY_EXT_ROLL') {
    return false;
  }

  forwardToOwlbearTabs(message.payload);

  fetch(ROLL_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(message.payload),
  })
    .then((res) => {
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return res.json();
    })
    .then((data) => sendResponse({ ok: true, data }))
    .catch((err) => sendResponse({ ok: false, error: err.message }));

  return true;
});
