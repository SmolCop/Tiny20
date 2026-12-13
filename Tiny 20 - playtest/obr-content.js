console.log('[TinyExt] Owlbear Rodeo toast bridge active');

(() => {
  const SESSION_CHAR_KEY = 'tiny_ext_confirmed_char';
  let toastEl = null;
  let toastTimer = null;

  // Clear confirmed character on page unload / refresh
  window.addEventListener('beforeunload', () => {
    try {
      localStorage.removeItem(SESSION_CHAR_KEY);
    } catch {
      // Ignore storage errors
    }
  });

  function getRoomIdFromUrl() {
    const m = window.location.pathname.match(/\/room\/([^/]+)/i);
    return m ? m[1] : 'default-room';
  }

  function getConfirmedCharacter() {
    try {
      const raw = localStorage.getItem(SESSION_CHAR_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.id ? parsed : null;
    } catch {
      return null;
    }
  }

  // Listen for theme sync and confirmed character updates from the Owlbear popover iframe
  window.addEventListener('message', (ev) => {
    const data = ev.data;
    if (!data || typeof data !== 'object') return;

    if (
      data.source === 'TINY20_OBR' &&
      data.type === 'TINY20_THEME_SYNC' &&
      (data.theme === 'dark' || data.theme === 'light')
    ) {
      console.log('[Tiny20-Theme] Bridge caught:', data.theme);
      try {
        chrome.storage?.local?.set?.({ tiny20_theme: data.theme });
      } catch {
        // Ignore storage errors
      }
      try {
        chrome.runtime?.sendMessage?.({ type: 'TINY20_THEME_SYNC', theme: data.theme }, () => {
          void chrome.runtime?.lastError;
        });
      } catch {
        // Ignore runtime messaging errors
      }
      return;
    }

    if (ev.origin !== 'http://localhost:5173' && ev.origin !== 'http://127.0.0.1:5173') return;

    if (data.type === 'TINY20_THEME_UPDATE') {
      try {
        const nextTheme = data.theme === 'light' ? 'light' : 'dark';
        chrome.storage?.local?.set?.({ tiny20_theme: nextTheme });
      } catch {
        // Ignore storage errors
      }
      return;
    }

    if (data.type !== 'TINY_EXT_CONFIRMED_CHAR') return;

    try {
      if (data.character && data.character.id) {
        localStorage.setItem(
          SESSION_CHAR_KEY,
          JSON.stringify({
            id: String(data.character.id),
            name: data.character.name || 'Character',
            roomId: data.roomId || getRoomIdFromUrl(),
          }),
        );
      } else {
        localStorage.removeItem(SESSION_CHAR_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  });

  function persistRollToLocalStorage(roomId, payload) {
    const key = `tiny_ext_rolls_${roomId}`;
    try {
      const raw = localStorage.getItem(key);
      const existing = raw ? JSON.parse(raw) : [];
      const list = Array.isArray(existing) ? existing : [];
      if (payload.id && list.some((r) => r && r.id === payload.id)) {
        return;
      }
      const next = [...list, payload].slice(-512);
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }

  function showOwlbearRollToast(payload, confirmed) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'tiny-ext-obr-toast';
      Object.assign(toastEl.style, {
        position: 'fixed',
        right: '18px',
        bottom: '18px',
        zIndex: '2147483647',
        minWidth: '250px',
        maxWidth: '340px',
        padding: '10px 12px',
        borderRadius: '10px',
        fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
        boxShadow: '0 10px 25px rgba(15, 23, 42, 0.18)',
        transition: 'opacity 0.18s ease, transform 0.18s ease',
        pointerEvents: 'none',
      });
      (document.body || document.documentElement).appendChild(toastEl);
    }

    const isHeal = payload.category === 'healing';
    toastEl.style.background = isHeal ? '#ECFDF5' : '#F8FAFC';
    toastEl.style.color = isHeal ? '#065F46' : '#0F172A';
    toastEl.style.border = isHeal
      ? '1px solid #A7F3D0'
      : payload.isCrit
        ? '1px solid #10B981'
        : payload.isFumble
          ? '1px solid #F43F5E'
          : '1px solid #0D9488';

    const roller = confirmed?.name || payload.characterName || 'Character';
    let bodyHtml = '';
    if (isHeal) {
      const hp = payload.healingParts?.[0]?.total ?? payload.total;
      bodyHtml = `<div style="font-size:15px;font-weight:800;color:#047857;margin-top:4px;">+${hp} HP</div>`;
    } else if (Array.isArray(payload.d20Rolls) && payload.d20Rolls.length > 0) {
      const diceStr = payload.d20Rolls
        .map((d) =>
          d.kept
            ? `<strong>${d.value}</strong>`
            : `<span style="text-decoration:line-through;opacity:0.5;">${d.value}</span>`,
        )
        .join(' / ');
      const dmgHtml =
        Array.isArray(payload.damageParts) && payload.damageParts.length > 0
          ? `<div style="font-size:11.5px;color:#334155;margin-top:4px;padding-top:4px;border-top:1px solid #E2E8F0;">Damage: <strong>${payload.damageParts[0].total}</strong> ${payload.damageParts[0].type}</div>`
          : '';
      bodyHtml = `<div style="display:flex;align-items:center;justify-content:space-between;margin-top:5px;">
        <span style="font-size:12px;color:#475569;">d20: ${diceStr}</span>
        <span style="font-size:18px;font-weight:800;color:#0F172A;">${payload.total}</span>
      </div>${dmgHtml}`;
    } else {
      bodyHtml = `<div style="font-size:11.5px;color:#475569;margin-top:4px;">${payload.description ? payload.description.slice(0, 120) : 'Roll logged'}</div>`;
    }

    toastEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <span style="font-size:12.5px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${payload.title}</span>
        <span style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:999px;background:#CCFBF1;color:#115E59;flex-shrink:0;">${roller}</span>
      </div>
      ${bodyHtml}
    `;

    toastEl.style.opacity = '1';
    toastEl.style.transform = 'translateY(0)';
    toastEl.style.display = 'block';

    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (!toastEl) return;
      toastEl.style.opacity = '0';
      toastEl.style.transform = 'translateY(6px)';
      setTimeout(() => {
        if (toastEl) toastEl.style.display = 'none';
      }, 200);
    }, 4000);
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (window !== window.top) {
      return false;
    }
    if (!message || message.type !== 'TINY_EXT_OBR_ROLL' || !message.payload) {
      return false;
    }

    const payload = message.payload;
    try {
      const iframes = document.querySelectorAll('iframe');
      for (const frame of iframes) {
        const src = frame.getAttribute('src') || '';
        if (src.includes('localhost:5173') || src.includes('127.0.0.1:5173')) {
          frame.contentWindow?.postMessage({ type: 'TINY20_ROLL', roll: payload }, '*');
        }
      }
    } catch {
      // Ignore cross-origin iframe relay errors
    }
    const confirmed = getConfirmedCharacter();

    // Strict confirmed-character gate
    if (!confirmed || !payload.characterId || Number(payload.characterId) !== Number(confirmed.id)) {
      return false;
    }

    const roomId = confirmed.roomId || getRoomIdFromUrl();
    persistRollToLocalStorage(roomId, payload);
    showOwlbearRollToast(payload, confirmed);
    return false;
  });
})();
