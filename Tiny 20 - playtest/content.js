console.log('[TinyExt] Active on D&D Beyond:', window.location.href);

(() => {
  const MODE_META = {
    normal: { label: '1d20 Normal', isDis: false },
    advantage: { label: '2d20kh1 Adv (Shift)', isDis: false },
    disadvantage: { label: '2d20kl1 Dis (Ctrl)', isDis: true },
  };

  const HEALING_KEYWORDS = [
    'cure wounds',
    'healing word',
    'mass cure wounds',
    'mass healing word',
    'heal',
    'prayer of healing',
    'aura of vitality',
    'regenerate',
    'lay on hands',
    'second wind',
    'goodberry',
  ];

  const SPELL_ACTION_SELECTOR = [
    '.ct-spells-spell__action',
    '.ddbc-spells-spell__action',
    '.ct-spells-spell__activation button',
    '.ddbc-spells-spell__activation button',
  ].join(',');

  const ATTACK_ICON_SELECTOR = [
    '.ct-combat-attack__icon',
    '.ddbc-combat-attack__icon',
    '.ct-attack-table__row-icon',
    '.ddbc-attack-table__row-icon',
    '.ct-spells-spell__icon',
    '.ddbc-spells-spell__icon',
    '[class*="attack__icon"]',
    '[data-testid*="attack-icon"]',
    SPELL_ACTION_SELECTOR,
  ].join(',');

  const TO_HIT_SELECTOR = [
    '.ct-combat-attack__tohit',
    '.ddbc-combat-attack__tohit',
    '.ct-spells-spell__tohit',
    '.ddbc-spells-spell__tohit',
  ].join(',');

  const ROLL_TARGET_SELECTOR = [
    ATTACK_ICON_SELECTOR,
    '.ct-combat-attack__tohit .integrated-dice__container',
    '.ddbc-combat-attack__tohit .integrated-dice__container',
    '.ct-combat-attack__tohit',
    '.ddbc-combat-attack__tohit',
    '.ct-spells-spell__tohit .integrated-dice__container',
    '.ddbc-spells-spell__tohit .integrated-dice__container',
    '.ct-spells-spell__tohit',
    '.ddbc-spells-spell__tohit',
    '.ct-spells-spell__save',
    '.ddbc-spells-spell__save',
    '.ct-combat-attack__damage .integrated-dice__container',
    '.ddbc-combat-attack__damage .integrated-dice__container',
    '.ct-combat-attack__damage',
    '.ddbc-combat-attack__damage',
    '.ct-spells-spell__damage .integrated-dice__container',
    '.ddbc-spells-spell__damage .integrated-dice__container',
    '.ct-spells-spell__damage',
    '.ddbc-spells-spell__damage',
    '.ct-saving-throws-summary__ability-modifier',
    '.ddbc-saving-throws-summary__ability-modifier',
    '.ct-saving-throws-summary__ability .integrated-dice__container',
    '.ddbc-saving-throws-summary__ability .integrated-dice__container',
    '.ct-skills__col--modifier',
    '.ddbc-skills__col--modifier',
    '.ct-skills__item .integrated-dice__container',
    '.ddbc-skills__item .integrated-dice__container',
    '.ct-ability-summary__primary',
    '.ddbc-ability-summary__primary',
    '.ct-ability-summary__primary span[class*="styles_numberDisplay"]',
    '.ddbc-ability-summary__primary span[class*="styles_numberDisplay"]',
    '.ct-ability-summary__secondary',
    '.ddbc-ability-summary__secondary',
    '.ct-ability-summary .integrated-dice__container',
    '.ddbc-ability-summary .integrated-dice__container',
    '.ct-initiative-box__value',
    '.ddbc-initiative-box__value',
    '.ct-initiative-box .integrated-dice__container',
    '.ddbc-initiative-box .integrated-dice__container',
    '.ct-combat__summary-group--initiative .integrated-dice__container',
    '.ct-combat__summary-group--initiative span[class*="styles_numberDisplay"]',
    '.ct-combat-tablet__extra--initiative .integrated-dice__container',
    '.ct-health-summary__deathsaves .integrated-dice__container',
    '.ct-health-manager__deathsaves .integrated-dice__container',
    '.ct-quick-info__health div[class*="styles_deathSaves"]',
    '.ct-status-summary-mobile__deathsaves-group',
  ].join(',');

  const CLICK_DEBOUNCE_MS = 200;
  const ROLL_WINDOW_MS = 3000;
  const MAX_ACTIONS_IN_WINDOW = 10;
  const COOLDOWN_ESCALATION_MS = [10000, 20000, 30000, 60000];

  let currentMods = { shiftKey: false, ctrlKey: false, metaKey: false };
  let hoveredTarget = null;
  let hoverBadgeEl = null;
  let toastEl = null;
  let toastTimer = null;
  let cooldownInterval = null;
  let recentRollTimestamps = [];
  let cooldownUntil = 0;
  let cooldownStrikeCount = 0;
  let pendingContext = null;
  let pendingTimer = null;
  const inFlightAttacks = [];
  const lastTriggerClickMap = new WeakMap();
  let handledPointerDown = false;
  let rateRecordedOnPointerDown = false;
  let isTriggeringNative = false;
  const processedLogNodes = new WeakSet();
  const seenMessageIds = new Set();
  let lastDispatchedSignature = '';
  let lastDispatchedAt = 0;

  function isDuplicateMessage(msgId, signature) {
    if (msgId && seenMessageIds.has(msgId)) return true;
    const now = Date.now();
    if (signature && signature === lastDispatchedSignature && now - lastDispatchedAt < 1200) {
      return true;
    }
    if (msgId) {
      seenMessageIds.add(msgId);
      if (seenMessageIds.size > 200) {
        const first = seenMessageIds.values().next().value;
        if (first) seenMessageIds.delete(first);
      }
    }
    if (signature) {
      lastDispatchedSignature = signature;
      lastDispatchedAt = now;
    }
    return false;
  }

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function swallowEvent(e) {
    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') {
      e.stopImmediatePropagation();
    }
  }

  function createUniqueRollId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function getCharacterId() {
    const match = window.location.pathname.match(/\/characters\/(\d+)/i);
    return match ? match[1] : null;
  }

  function getCharacterName() {
    const el = document.querySelector(
      '.ddbc-character-tidbits__heading h1, .ct-character-tidbits__heading h1, .ddbc-character-name',
    );
    return el?.textContent?.trim() || 'Character';
  }

  function getCharacterAvatarUrl() {
    const img = document.querySelector(
      '.ddbc-character-avatar__portrait img, .ct-character-avatar__portrait img, .ddbc-character-tidbits__avatar img',
    );
    return img?.getAttribute('src') || undefined;
  }

  const DOCK_DEFAULT_STATE = {
    whisper: false,
    bless: false,
    guidance: false,
    rage: false,
  };

  function getDockStateKey() {
    return `tiny20_dock_state_${getCharacterId() || 'sheet'}`;
  }

  function loadDockState() {
    try {
      const raw = sessionStorage.getItem(getDockStateKey());
      if (!raw) return { ...DOCK_DEFAULT_STATE };
      const parsed = JSON.parse(raw);
      return {
        whisper: Boolean(parsed?.whisper),
        bless: Boolean(parsed?.bless),
        guidance: Boolean(parsed?.guidance),
        rage: Boolean(parsed?.rage),
      };
    } catch {
      return { ...DOCK_DEFAULT_STATE };
    }
  }

  const dockState = loadDockState();

  function saveDockState() {
    try {
      sessionStorage.setItem(getDockStateKey(), JSON.stringify(dockState));
    } catch {
      // Ignore storage errors
    }
  }

  function applyDockModifiers(rawPayload) {
    const payload = { ...rawPayload };
    if (dockState.whisper) {
      payload.whisper = true;
    }
    if (payload._isCustomDockRoll || payload.category === 'healing') {
      delete payload._isCustomDockRoll;
      return payload;
    }

    const d20Rolls = Array.isArray(payload.d20Rolls) ? payload.d20Rolls : [];
    const damageParts = Array.isArray(payload.damageParts)
      ? payload.damageParts.map((p) => ({ ...p }))
      : [];
    const cat = String(payload.category || '').toLowerCase();

    // Bless (+1d4) on attacks & saving throws
    if (
      dockState.bless &&
      ((d20Rolls.length > 0 && (cat === 'attack' || cat === 'spell')) || cat === 'save')
    ) {
      const bonus = rollDieCrypto(4);
      payload.total = (Number(payload.total) || 0) + bonus;
      payload.formula = `${payload.formula || '1d20'} + ${bonus} [Bless 1d4]`;
    }

    // Guidance (+1d4) on ability & skill checks
    if (
      dockState.guidance &&
      (cat === 'skill' || cat === 'initiative' || cat === 'feature' || cat === 'custom')
    ) {
      const bonus = rollDieCrypto(4);
      payload.total = (Number(payload.total) || 0) + bonus;
      payload.formula = `${payload.formula || '1d20'} + ${bonus} [Guidance 1d4]`;
    }

    // Rage (+2) on melee/weapon damage
    if (dockState.rage && damageParts.length > 0 && (cat === 'attack' || cat === 'damage')) {
      damageParts[0].total = (Number(damageParts[0].total) || 0) + 2;
      damageParts[0].formula = `${damageParts[0].formula || '1d8'} + 2 [Rage]`;
      payload.damageParts = damageParts;
      if (cat === 'damage') {
        payload.total = (Number(payload.total) || 0) + 2;
      }
    }

    return payload;
  }

  function isHealingTitle(title) {
    const lower = (title || '').toLowerCase();
    return HEALING_KEYWORDS.some((k) => lower.includes(k));
  }

  function detectRowAdvantageDisadvantage(el) {
    if (!el || !(el instanceof Element)) return 'normal';
    const row =
      el.closest(
        [
          '.ct-skills__item',
          '.ddbc-skills__item',
          '.ct-saving-throws-summary__ability',
          '.ddbc-saving-throws-summary__ability',
          '.ct-combat-attack',
          '.ddbc-combat-attack',
          '.ct-spells-spell',
          '.ddbc-spells-spell',
          '.ct-ability-summary',
          '.ddbc-ability-summary',
          '.ct-initiative-box',
          '.ddbc-initiative-box',
          '[class*="styles_initiative" i]',
          'tr',
          '[role="row"]',
        ].join(','),
      ) || el.parentElement;
    if (!row) return 'normal';

    let hasAdv = Boolean(
      row.querySelector(
        '.ddbc-advantage-icon, .ct-advantage-icon, [class*="advantage" i]:not([class*="disadvantage" i]), [aria-label*="advantage" i]:not([aria-label*="disadvantage" i]), [title*="advantage" i]:not([title*="disadvantage" i]), [data-original-title*="advantage" i]:not([data-original-title*="disadvantage" i])',
      ),
    );
    let hasDis = Boolean(
      row.querySelector(
        '.ddbc-disadvantage-icon, .ct-disadvantage-icon, [class*="disadvantage" i], [aria-label*="disadvantage" i], [title*="disadvantage" i], [data-original-title*="disadvantage" i]',
      ),
    );

    if (!hasAdv || !hasDis) {
      const badges = row.querySelectorAll('span, svg, [class*="badge" i], [class*="icon" i]');
      for (const b of badges) {
        const txt = (b.textContent || '').trim();
        if (txt === 'A') {
          const cls = String(b.className || '');
          const aria = String(b.getAttribute('aria-label') || '');
          if (/adv|green|buff/i.test(cls + ' ' + aria) || b.closest('[class*="advantage" i]')) {
            hasAdv = true;
          }
        } else if (txt === 'D') {
          const cls = String(b.className || '');
          const aria = String(b.getAttribute('aria-label') || '');
          if (/dis|red|debuff/i.test(cls + ' ' + aria) || b.closest('[class*="disadvantage" i]')) {
            hasDis = true;
          }
        }
      }
    }

    if (hasAdv && hasDis) return 'normal';
    if (hasAdv) return 'advantage';
    if (hasDis) return 'disadvantage';
    return 'normal';
  }

  function resolveMode(ev, triggerEl) {
    if (ev?.shiftKey) return 'advantage';
    if (ev?.ctrlKey || ev?.metaKey) return 'disadvantage';
    if (triggerEl) return detectRowAdvantageDisadvantage(triggerEl);
    return 'normal';
  }

  function normalizeRollTitle(str) {
    return (str || '')
      .trim()
      .toLowerCase()
      .replace(/\s*\(damage\)\s*$/i, '')
      .replace(/\s+/g, ' ');
  }

  function pruneExpiredInFlight() {
    const now = Date.now();
    for (let i = inFlightAttacks.length - 1; i >= 0; i--) {
      if (now >= inFlightAttacks[i].expiresAt) {
        if (inFlightAttacks[i].flushTimer) clearTimeout(inFlightAttacks[i].flushTimer);
        inFlightAttacks.splice(i, 1);
      }
    }
  }

  function emitInFlightAttack(entry) {
    if (!entry || entry.emitted) return;
    entry.emitted = true;
    if (entry.flushTimer) clearTimeout(entry.flushTimer);
    const idx = inFlightAttacks.indexOf(entry);
    if (idx !== -1 && entry.expectedParts.length === 0) {
      inFlightAttacks.splice(idx, 1);
    }

    const atk = entry.capturedAttack;
    if (!atk) return;

    const keepHigh = atk.mode !== 'disadvantage';
    let keptIdx = 0;
    if (
      atk.d20Faces.length >= 2 &&
      (keepHigh ? atk.d20Faces[1] > atk.d20Faces[0] : atk.d20Faces[1] < atk.d20Faces[0])
    ) {
      keptIdx = 1;
    }
    const d20Rolls = atk.d20Faces.map((value, i) => ({ value, kept: i === keptIdx }));
    const keptDie = d20Rolls[keptIdx]?.value ?? 0;
    const isCrit = keptDie === 20;
    const flatMod = entry.flatModifier ?? 0;
    const d20Formula = formatD20Formula(atk.mode, flatMod);

    const dmgGroups =
      entry.damageGroups?.length > 0
        ? entry.damageGroups
        : entry.capturedDamage?.otherGroupsFromBroker || [];
    const dmgMod = entry.damageModifier ?? entry.capturedDamage?.constantFromBroker ?? 0;

    let dmgFaces = entry.capturedDamage ? [...entry.capturedDamage.otherFaces] : [];
    if (dmgFaces.length === 0 && dmgGroups.length > 0) {
      for (const g of dmgGroups) {
        const count = isCrit ? g.count * 2 : g.count;
        for (let i = 0; i < count; i++) dmgFaces.push(rollDieCrypto(g.sides));
      }
    } else if (isCrit && dmgGroups.length > 0) {
      for (const g of dmgGroups) {
        for (let i = 0; i < g.count; i++) dmgFaces.push(rollDieCrypto(g.sides));
      }
    }

    const dmgTotal = Math.max(0, dmgFaces.reduce((a, b) => a + b, 0) + dmgMod);
    const damageParts =
      dmgFaces.length > 0
        ? [
            {
              formula:
                dmgGroups.length > 0
                  ? formatDamageFormula(dmgGroups, dmgMod, isCrit)
                  : entry.damageFormula || `${dmgFaces.length}d8`,
              diceResults: dmgFaces,
              total: dmgTotal,
              type: entry.expectedDamageType || 'Damage',
            },
          ]
        : [];

    sendToBridge({
      id: entry.id,
      characterId: entry.characterId,
      characterName: entry.characterName,
      title: entry.title,
      category: entry.category || 'attack',
      advantageMode: atk.mode,
      formula: d20Formula,
      d20Rolls,
      diceResults: atk.d20Faces,
      total: keptDie + flatMod,
      isCrit,
      isFumble: keptDie === 1,
      damageParts,
      spellMeta: entry.spellMeta,
      whisper: false,
    });
  }

  function findInFlightSlot(incomingTitle, partType) {
    pruneExpiredInFlight();
    const norm = normalizeRollTitle(incomingTitle);
    const isGeneric = !norm || norm === 'custom' || norm === 'd&d beyond roll';
    return (
      inFlightAttacks.find(
        (e) =>
          e.expectedParts.includes(partType) &&
          (isGeneric ||
            e.normalizedTitle === norm ||
            (e.normalizedTitle &&
              (norm.startsWith(e.normalizedTitle) || e.normalizedTitle.startsWith(norm)))),
      ) || null
    );
  }

  function extractPrimaryName(el) {
    if (!el) return '';
    // Walk text nodes in document order and return only the first non-empty text node
    // (excludes nested class/source spans like "Druid", "Star Map", or "Artificer")
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const txt = node.textContent?.trim();
      if (txt) return txt;
    }
    return '';
  }

  function parseSignedInt(text) {
    if (!text) return 0;
    const m = text.replace(/\s+/g, '').match(/([+-]?\d+)/);
    return m ? parseInt(m[1], 10) : 0;
  }

  function rollDieCrypto(sides) {
    const arr = new Uint32Array(1);
    const maxUnbiased = Math.floor(0xffffffff / sides) * sides;
    let r = 0;
    do {
      crypto.getRandomValues(arr);
      r = arr[0];
    } while (r >= maxUnbiased);
    return (r % sides) + 1;
  }

  function formatModSuffix(mod) {
    if (!mod) return '';
    return mod > 0 ? ` + ${mod}` : ` - ${Math.abs(mod)}`;
  }

  function formatD20Formula(mode, flatMod) {
    const base = mode === 'advantage' ? '2d20kh1' : mode === 'disadvantage' ? '2d20kl1' : '1d20';
    return `${base}${formatModSuffix(flatMod)}`;
  }

  function formatDamageFormula(groups, flatMod, doubleDice) {
    if (!Array.isArray(groups) || groups.length === 0) return `0${formatModSuffix(flatMod)}`;
    const dicePart = groups
      .map((g) => `${doubleDice ? g.count * 2 : g.count}d${g.sides}`)
      .join(' + ');
    return `${dicePart}${formatModSuffix(flatMod)}`;
  }

  function parseSingleDamageOption(text, grip) {
    if (!text) return null;
    const m = text.trim().match(/^(\d*)d(\d+)(?:\s*([+-])\s*(\d+))?/i);
    if (!m) return null;
    const diceCount = m[1] ? Number(m[1]) : 1;
    const dieSides = Number(m[2]);
    const sign = m[3] === '-' ? -1 : 1;
    const modifier = m[4] ? sign * Number(m[4]) : 0;
    if (!Number.isFinite(diceCount) || !Number.isFinite(dieSides)) return null;
    return { grip, diceCount, dieSides, modifier };
  }

  function extractVersatileDamageOptions(dmgCell) {
    if (!dmgCell) return [];
    const containers = Array.from(
      dmgCell.querySelectorAll('.integrated-dice__container, .ddbc-damage__value, .ct-damage__value'),
    );
    const options = [];
    if (containers.length >= 2) {
      containers.slice(0, 2).forEach((el, idx) => {
        const opt = parseSingleDamageOption(el.textContent || '', idx === 0 ? '1H' : '2H');
        if (opt) options.push(opt);
      });
      if (options.length >= 2) return options;
    }

    const raw = (dmgCell.textContent || '').trim();
    const slashParts = raw.split(/[\/|]|(?:\bor\b)/i);
    if (slashParts.length >= 2) {
      slashParts.slice(0, 2).forEach((part, idx) => {
        const opt = parseSingleDamageOption(part, idx === 0 ? '1H' : '2H');
        if (opt) options.push(opt);
      });
      if (options.length >= 2) return options;
    }

    const single = parseSingleDamageOption(raw, '1H');
    return single ? [single] : [];
  }

  function getWeaponGripKey(weaponName) {
    const charId = getCharacterId() || 'default';
    return `tiny_ext_grip_${charId}_${(weaponName || '').toLowerCase()}`;
  }

  function getSavedWeaponGrip(weaponName) {
    try {
      const val = localStorage.getItem(getWeaponGripKey(weaponName));
      return val === '2H' ? '2H' : '1H';
    } catch {
      return '1H';
    }
  }

  function setSavedWeaponGrip(weaponName, grip) {
    try {
      localStorage.setItem(getWeaponGripKey(weaponName), grip);
    } catch {
      // Ignore storage errors
    }
  }

  function getVersatileWeaponInfo(row) {
    if (!row || row.matches('.ct-spells-spell, .ddbc-spells-spell')) {
      return { isVersatile: false, notesCell: null, damageButtons: [], options: [] };
    }
    const notesCell = row.querySelector('.ct-combat-attack__notes, .ddbc-combat-attack__notes');
    const notesText = notesCell?.textContent || '';
    if (!/\bVersatile\b/i.test(notesText)) {
      return { isVersatile: false, notesCell, damageButtons: [], options: [] };
    }
    const dmgCell = row.querySelector('.ct-combat-attack__damage, .ddbc-combat-attack__damage');
    if (!dmgCell) {
      return { isVersatile: false, notesCell, damageButtons: [], options: [] };
    }
    let damageButtons = Array.from(dmgCell.querySelectorAll('.integrated-dice__container'));
    if (damageButtons.length < 2) {
      damageButtons = Array.from(dmgCell.querySelectorAll('.ddbc-damage__value, .ct-damage__value'));
    }
    if (damageButtons.length < 2) {
      return { isVersatile: false, notesCell, damageButtons, options: [] };
    }
    const opt1H = parseSingleDamageOption(damageButtons[0].textContent || '', '1H');
    const opt2H = parseSingleDamageOption(damageButtons[1].textContent || '', '2H');
    const options = [opt1H, opt2H].filter(Boolean);
    return {
      isVersatile: options.length >= 2,
      notesCell,
      damageButtons,
      options,
    };
  }

  function parseDiceGroupsFromExpr(expr) {
    if (!expr) return { groups: [], flatMod: 0 };
    const cleaned = expr.replace(/\s+/g, '');
    const tokenRegex = /([+-]?)(\d*d\d+|\d+)/gi;
    const groups = [];
    let flatMod = 0;
    let m;
    while ((m = tokenRegex.exec(cleaned)) !== null) {
      const sign = m[1] === '-' ? -1 : 1;
      const body = m[2].toLowerCase();
      if (body.includes('d')) {
        const [cStr, sStr] = body.split('d');
        const count = cStr === '' ? 1 : parseInt(cStr, 10);
        const sides = parseInt(sStr, 10);
        groups.push({ sides, count });
      } else {
        flatMod += parseInt(body, 10) * sign;
      }
    }
    return { groups, flatMod };
  }

  // --- Post-2026 D&D Beyond Digital Dice Popup & Legacy Toolbar Automation ---
  async function ensureDicePopupOpen() {
    for (let i = 0; i < 20; i++) {
      if (document.querySelector('button[data-testid="diceRollButton"]')) {
        return true;
      }
      const openBtn = document.querySelector('.dice-rolling-panel > button');
      if (openBtn instanceof HTMLElement) {
        openBtn.click();
        await wait(25);
        continue;
      }
      return false;
    }
    return Boolean(document.querySelector('button[data-testid="diceRollButton"]'));
  }

  async function resetQueuedDice() {
    const clearBtn = document.querySelector('button[data-testid="diceClearButton"]');
    if (clearBtn instanceof HTMLButtonElement && !clearBtn.disabled) {
      clearBtn.click();
      await wait(40);
    }
    const oldClear = document.querySelector('.dice-toolbar__dropdown-die');
    if (oldClear instanceof HTMLElement && !document.querySelector('button[data-testid="diceRollButton"]')) {
      oldClear.click();
      await wait(40);
    }
  }

  async function rollOnDndBeyond(diceGroups, rollMeta = {}) {
    if (Date.now() < cooldownUntil) {
      showCooldownToast();
      return false;
    }
    const popupOpened = await ensureDicePopupOpen();
    await resetQueuedDice();

    if (!rollMeta.keepPendingAttack) {
      pendingContext = {
        rollId: createUniqueRollId(),
        characterId: getCharacterId(),
        characterName: getCharacterName(),
        title: rollMeta.title || 'Attack Roll',
        category: rollMeta.category || 'attack',
        advantageMode: rollMeta.advantageMode || 'normal',
        flatModifier: rollMeta.flatModifier ?? 0,
        damageModifier: rollMeta.damageModifier ?? 0,
        damageGroups: rollMeta.damageGroups || [],
        damageFormula: rollMeta.damageFormula || '',
        expectedDamageType: rollMeta.expectedDamageType || 'Damage',
        spellMeta: rollMeta.spellMeta,
        isSaveDamageSpell: Boolean(rollMeta.isSaveDamageSpell),
        diceGroups,
        isMultiDieCustom: true,
      };

      if (pendingTimer) clearTimeout(pendingTimer);
      pendingTimer = setTimeout(() => {
        pendingContext = null;
      }, 8000);
    }

    for (const group of diceGroups) {
      const dieType = `d${group.sides}`;
      const dieBtn = document.querySelector(
        `button[data-testid="${dieType}"], button#${dieType}, .dice-die-button[data-dice="${dieType}"]`,
      );
      if (!(dieBtn instanceof HTMLElement)) {
        console.warn(`[TinyExt] Die button not found for ${dieType}`);
        continue;
      }
      for (let i = 0; i < group.count; i++) {
        dieBtn.click();
        await wait(55);
      }
    }

    if (popupOpened) {
      for (let i = 0; i < 40; i++) {
        const rollBtn = document.querySelector('button[data-testid="diceRollButton"]:not([disabled])');
        if (rollBtn instanceof HTMLElement) {
          rollBtn.click();
          console.log('[TinyExt] Triggered D&D Beyond digital dice roll:', rollMeta.title);
          return true;
        }
        await wait(40);
      }
    }

    // Legacy toolbar fallback
    const legacyRoll = document.querySelector(
      '.dice-toolbar.rollable .dice-toolbar__target button:not(.dice-toolbar__target-menu-button)',
    );
    if (legacyRoll instanceof HTMLElement) {
      legacyRoll.click();
      console.log('[TinyExt] Triggered legacy D&D Beyond toolbar roll:', rollMeta.title);
      return true;
    }

    console.warn('[TinyExt] D&D Beyond Roll button not found. Ensure Digital Dice is enabled.');
    return false;
  }

  function showCooldownToast() {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'tiny-ext-roll-toast';
      Object.assign(toastEl.style, {
        position: 'fixed',
        right: '16px',
        bottom: '16px',
        zIndex: '2147483647',
        minWidth: '250px',
        maxWidth: '340px',
        padding: '10px 12px',
        borderRadius: '10px',
        fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
        boxShadow: '0 10px 25px rgba(15, 23, 42, 0.16)',
        pointerEvents: 'none',
      });
      (document.body || document.documentElement).appendChild(toastEl);
    }

    const renderCountdown = () => {
      const remainingMs = cooldownUntil - Date.now();
      if (remainingMs <= 0) {
        if (cooldownInterval) {
          clearInterval(cooldownInterval);
          cooldownInterval = null;
        }
        cooldownUntil = 0;
        recentRollTimestamps = [];
        if (toastEl) toastEl.style.display = 'none';
        return;
      }
      const secs = Math.max(1, Math.ceil(remainingMs / 1000));
      toastEl.style.background = '#FFF1F2';
      toastEl.style.color = '#9F1239';
      toastEl.style.border = '1px solid #F43F5E';
      toastEl.style.opacity = '1';
      toastEl.style.transform = 'translateY(0)';
      toastEl.style.display = 'block';
      toastEl.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <span style="font-size:12px;font-weight:700;">Rate limit active (Strike #${cooldownStrikeCount || 1}) — Cooling down: ${secs}s</span>
          <span style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:999px;background:#FFE4E6;color:#9F1239;flex-shrink:0;">${secs}s</span>
        </div>
        <div style="font-size:11.5px;margin-top:4px;">Outgoing rolls &amp; Show on VTT cards are paused until 0s.</div>
      `;
    };

    if (toastTimer) clearTimeout(toastTimer);
    if (cooldownInterval) clearInterval(cooldownInterval);
    renderCountdown();
    cooldownInterval = setInterval(renderCountdown, 250);
  }

  function checkAndRecordRollRate() {
    const now = Date.now();
    if (now < cooldownUntil) {
      showCooldownToast();
      return false;
    }
    recentRollTimestamps = recentRollTimestamps.filter((ts) => now - ts <= ROLL_WINDOW_MS);
    recentRollTimestamps.push(now);
    if (recentRollTimestamps.length >= MAX_ACTIONS_IN_WINDOW) {
      cooldownStrikeCount += 1;
      const tierIdx = Math.min(cooldownStrikeCount - 1, COOLDOWN_ESCALATION_MS.length - 1);
      cooldownUntil = now + COOLDOWN_ESCALATION_MS[tierIdx];
      recentRollTimestamps = [];
      showCooldownToast();
      try {
        if (chrome?.runtime?.id) {
          chrome.runtime.sendMessage(
            { type: 'TINY_EXT_COOLDOWN', cooldownUntil, cooldownStrikeCount },
            () => {
              void chrome.runtime.lastError;
            },
          );
        }
      } catch {
        // Ignore invalidated extension context errors
      }
      return false;
    }
    return true;
  }

  function triggerFullNativeClick(el) {
    if (!(el instanceof HTMLElement)) return;
    const rect = el.getBoundingClientRect();
    const opts = {
      bubbles: true,
      cancelable: true,
      view: window,
      button: 0,
      buttons: 1,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
    };
    el.dispatchEvent(
      new PointerEvent('pointerdown', { ...opts, pointerId: 1, pointerType: 'mouse', isPrimary: true }),
    );
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(
      new PointerEvent('pointerup', { ...opts, pointerId: 1, pointerType: 'mouse', isPrimary: true }),
    );
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    el.click();
  }

  function triggerNativeSafely(el) {
    isTriggeringNative = true;
    try {
      triggerFullNativeClick(el);
    } finally {
      isTriggeringNative = false;
    }
  }

  // --- Scandinavian Light-Mode Floating Roll Toast (#F8FAFC / #0F172A / #0D9488) ---
  function showRollToast(payload) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'tiny-ext-roll-toast';
      Object.assign(toastEl.style, {
        position: 'fixed',
        right: '16px',
        bottom: '16px',
        zIndex: '2147483647',
        minWidth: '250px',
        maxWidth: '330px',
        padding: '10px 12px',
        borderRadius: '10px',
        fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
        boxShadow: '0 10px 25px rgba(15, 23, 42, 0.16)',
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

    let bodyHtml = '';
    if (isHeal) {
      const hp = payload.healingParts?.[0]?.total ?? payload.total;
      const healFormula = payload.healingParts?.[0]?.formula || payload.formula || 'Heal';
      const healDice = payload.healingParts?.[0]?.diceResults?.length
        ? ` [${payload.healingParts[0].diceResults.join(', ')}]`
        : '';
      bodyHtml = `<div style="font-size:15px;font-weight:800;color:#047857;margin-top:4px;">+${hp} HP <span style="font-size:11px;font-weight:500;">(${healFormula}${healDice})</span></div>`;
    } else if (payload.d20Rolls && payload.d20Rolls.length > 0) {
      const diceStr = payload.d20Rolls
        .map((d) =>
          d.kept
            ? `<strong>${d.value}</strong>`
            : `<span style="text-decoration:line-through;opacity:0.5;">${d.value}</span>`,
        )
        .join(' / ');
      const critTag = payload.isCrit
        ? '<span style="background:#D1FAE5;color:#065F46;padding:1px 5px;border-radius:4px;font-size:10px;font-weight:700;margin-left:5px;">CRIT</span>'
        : payload.isFumble
          ? '<span style="background:#FFE4E6;color:#9F1239;padding:1px 5px;border-radius:4px;font-size:10px;font-weight:700;margin-left:5px;">FUMBLE</span>'
          : '';
      const formulaLine = payload.formula
        ? `<div style="font-size:10.5px;color:#64748B;margin-top:2px;">${payload.formula}</div>`
        : '';
      const dmgHtml =
        payload.damageParts && payload.damageParts.length > 0
          ? `<div style="font-size:11.5px;color:#334155;margin-top:4px;padding-top:4px;border-top:1px solid #E2E8F0;">Damage: <strong>${payload.damageParts[0].total}</strong> ${payload.damageParts[0].type}${payload.isCrit ? ' <strong>(CRIT 2x)</strong>' : ''} <span style="color:#64748B;">(${payload.damageParts[0].formula}${payload.damageParts[0].diceResults?.length ? ` [${payload.damageParts[0].diceResults.join(', ')}]` : ''})</span></div>`
          : '';
      bodyHtml = `<div style="display:flex;align-items:center;justify-content:space-between;margin-top:5px;">
        <span style="font-size:12px;color:#475569;">d20: ${diceStr}${critTag}</span>
        <span style="font-size:18px;font-weight:800;color:#0F172A;">${payload.total}</span>
      </div>${formulaLine}${dmgHtml}`;
    } else if (payload.damageParts && payload.damageParts.length > 0) {
      const part = payload.damageParts[0];
      const dcText = payload.spellMeta?.saveDc
        ? ` · Save DC ${payload.spellMeta.saveDc}${payload.spellMeta.saveAbility ? ` ${payload.spellMeta.saveAbility}` : ''}`
        : '';
      bodyHtml = `<div style="display:flex;align-items:center;justify-content:space-between;margin-top:5px;">
        <span style="font-size:12px;color:#475569;">${part.type}${dcText}</span>
        <span style="font-size:18px;font-weight:800;color:#0F172A;">${part.total}</span>
      </div>
      <div style="font-size:10.5px;color:#64748B;margin-top:2px;">${part.formula}${part.diceResults?.length ? ` [${part.diceResults.join(', ')}]` : ''}</div>`;
    } else {
      bodyHtml = `<div style="font-size:11.5px;color:#475569;margin-top:4px;">Description card sent</div>`;
    }

    toastEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <span style="font-size:12.5px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${payload.title}</span>
        <span style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:999px;background:#CCFBF1;color:#115E59;flex-shrink:0;">Sent to Owlbear</span>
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

  function showBridgeErrorToast(message) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'tiny-ext-roll-toast';
      Object.assign(toastEl.style, {
        position: 'fixed',
        right: '16px',
        bottom: '16px',
        zIndex: '2147483647',
        minWidth: '250px',
        maxWidth: '340px',
        padding: '10px 12px',
        borderRadius: '10px',
        fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
        boxShadow: '0 10px 25px rgba(15, 23, 42, 0.16)',
        pointerEvents: 'none',
      });
      (document.body || document.documentElement).appendChild(toastEl);
    }

    toastEl.style.background = '#FFF1F2';
    toastEl.style.color = '#9F1239';
    toastEl.style.border = '1px solid #F43F5E';
    toastEl.style.opacity = '1';
    toastEl.style.transform = 'translateY(0)';
    toastEl.style.display = 'block';
    toastEl.innerHTML = `
      <div style="font-size:12px;font-weight:700;">TinyExt · Send Failed</div>
      <div style="font-size:11.5px;margin-top:3px;">${message}</div>
    `;

    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (!toastEl) return;
      toastEl.style.opacity = '0';
      toastEl.style.transform = 'translateY(6px)';
      setTimeout(() => {
        if (toastEl) toastEl.style.display = 'none';
      }, 200);
    }, 5000);
  }

  function sendToBridge(rawPayload) {
    if (Date.now() < cooldownUntil) {
      showCooldownToast();
      return;
    }
    const payload = applyDockModifiers(rawPayload);
    const withId = {
      id: payload.id || createUniqueRollId(),
      timestamp: payload.timestamp || Date.now(),
      ...payload,
    };

    if (typeof chrome === 'undefined' || !chrome.runtime?.id) {
      console.error('[TinyExt] Extension context invalidated — refresh this D&D Beyond tab.');
      showBridgeErrorToast('Extension reloaded — refresh this D&D Beyond tab.');
      return;
    }

    showRollToast(withId);
    try {
      chrome.runtime.sendMessage({ type: 'TINY_EXT_ROLL', payload: withId }, (resp) => {
        if (chrome.runtime.lastError) {
          console.warn('[TinyExt] Bridge message error:', chrome.runtime.lastError.message);
          showBridgeErrorToast(`Bridge error: ${chrome.runtime.lastError.message}`);
        } else if (!resp || !resp.ok) {
          const errMsg = resp?.error || 'Local bridge server offline (localhost:5173)';
          console.warn('[TinyExt] Roll POST failed:', errMsg);
          showBridgeErrorToast(errMsg);
        }
      });
    } catch (err) {
      console.error('[TinyExt] sendMessage threw:', err);
      showBridgeErrorToast('Extension reloaded — refresh this D&D Beyond tab.');
    }
  }

  // --- Scandinavian Light-Mode Hover Badge ---
  function ensureHoverBadge() {
    if (hoverBadgeEl) return hoverBadgeEl;
    const el = document.createElement('div');
    el.id = 'tiny-ext-hover-badge';
    Object.assign(el.style, {
      position: 'fixed',
      zIndex: '2147483647',
      pointerEvents: 'none',
      padding: '3px 8px',
      borderRadius: '6px',
      fontSize: '11px',
      fontWeight: '700',
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
      background: '#F8FAFC',
      color: '#0F172A',
      border: '1px solid #0D9488',
      boxShadow: '0 4px 12px rgba(15, 23, 42, 0.14)',
      display: 'none',
      whiteSpace: 'nowrap',
    });
    (document.body || document.documentElement).appendChild(el);
    hoverBadgeEl = el;
    return el;
  }

  function updateHoverBadgePosition() {
    if (!hoveredTarget) {
      if (hoverBadgeEl) hoverBadgeEl.style.display = 'none';
      return;
    }
    const badge = ensureHoverBadge();
    const mode = resolveMode(currentMods);
    const meta = MODE_META[mode];
    badge.textContent = `TinyExt · ${meta.label}`;
    badge.style.borderColor = meta.isDis ? '#F43F5E' : '#0D9488';
    badge.style.background = meta.isDis ? '#FFF1F2' : '#F8FAFC';
    badge.style.color = meta.isDis ? '#9F1239' : '#0F172A';

    const rect = hoveredTarget.getBoundingClientRect();
    badge.style.display = 'block';
    badge.style.left = `${Math.max(8, rect.left + rect.width / 2 - badge.offsetWidth / 2)}px`;
    badge.style.top = `${Math.max(8, rect.top - badge.offsetHeight - 6)}px`;
  }

  document.addEventListener(
    'mouseover',
    (e) => {
      if (!(e.target instanceof Element)) return;
      const target = e.target.closest(ROLL_TARGET_SELECTOR);
      if (target) {
        hoveredTarget = target;
        updateHoverBadgePosition();
      }
    },
    true,
  );

  document.addEventListener(
    'mouseout',
    (e) => {
      if (!hoveredTarget) return;
      const related =
        e.relatedTarget instanceof Element ? e.relatedTarget.closest(ROLL_TARGET_SELECTOR) : null;
      if (related !== hoveredTarget) {
        hoveredTarget = null;
        updateHoverBadgePosition();
      }
    },
    true,
  );

  window.addEventListener('keydown', (e) => {
    currentMods = { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey };
    updateHoverBadgePosition();
  });
  window.addEventListener('keyup', (e) => {
    currentMods = { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey };
    updateHoverBadgePosition();
  });

  function extractRowAttackDetails(iconEl, useTwoHanded = false) {
    const row = iconEl.closest(
      '.ct-combat-attack, .ddbc-combat-attack, .ct-attack-table__row, .ddbc-attack-table__row, .ct-spells-spell, .ddbc-spells-spell',
    );
    if (!row) {
      return { title: 'Attack', toHit: 0, damageDice: null, damageType: 'Damage', isSpell: false };
    }

    const isSpell = row.matches('.ct-spells-spell, .ddbc-spells-spell');
    const titleEl = row.querySelector(
      '.ct-combat-attack__label, .ddbc-combat-attack__label, .ct-combat-attack__name, .ct-spell-name, .ddbc-spell-name, span[class*="styles_spellName"], .ct-spells-spell__name, .ddbc-spells-spell__name',
    );
    const title = extractPrimaryName(titleEl) || (isSpell ? 'Spell' : 'Attack');

    const hitText =
      row
        .querySelector(
          '.ct-combat-attack__tohit, .ddbc-combat-attack__tohit, .ct-spells-spell__tohit, .ddbc-spells-spell__tohit, .ct-signed-number',
        )
        ?.textContent?.trim() || '';
    const hasToHit = /^[+-]\d+$/.test(hitText.replace(/\s+/g, ''));

    const saveText =
      row
        .querySelector(
          '.ct-spells-spell__attacking, .ddbc-spells-spell__attacking, .ct-spells-spell__save, .ddbc-spells-spell__save, .ct-spells-spell__tohit, .ddbc-spells-spell__tohit',
        )
        ?.textContent?.trim() || '';
    const saveMatch = saveText.match(/\b(STR|DEX|CON|INT|WIS|CHA)\b\s*(?:DC\s*)?(\d{1,2})\b/i);
    const saveDcMatch = !saveMatch ? saveText.match(/\bDC\s*(\d{1,2})\b/i) : null;

    const dmgCell = row.querySelector(
      '.ct-combat-attack__damage, .ddbc-combat-attack__damage, .ct-spells-spell__damage, .ddbc-spells-spell__damage, .ct-spells-spell__effect, .ddbc-spells-spell__effect',
    );
    const versatileInfo = getVersatileWeaponInfo(row);
    const isVersatile = versatileInfo.isVersatile;
    const selectedGrip = isVersatile ? (useTwoHanded ? '2H' : getSavedWeaponGrip(title)) : null;
    const dmgOptions = isVersatile ? versatileInfo.options : extractVersatileDamageOptions(dmgCell);
    const activeOpt = isVersatile
      ? (selectedGrip === '2H' ? dmgOptions[1] : dmgOptions[0]) || dmgOptions[0]
      : dmgOptions[0] || null;

    const dmgTypeEl = row.querySelector(
      '.ct-damage-type-icon .ct-tooltip, .ct-damage-type-icon .ddbc-tooltip, .ddbc-damage-type-icon .ddbc-tooltip, .ct-combat-attack__damage [data-original-title], .ddbc-combat-attack__damage [data-original-title], .ct-spells-spell__damage [data-original-title], .ddbc-spells-spell__damage [data-original-title], .ct-spells-spell__effect [data-original-title], .ddbc-spells-spell__effect [data-original-title]',
    );
    const rawDmgType =
      dmgTypeEl?.getAttribute('data-original-title') ||
      dmgTypeEl?.getAttribute('aria-label') ||
      'Damage';
    const baseDamageType = /\baction\b|\breaction\b/i.test(rawDmgType) ? 'Damage' : rawDmgType;
    const damageType = isVersatile && selectedGrip ? `${baseDamageType} (${selectedGrip})` : baseDamageType;

    let spellLevel;
    if (isSpell) {
      const headerText =
        row.closest('.ct-content-group')?.querySelector('.ct-content-group__header-content')?.textContent?.trim() ||
        '';
      if (/cantrip/i.test(headerText)) spellLevel = 0;
      else {
        const lvlM = headerText.match(/(\d+)/);
        if (lvlM) spellLevel = parseInt(lvlM[1], 10);
      }
    }

    const damageGroups = activeOpt ? [{ sides: activeOpt.dieSides, count: activeOpt.diceCount }] : [];
    const damageModifier = activeOpt ? activeOpt.modifier : 0;
    const damageDice = activeOpt
      ? formatDamageFormula(damageGroups, damageModifier, false)
      : null;

    let allDamageButtons = [];
    if (dmgCell) {
      allDamageButtons = Array.from(dmgCell.querySelectorAll('.integrated-dice__container'));
      if (allDamageButtons.length === 0) {
        allDamageButtons = Array.from(dmgCell.querySelectorAll('.ddbc-damage__value, .ct-damage__value'));
      }
      if (allDamageButtons.length === 0) {
        allDamageButtons = Array.from(dmgCell.querySelectorAll('button'));
      }
    }

    return {
      title,
      hasToHit,
      toHit: hasToHit ? parseSignedInt(hitText) : 0,
      damageDice,
      damageGroups,
      damageModifier,
      damageType,
      selectedGrip,
      isVersatile,
      damageButtons: isVersatile ? versatileInfo.damageButtons : allDamageButtons,
      isSpell,
      spellMeta: isSpell
        ? {
            level: spellLevel,
            saveDc: saveMatch ? parseInt(saveMatch[2], 10) : saveDcMatch ? parseInt(saveDcMatch[1], 10) : undefined,
            saveAbility: saveMatch ? saveMatch[1].toUpperCase() : undefined,
          }
        : undefined,
    };
  }

  function extractContextFromElement(target) {
    const isDamage = Boolean(
      target.closest(
        '.ct-combat-attack__damage, .ddbc-combat-attack__damage, .ct-spells-spell__damage, .ddbc-spells-spell__damage',
      ),
    );

    const atkEl = target.closest(
      '.ct-combat-attack, .ddbc-combat-attack, .ct-attack-table__row, .ddbc-attack-table__row',
    );
    if (atkEl) {
      const title =
        extractPrimaryName(
          atkEl.querySelector('.ct-combat-attack__label, .ddbc-combat-attack__label, .ct-combat-attack__name'),
        ) || 'Attack';
      const dmgTypeEl = atkEl.querySelector(
        '.ct-damage-type-icon .ct-tooltip, .ct-damage-type-icon .ddbc-tooltip, .ddbc-damage-type-icon .ddbc-tooltip, .ct-combat-attack__damage [data-original-title], .ddbc-combat-attack__damage [data-original-title]',
      );
      const rawDmgType =
        dmgTypeEl?.getAttribute('data-original-title') ||
        dmgTypeEl?.getAttribute('aria-label') ||
        'Damage';
      const dmgType = /\baction\b|\breaction\b|\bmastery\b/i.test(rawDmgType) ? 'Damage' : rawDmgType;
      const notesText =
        atkEl.querySelector('.ct-combat-attack__notes, .ddbc-combat-attack__notes')?.textContent || '';
      const isVersatile = /\bversatile\b/i.test(notesText);
      let gripSuffix = '';
      if (isDamage && isVersatile) {
        const dmgBtn = target.closest('.integrated-dice__container, .ddbc-damage__value, .ct-damage__value');
        const allBtns = Array.from(
          atkEl.querySelectorAll(
            '.ct-combat-attack__damage .integrated-dice__container, .ddbc-combat-attack__damage .integrated-dice__container',
          ),
        );
        const idx = dmgBtn ? allBtns.indexOf(dmgBtn) : 0;
        gripSuffix = idx === 1 ? ' (2H)' : ' (1H)';
      }
      return {
        title: isDamage ? `${title} (Damage)` : title,
        category: isHealingTitle(title) ? 'healing' : isDamage ? 'damage' : 'attack',
        expectedDamageType: `${dmgType}${gripSuffix}`,
        flatModifier: 0,
      };
    }

    const spellEl = target.closest('.ct-spells-spell, .ddbc-spells-spell');
    if (spellEl) {
      const title =
        extractPrimaryName(
          spellEl.querySelector(
            '.ct-spell-name, .ddbc-spell-name, span[class*="styles_spellName"], .ct-spells-spell__name, .ddbc-spells-spell__name',
          ),
        ) || 'Spell';
      return {
        title,
        category: isHealingTitle(title) ? 'healing' : isDamage ? 'damage' : 'spell',
      };
    }

    const saveEl = target.closest('.ct-saving-throws-summary__ability, .ddbc-saving-throws-summary__ability');
    if (saveEl) {
      const abil =
        saveEl.querySelector('.ct-saving-throws-summary__ability-name, .ddbc-saving-throws-summary__ability-name')
          ?.textContent?.trim() || 'Save';
      const modText =
        saveEl.querySelector(
          '.ct-saving-throws-summary__ability-modifier, .ddbc-saving-throws-summary__ability-modifier, .ct-signed-number, .ddbc-signed-number',
        )?.textContent?.trim() || '+0';
      return { title: `${abil} Save`, category: 'save', flatModifier: parseSignedInt(modText) };
    }

    const skillEl = target.closest('.ct-skills__item, .ddbc-skills__item');
    if (skillEl) {
      const skill =
        skillEl.querySelector('.ct-skills__col--skill, .ddbc-skills__col--skill')?.textContent?.trim() || 'Skill';
      const modText =
        skillEl.querySelector('.ct-skills__col--modifier, .ddbc-skills__col--modifier, .ct-signed-number, .ddbc-signed-number')
          ?.textContent?.trim() || '+0';
      return { title: skill, category: 'skill', flatModifier: parseSignedInt(modText) };
    }

    const initEl = target.closest(
      '.ct-initiative-box, .ddbc-initiative-box, .ct-combat__summary-group--initiative, .ct-combat-tablet__extra--initiative',
    );
    if (initEl) {
      const modText =
        initEl.querySelector('.ct-signed-number, .ddbc-signed-number, span[class*="styles_numberDisplay"]')
          ?.textContent?.trim() || '+0';
      return { title: 'Initiative', category: 'initiative', flatModifier: parseSignedInt(modText) };
    }

    const deathEl = target.closest(
      '.ct-health-summary__deathsaves, .ct-health-manager__deathsaves, div[class*="styles_deathSaves"], .ct-status-summary-mobile__deathsaves-group',
    );
    if (deathEl) {
      return { title: 'Death Save', category: 'save', flatModifier: 0 };
    }

    const abilEl = target.closest('.ct-ability-summary, .ddbc-ability-summary');
    if (abilEl) {
      const abil =
        extractPrimaryName(
          abilEl.querySelector('.ct-ability-summary__heading, .ddbc-ability-summary__heading'),
        ) || 'Ability';
      const modCandidates = [
        abilEl.querySelector(
          '.ct-ability-summary__secondary .ct-signed-number, .ct-ability-summary__secondary .ddbc-signed-number, .ct-ability-summary__secondary span[class*="styles_numberDisplay"]',
        ),
        abilEl.querySelector(
          '.ct-ability-summary__primary .ct-signed-number, .ct-ability-summary__primary .ddbc-signed-number, .ct-ability-summary__primary span[class*="styles_numberDisplay"]',
        ),
      ];
      const modEl = modCandidates.find((el) => /^[+-]\s*\d+$/.test(el?.textContent?.trim() || ''));
      const modText = modEl?.textContent?.trim() || '+0';
      return { title: `${abil} Check`, category: 'skill', flatModifier: parseSignedInt(modText) };
    }

    return { title: 'Roll', category: 'attack', flatModifier: 0 };
  }

  // --- Capture-Phase Interception on window (pointerdown + click) ---
  function handleTargetPointerDown(e) {
    if (isTriggeringNative) return;
    if (e.button !== 0) return;
    if (!(e.target instanceof Element)) return;
    if (e.target.closest('.tiny-ext-vtt-btn') || e.target.closest('.tiny-ext-grip-toggle')) return;

    const rawAttackIcon = e.target.closest(ATTACK_ICON_SELECTOR);
    const rawToHitTrigger = !rawAttackIcon ? e.target.closest(TO_HIT_SELECTOR) : null;
    let iconTrigger = rawAttackIcon;
    let preExtractedDetails = null;
    if (!iconTrigger && rawToHitTrigger) {
      const candidateDetails = extractRowAttackDetails(rawToHitTrigger, Boolean(e.altKey));
      if (candidateDetails.hasToHit) {
        iconTrigger = rawToHitTrigger;
        preExtractedDetails = candidateDetails;
      }
    }

    if (iconTrigger) {
      handledPointerDown = true;
      swallowEvent(e);

      // 200ms per-button click debounce to prevent accidental double-pointerdown/click
      const lastAt = lastTriggerClickMap.get(iconTrigger) || 0;
      if (Date.now() - lastAt < CLICK_DEBOUNCE_MS) {
        return;
      }
      lastTriggerClickMap.set(iconTrigger, Date.now());

      rateRecordedOnPointerDown = true;
      if (!checkAndRecordRollRate()) return;

      const details = preExtractedDetails || extractRowAttackDetails(iconTrigger, Boolean(e.altKey));
      const mode = resolveMode(e, iconTrigger);
      const d20Count = mode === 'normal' ? 1 : 2;
      const dmgGroups = details.damageGroups || [];
      const dmgMod = details.damageModifier ?? 0;

      console.log('[TinyExt] Attack/Spell trigger pointerdown matched:', details.title, mode, details.selectedGrip || '');

      if (isHealingTitle(details.title) || /heal/i.test(details.damageType)) {
        const healGroups = dmgGroups.length > 0 ? dmgGroups : [{ sides: 4, count: 1 }];
        void rollOnDndBeyond(healGroups, {
          title: details.title,
          category: 'healing',
          advantageMode: 'normal',
          flatModifier: dmgMod,
          damageGroups: healGroups,
          damageFormula: details.damageDice || '',
          spellMeta: details.spellMeta,
        });
        return;
      }

      // Save / Direct Damage Action or Spell (NO To-Hit roll -> never roll d20)
      if (!details.hasToHit && dmgGroups.length > 0) {
        void rollOnDndBeyond(dmgGroups, {
          title: details.title,
          category: details.isSpell ? 'spell' : 'damage',
          advantageMode: 'normal',
          damageModifier: dmgMod,
          damageGroups: dmgGroups,
          damageFormula: details.damageDice || '',
          expectedDamageType: details.damageType,
          spellMeta: details.spellMeta,
          isSaveDamageSpell: true,
        });
        return;
      }

      if (!details.hasToHit) {
        return;
      }

      // Weapon & Spell Attacks: trigger native Hit + Damage buttons (selecting damageButtons[1] for 2H Versatile)
      const row = iconTrigger.closest(
        '.ct-combat-attack, .ddbc-combat-attack, .ct-attack-table__row, .ddbc-attack-table__row, .ct-spells-spell, .ddbc-spells-spell',
      );
      const hitBtn = row?.querySelector(
        '.ct-combat-attack__tohit .integrated-dice__container, .ddbc-combat-attack__tohit .integrated-dice__container, .ct-combat-attack__tohit button, .ddbc-combat-attack__tohit button, .ct-spells-spell__tohit .integrated-dice__container, .ddbc-spells-spell__tohit .integrated-dice__container, .ct-spells-spell__tohit button, .ddbc-spells-spell__tohit button',
      );
      const targetDmgBtn =
        details.isVersatile && details.selectedGrip === '2H'
          ? details.damageButtons?.[1]
          : details.damageButtons?.[0];

      if (hitBtn instanceof HTMLElement && targetDmgBtn instanceof HTMLElement) {
        pruneExpiredInFlight();
        const isAdvOrDis = mode !== 'normal';
        const flightEntry = {
          id: createUniqueRollId(),
          normalizedTitle: normalizeRollTitle(details.title),
          title: details.title,
          category: details.isSpell ? 'spell' : 'attack',
          characterId: getCharacterId(),
          characterName: getCharacterName(),
          grip: details.selectedGrip || null,
          isAdv: mode === 'advantage',
          isDis: mode === 'disadvantage',
          advantageMode: mode,
          flatModifier: details.toHit,
          damageModifier: dmgMod,
          damageGroups: dmgGroups,
          damageFormula: details.damageDice || '',
          expectedDamageType: details.damageType,
          spellMeta: details.spellMeta,
          expectedParts: ['attack', 'damage'],
          capturedAttack: null,
          capturedDamage: null,
          createdAt: Date.now(),
          expiresAt: Date.now() + (isAdvOrDis ? 8000 : 5000),
          emitted: false,
          flushTimer: null,
        };
        flightEntry.flushTimer = setTimeout(() => {
          emitInFlightAttack(flightEntry);
        }, isAdvOrDis ? 6500 : 3000);
        inFlightAttacks.push(flightEntry);
        pendingContext = null;

        if (mode === 'normal') {
          triggerNativeSafely(hitBtn);
          setTimeout(() => {
            triggerNativeSafely(targetDmgBtn);
          }, 320);
          return;
        }

        void rollOnDndBeyond([{ sides: 20, count: 2 }], {
          title: details.title,
          category: details.isSpell ? 'spell' : 'attack',
          advantageMode: mode,
          flatModifier: details.toHit,
          damageModifier: dmgMod,
          damageGroups: dmgGroups,
          damageFormula: details.damageDice || '',
          expectedDamageType: details.damageType,
          spellMeta: details.spellMeta,
          keepPendingAttack: true,
        }).then(() => {
          setTimeout(() => {
            triggerNativeSafely(targetDmgBtn);
            if (!flightEntry.emitted) {
              if (flightEntry.flushTimer) clearTimeout(flightEntry.flushTimer);
              flightEntry.flushTimer = setTimeout(() => {
                emitInFlightAttack(flightEntry);
              }, 2600);
            }
          }, 450);
        });
        return;
      }

      const diceGroups = [{ sides: 20, count: d20Count }, ...dmgGroups];
      void rollOnDndBeyond(diceGroups, {
        title: details.title,
        category: details.isSpell ? 'spell' : 'attack',
        advantageMode: mode,
        flatModifier: details.toHit,
        damageModifier: dmgMod,
        damageGroups: dmgGroups,
        damageFormula: details.damageDice || '',
        expectedDamageType: details.damageType,
        spellMeta: details.spellMeta,
      });
      return;
    }

    const trigger = e.target.closest(ROLL_TARGET_SELECTOR);
    if (!trigger) return;

    const advantageMode = resolveMode(e, trigger);
    const ctx = extractContextFromElement(trigger);

    if (
      ctx.category === 'save' &&
      /^(con|constitution)\b/i.test(ctx.title) &&
      hasWarCasterFeat() &&
      typeof openWarCasterPromptFn === 'function'
    ) {
      handledPointerDown = true;
      swallowEvent(e);
      openWarCasterPromptFn(ctx);
      return;
    }

    rateRecordedOnPointerDown = true;
    if (!checkAndRecordRollRate()) {
      handledPointerDown = true;
      swallowEvent(e);
      return;
    }

    if (advantageMode !== 'normal' && ctx.category !== 'damage' && ctx.category !== 'healing') {
      handledPointerDown = true;
      swallowEvent(e);

      console.log('[TinyExt] Roll trigger Adv/Dis pointerdown matched:', ctx.title, advantageMode);

      void rollOnDndBeyond([{ sides: 20, count: 2 }], {
        title: ctx.title,
        category: ctx.category,
        advantageMode,
        flatModifier: ctx.flatModifier ?? 0,
      });
    } else {
      pendingContext = {
        rollId: createUniqueRollId(),
        characterId: getCharacterId(),
        characterName: getCharacterName(),
        title: ctx.title,
        category: ctx.category,
        advantageMode,
        flatModifier: ctx.flatModifier ?? 0,
        expectedDamageType: ctx.expectedDamageType,
        damageParts: [],
      };
      if (pendingTimer) clearTimeout(pendingTimer);
      pendingTimer = setTimeout(() => {
        pendingContext = null;
      }, 4000);
    }
  }

  function blockDrawerIfHandled(e) {
    if (isTriggeringNative) return;
    if (e.button !== 0) return;
    if (!(e.target instanceof Element)) return;

    if (handledPointerDown || e.target.closest(ATTACK_ICON_SELECTOR)) {
      swallowEvent(e);
      handledPointerDown = false;
      rateRecordedOnPointerDown = false;
      return;
    }

    if (e.target.closest('.tiny-ext-vtt-btn') || e.target.closest('.tiny-ext-grip-toggle')) return;

    const trigger = e.target.closest(ROLL_TARGET_SELECTOR);
    if (!trigger) return;

    if (!rateRecordedOnPointerDown && !checkAndRecordRollRate()) {
      swallowEvent(e);
      return;
    }
    rateRecordedOnPointerDown = false;

    if (Date.now() < cooldownUntil) {
      swallowEvent(e);
      showCooldownToast();
      return;
    }

    const advantageMode = resolveMode(e, trigger);
    const ctx = extractContextFromElement(trigger);

    if (advantageMode !== 'normal' && ctx.category !== 'damage' && ctx.category !== 'healing') {
      swallowEvent(e);
      return;
    }

    pendingContext = {
      rollId: createUniqueRollId(),
      characterId: getCharacterId(),
      characterName: getCharacterName(),
      title: ctx.title,
      category: ctx.category,
      advantageMode,
      flatModifier: ctx.flatModifier ?? 0,
      expectedDamageType: ctx.expectedDamageType,
      damageParts: [],
    };

    if (pendingTimer) clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => {
      pendingContext = null;
    }, 4000);
  }

  window.addEventListener('pointerdown', handleTargetPointerDown, true);
  window.addEventListener('click', blockDrawerIfHandled, true);

  // --- Listen to MAIN-World Game Log WebSocket / Message Broker Events ---
  window.addEventListener('message', (ev) => {
    if (ev.source !== window) return;
    const data = ev.data;
    if (!data || data.__tiny_ext_ddb_roll__ !== true || !data.message) return;

    const msg = data.message;
    const msgId = msg.id || msg.data?.rollId || `${msg.dateTime || Date.now()}`;
    const mbRolls = Array.isArray(msg.data?.rolls) ? msg.data.rolls : [];
    if (mbRolls.length === 0) return;

    const allFaces = [];
    const d20Faces = [];
    const otherFaces = [];
    const otherGroupsFromBroker = [];
    let constantFromBroker = 0;
    let totalFromBroker = 0;

    for (const r of mbRolls) {
      if (typeof r?.result?.total === 'number') {
        totalFromBroker += r.result.total;
      }
      if (typeof r?.diceNotation?.constant === 'number') {
        constantFromBroker += r.diceNotation.constant;
      }
      const sets = Array.isArray(r?.diceNotation?.set) ? r.diceNotation.set : [];
      for (const s of sets) {
        const dieType = String(s?.dieType || '').toLowerCase();
        const sides = parseInt(dieType.replace(/^d/i, ''), 10);
        const diceArr = Array.isArray(s?.dice) ? s.dice : [];
        const values = [];
        for (const d of diceArr) {
          const v = parseInt(d?.dieValue, 10);
          if (!Number.isFinite(v)) continue;
          allFaces.push(v);
          values.push(v);
          if (dieType === 'd20') d20Faces.push(v);
          else otherFaces.push(v);
        }
        if (dieType !== 'd20' && Number.isFinite(sides) && values.length > 0) {
          otherGroupsFromBroker.push({ sides, count: values.length });
        }
      }
    }

    const ctx = pendingContext;
    const title = ctx?.title || msg.data?.action || 'D&D Beyond Roll';
    const sig = `${title}:${allFaces.join(',')}:${totalFromBroker}`;
    if (isDuplicateMessage(msgId, sig)) return;

    if (ctx?.category === 'healing' || isHealingTitle(title)) {
      const healMod = ctx?.flatModifier ?? constantFromBroker;
      const healGroups = ctx?.damageGroups?.length > 0 ? ctx.damageGroups : otherGroupsFromBroker;
      const healTotal =
        totalFromBroker || Math.max(0, allFaces.reduce((a, b) => a + b, 0) + healMod);
      const healFormula =
        healGroups.length > 0
          ? formatDamageFormula(healGroups, healMod, false)
          : `${allFaces.length || 1}d4${formatModSuffix(healMod)}`;
      sendToBridge({
        id: ctx?.rollId || msgId,
        characterId: ctx?.characterId || getCharacterId(),
        characterName: ctx?.characterName || getCharacterName(),
        title,
        category: 'healing',
        advantageMode: 'normal',
        formula: healFormula,
        d20Rolls: [],
        diceResults: allFaces,
        total: healTotal,
        isCrit: false,
        isFumble: false,
        damageParts: [],
        healingParts: [{ formula: healFormula, diceResults: allFaces, total: healTotal }],
        spellMeta: ctx?.spellMeta,
        whisper: false,
      });
      pendingContext = null;
      return;
    }

    if (ctx?.isSaveDamageSpell) {
      const dmgMod = ctx.damageModifier ?? constantFromBroker;
      const dmgGroups = ctx.damageGroups?.length > 0 ? ctx.damageGroups : otherGroupsFromBroker;
      const dmgTotal = Math.max(0, allFaces.reduce((a, b) => a + b, 0) + dmgMod);
      const dmgFormula =
        dmgGroups.length > 0
          ? formatDamageFormula(dmgGroups, dmgMod, false)
          : ctx.damageFormula || `${allFaces.length}d6`;
      sendToBridge({
        id: ctx.rollId || msgId,
        characterId: ctx.characterId || getCharacterId(),
        characterName: ctx.characterName || getCharacterName(),
        title,
        category: ctx.category || 'spell',
        advantageMode: 'normal',
        formula: dmgFormula,
        d20Rolls: [],
        diceResults: allFaces,
        total: dmgTotal,
        isCrit: false,
        isFumble: false,
        damageParts: [
          {
            formula: dmgFormula,
            diceResults: allFaces,
            total: dmgTotal,
            type: ctx.expectedDamageType || 'Damage',
          },
        ],
        spellMeta: ctx.spellMeta,
        whisper: false,
      });
      pendingContext = null;
      return;
    }

    // --- Keyed In-Flight Suppression Queue (prevents race conditions under rapid clicks) ---
    const incomingActionTitle = msg.data?.action || '';
    if (d20Faces.length > 0 && otherFaces.length === 0) {
      const slot = findInFlightSlot(incomingActionTitle, 'attack');
      if (slot) {
        slot.expectedParts = slot.expectedParts.filter((p) => p !== 'attack');
        slot.capturedAttack = {
          d20Faces,
          mode: slot.advantageMode || (d20Faces.length === 2 ? 'advantage' : 'normal'),
          totalFromBroker,
        };
        if (slot.capturedDamage || slot.expectedParts.length === 0) {
          emitInFlightAttack(slot);
        }
        return;
      }
    }

    if (otherFaces.length > 0 && d20Faces.length === 0) {
      const slot = findInFlightSlot(incomingActionTitle, 'damage');
      if (slot) {
        slot.expectedParts = slot.expectedParts.filter((p) => p !== 'damage');
        slot.capturedDamage = {
          otherFaces,
          otherGroupsFromBroker,
          constantFromBroker,
        };
        if (slot.capturedAttack && slot.expectedParts.length === 0) {
          emitInFlightAttack(slot);
        }
        return;
      }
    }

    const mode = ctx?.advantageMode || (d20Faces.length === 2 ? 'advantage' : 'normal');
    const keepHigh = mode !== 'disadvantage';
    let keptIdx = 0;
    if (d20Faces.length >= 2 && (keepHigh ? d20Faces[1] > d20Faces[0] : d20Faces[1] < d20Faces[0])) {
      keptIdx = 1;
    }

    const d20Rolls = d20Faces.map((value, idx) => ({ value, kept: idx === keptIdx }));
    const keptDie = d20Rolls[keptIdx]?.value ?? 0;
    const isCrit = keptDie === 20;
    const flatMod = ctx?.flatModifier ?? 0;
    const attackTotal =
      d20Rolls.length > 0
        ? ctx?.isMultiDieCustom
          ? keptDie + flatMod
          : totalFromBroker || keptDie + flatMod
        : totalFromBroker;

    const d20Formula = d20Rolls.length > 0 ? formatD20Formula(mode, flatMod) : ctx?.damageFormula || '';

    const damageParts = [];
    if (otherFaces.length > 0) {
      let dmgFaces = [...otherFaces];
      // Critical Hit Damage Doubling: double damage dice count on nat 20 (keep flat modifier un-doubled)
      if (isCrit && ctx?.damageGroups?.length > 0) {
        for (const g of ctx.damageGroups) {
          for (let i = 0; i < g.count; i++) {
            dmgFaces.push(rollDieCrypto(g.sides));
          }
        }
      } else if (isCrit) {
        // Fallback if damageGroups wasn't attached: roll same number of extra dice matching observed count
        for (const face of otherFaces) {
          const guessedSides = face <= 4 ? 4 : face <= 6 ? 6 : face <= 8 ? 8 : face <= 10 ? 10 : 12;
          dmgFaces.push(rollDieCrypto(guessedSides));
        }
      }

      const dmgGroups = ctx?.damageGroups?.length > 0 ? ctx.damageGroups : otherGroupsFromBroker;
      const dmgMod = ctx?.damageModifier ?? constantFromBroker;
      const dmgTotal = Math.max(0, dmgFaces.reduce((a, b) => a + b, 0) + dmgMod);
      const dmgFormula =
        dmgGroups.length > 0
          ? formatDamageFormula(dmgGroups, dmgMod, isCrit)
          : ctx?.damageFormula || `${dmgFaces.length}d6`;

      damageParts.push({
        formula: dmgFormula,
        diceResults: dmgFaces,
        total: dmgTotal,
        type: ctx?.expectedDamageType || 'Damage',
      });
    }

    sendToBridge({
      id: ctx?.rollId || msgId,
      characterId: ctx?.characterId || getCharacterId(),
      characterName: ctx?.characterName || getCharacterName(),
      title,
      category: ctx?.category || (d20Rolls.length > 0 ? 'attack' : 'damage'),
      advantageMode: mode,
      formula: d20Formula,
      d20Rolls,
      diceResults: d20Rolls.length > 0 ? d20Faces : allFaces,
      total: attackTotal,
      isCrit,
      isFumble: keptDie === 1,
      damageParts,
      spellMeta: ctx?.spellMeta,
      whisper: false,
    });
    pendingContext = null;
  });

  // --- Secondary Fallback: Observe document.body Toast / Game Log ---
  function parseDiceNotification(node) {
    if (!(node instanceof Element)) return;
    if (processedLogNodes.has(node)) return;

    const notif = node.matches(
      '.noty_bar, .ct-dice-notification, .ddbc-dice-notification, [class*="dice-notification"], [class*="GameLogEntry"], li[class*="GameLog"], [data-testid*="game-log"] li',
    )
      ? node
      : node.querySelector(
          '.noty_bar, .ct-dice-notification, .ddbc-dice-notification, [class*="dice-notification"], [class*="GameLogEntry"], li[class*="GameLog"], [data-testid*="game-log"] li',
        );

    if (!notif || processedLogNodes.has(notif)) return;

    const totalEl = notif.querySelector(
      '.dice_notification_controls__result, .ct-dice-notification__result, [class*="total"], [class*="Total"], [class*="result"]',
    );
    const breakdownEl = notif.querySelector(
      '.dice_notification_controls__breakdown, .ct-dice-notification__breakdown, [class*="breakdown"], [class*="Breakdown"], [class*="dice"]',
    );
    const titleEl = notif.querySelector(
      '.dice_notification_controls__title, .ct-dice-notification__title, [class*="title"], [class*="Title"]',
    );

    const totalNum = parseInt(totalEl?.textContent?.trim() || '', 10);
    if (!Number.isFinite(totalNum)) return;

    processedLogNodes.add(notif);
    pruneExpiredInFlight();
    if (inFlightAttacks.length > 0 || !pendingContext) return;

    const ctx = pendingContext;
    const breakdownText = breakdownEl?.textContent?.trim() || '';
    const rawFaces = (breakdownText.match(/\d+/g) || []).map((n) => parseInt(n, 10));
    const fallbackSig = `${ctx.title}:${rawFaces.join(',')}:${totalNum}`;
    if (isDuplicateMessage(null, fallbackSig)) return;

    if (ctx.isMultiDieCustom && Array.isArray(ctx.diceGroups)) {
      if (ctx.category === 'healing') {
        const healSum = rawFaces.reduce((a, b) => a + b, 0) + (ctx.flatModifier ?? 0);
        sendToBridge({
          id: ctx.rollId,
          characterId: ctx.characterId,
          characterName: ctx.characterName,
          title: ctx.title,
          category: 'healing',
          advantageMode: 'normal',
          d20Rolls: [],
          total: healSum || totalNum,
          isCrit: false,
          isFumble: false,
          damageParts: [],
          healingParts: [{ formula: breakdownText || String(totalNum), total: healSum || totalNum }],
          whisper: false,
        });
        pendingContext = null;
        return;
      }

      const d20Count = ctx.diceGroups[0]?.sides === 20 ? ctx.diceGroups[0].count : 1;
      const d20Values = rawFaces.slice(0, d20Count);
      const dmgValues = rawFaces.slice(d20Count);

      const mode = ctx.advantageMode || 'normal';
      const keepHigh = mode !== 'disadvantage';
      let keptIdx = 0;
      if (d20Values.length >= 2 && (keepHigh ? d20Values[1] > d20Values[0] : d20Values[1] < d20Values[0])) {
        keptIdx = 1;
      }

      const d20Rolls = (d20Values.length > 0 ? d20Values : [Math.min(20, Math.max(1, totalNum))]).map(
        (value, idx) => ({ value, kept: idx === keptIdx }),
      );
      const keptDie = d20Rolls[keptIdx]?.value ?? 0;
      const attackTotal = keptDie + (ctx.flatModifier ?? 0);

      const damageParts = [];
      if (dmgValues.length > 0) {
        const dmgTotal = dmgValues.reduce((a, b) => a + b, 0) + (ctx.damageModifier ?? 0);
        damageParts.push({
          formula: ctx.damageFormula || `${dmgValues.length}d?`,
          total: Math.max(0, dmgTotal),
          type: ctx.expectedDamageType || 'Damage',
        });
      }

      sendToBridge({
        id: ctx.rollId,
        characterId: ctx.characterId,
        characterName: ctx.characterName,
        title: ctx.title,
        category: ctx.category,
        advantageMode: mode,
        d20Rolls,
        total: attackTotal,
        isCrit: keptDie === 20,
        isFumble: keptDie === 1,
        damageParts,
        whisper: false,
      });
      pendingContext = null;
      return;
    }

    if (ctx.category === 'healing') {
      sendToBridge({
        id: ctx.rollId,
        characterId: ctx.characterId,
        characterName: ctx.characterName,
        title: ctx.title,
        category: 'healing',
        advantageMode: 'normal',
        d20Rolls: [],
        total: totalNum,
        isCrit: false,
        isFumble: false,
        damageParts: [],
        healingParts: [{ formula: breakdownText || String(totalNum), total: totalNum }],
        whisper: false,
      });
      pendingContext = null;
      return;
    }

    const faceValues = rawFaces.slice(0, 2).filter((n) => n >= 1 && n <= 20);
    const isDamageNotif = /damage/i.test(titleEl?.textContent || '') || /damage/i.test(notif.textContent || '');

    if (isDamageNotif && ctx.category !== 'damage') {
      ctx.damageParts.push({
        formula: breakdownText || String(totalNum),
        total: totalNum,
        type: ctx.expectedDamageType || 'Damage',
      });
      return;
    }

    if (ctx.category === 'damage') {
      sendToBridge({
        id: ctx.rollId,
        characterId: ctx.characterId,
        characterName: ctx.characterName,
        title: ctx.title,
        category: 'damage',
        advantageMode: 'normal',
        d20Rolls: [],
        total: totalNum,
        isCrit: false,
        isFumble: false,
        damageParts: [
          {
            formula: breakdownText || String(totalNum),
            total: totalNum,
            type: ctx.expectedDamageType || 'Damage',
          },
        ],
        whisper: false,
      });
      pendingContext = null;
      return;
    }

    const mode = ctx.advantageMode || 'normal';
    const keepHigh = mode !== 'disadvantage';
    const d20Values = faceValues.length > 0 ? faceValues : [Math.min(20, Math.max(1, totalNum))];
    let keptIdx = 0;
    if (d20Values.length === 2 && (keepHigh ? d20Values[1] > d20Values[0] : d20Values[1] < d20Values[0])) {
      keptIdx = 1;
    }

    const d20Rolls = d20Values.map((value, idx) => ({
      value,
      kept: idx === keptIdx,
    }));
    const keptDie = d20Rolls[keptIdx]?.value ?? 0;

    setTimeout(() => {
      sendToBridge({
        id: ctx.rollId,
        characterId: ctx.characterId,
        characterName: ctx.characterName,
        title: ctx.title,
        category: ctx.category,
        advantageMode: mode,
        d20Rolls,
        total: totalNum,
        isCrit: keptDie === 20,
        isFumble: keptDie === 1,
        damageParts: ctx.damageParts || [],
        whisper: false,
      });
      pendingContext = null;
    }, 180);
  }

  function injectShowOnVttButtons() {
    const detailHeaders = document.querySelectorAll(
      '.ct-sidebar__heading, .ct-spell-detail__header, .ct-feature-detail__header, .ct-item-detail__header',
    );
    detailHeaders.forEach((header) => {
      if (header.querySelector('.tiny-ext-vtt-btn')) return;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tiny-ext-vtt-btn';
      btn.textContent = 'Show on VTT';
      Object.assign(btn.style, {
        marginLeft: '8px',
        padding: '3px 8px',
        borderRadius: '6px',
        border: '1px solid #0D9488',
        background: '#F8FAFC',
        color: '#0F766E',
        fontSize: '11px',
        fontWeight: '700',
        cursor: 'pointer',
      });

      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const lastAt = lastTriggerClickMap.get(btn) || 0;
        if (Date.now() - lastAt < CLICK_DEBOUNCE_MS) {
          return;
        }
        lastTriggerClickMap.set(btn, Date.now());
        if (!checkAndRecordRollRate()) {
          return;
        }
        const portal = header.closest('.ct-sidebar__portal, .ct-sidebar__inner') || document;
        const title = header.textContent?.replace('Show on VTT', '').trim() || 'Details';
        const descEl = portal.querySelector(
          '.ct-spell-detail__description, .ct-feature-detail__description, .ct-item-detail__description, .ddbc-html-content',
        );
        const description = descEl?.textContent?.trim() || 'Sent from D&D Beyond.';
        const isSpell = Boolean(portal.querySelector('.ct-spell-detail, .ct-spell-detail__description'));
        const isItem = Boolean(portal.querySelector('.ct-item-detail, .ct-item-detail__description'));

        sendToBridge({
          id: createUniqueRollId(),
          characterId: getCharacterId(),
          characterName: getCharacterName(),
          title,
          category: isSpell ? 'spell' : isItem ? 'item' : 'feature',
          advantageMode: 'normal',
          d20Rolls: [],
          total: 0,
          isCrit: false,
          isFumble: false,
          damageParts: [],
          description: description.slice(0, 800),
          whisper: false,
        });
      });

      header.appendChild(btn);
    });
  }

  // --- Strict 1H | 2H Glassmorphic Segmented Pill Inside Notes Cell on Versatile Weapons ---
  let currentTiny20Theme = 'dark';
  let dockRootEl = null;
  let dockHostEl = null;
  let warCasterBackdropEl = null;
  let openWarCasterPromptFn = null;

  const warCasterCache = new Map();
  const warCasterInFlight = new Set();

  function detectWarCasterInDom() {
    const headings = document.querySelectorAll(
      '.ct-feature-snippet__heading, .ddbc-feature-snippet__heading, .ct-features__list [class*="heading" i], [class*="feat" i] [class*="heading" i], [class*="trait" i] [class*="heading" i]',
    );
    for (const el of headings) {
      if (/\bwar\s*caster\b/i.test(el.textContent || '')) {
        return true;
      }
    }
    return false;
  }

  function refreshWarCasterStatus() {
    const charId = getCharacterId();
    if (!charId) return;
    if (detectWarCasterInDom()) {
      warCasterCache.set(charId, true);
      return;
    }
    if (warCasterCache.has(charId) || warCasterInFlight.has(charId)) return;
    warCasterInFlight.add(charId);
    try {
      chrome.runtime?.sendMessage?.({ type: 'CHECK_WAR_CASTER', characterId: charId }, (res) => {
        void chrome.runtime?.lastError;
        warCasterInFlight.delete(charId);
        const found = Boolean(res?.hasWarCaster) || detectWarCasterInDom();
        warCasterCache.set(charId, found);
      });
    } catch {
      warCasterInFlight.delete(charId);
    }
  }

  function hasWarCasterFeat() {
    const charId = getCharacterId();
    if (detectWarCasterInDom()) {
      if (charId) warCasterCache.set(charId, true);
      return true;
    }
    return charId ? warCasterCache.get(charId) === true : false;
  }

  refreshWarCasterStatus();

  function applyTiny20Theme(theme) {
    const nextTheme = theme === 'light' ? 'light' : 'dark';
    currentTiny20Theme = nextTheme;
    if (dockHostEl) {
      dockHostEl.dataset.theme = nextTheme;
    }
    if (dockRootEl) {
      dockRootEl.classList.toggle('theme-light', nextTheme === 'light');
      dockRootEl.classList.toggle('theme-dark', nextTheme !== 'light');
    }
    if (warCasterBackdropEl) {
      warCasterBackdropEl.classList.toggle('theme-light', nextTheme === 'light');
      warCasterBackdropEl.classList.toggle('theme-dark', nextTheme !== 'light');
    }
    const toggles = document.querySelectorAll('.tiny20-handed-toggle');
    toggles.forEach((el) => {
      el.classList.toggle('tiny20-theme-light', nextTheme === 'light');
      el.classList.toggle('tiny20-theme-dark', nextTheme !== 'light');
    });
    console.log('[Tiny20-Theme] DDB applied:', nextTheme, 'toggles:', toggles.length);
  }

  try {
    window.__tiny20SetTheme = (t) => applyTiny20Theme(t);
  } catch {
    // Ignore global assignment errors
  }

  try {
    if (chrome?.storage?.local) {
      chrome.storage.local.get(['tiny20_theme'], (res) => {
        applyTiny20Theme(res?.tiny20_theme === 'light' ? 'light' : 'dark');
      });
    }
    if (chrome?.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.tiny20_theme) {
          applyTiny20Theme(changes.tiny20_theme.newValue === 'light' ? 'light' : 'dark');
        }
      });
    }
    if (chrome?.runtime?.onMessage) {
      chrome.runtime.onMessage.addListener((msg) => {
        if (msg?.type === 'TINY20_THEME_SYNC' && (msg.theme === 'dark' || msg.theme === 'light')) {
          applyTiny20Theme(msg.theme);
        }
      });
    }
  } catch {
    // Ignore storage/runtime errors
  }

  function ensureHandedToggleStyles() {
    if (document.getElementById('tiny20-handed-toggle-styles')) return;
    const style = document.createElement('style');
    style.id = 'tiny20-handed-toggle-styles';
    style.textContent = `
      .tiny20-handed-wrap {
        display: flex !important;
        align-items: center !important;
        margin-top: 10px !important;
        margin-bottom: 2px !important;
        width: 100% !important;
      }
      .tiny20-handed-toggle {
        display: inline-flex !important;
        align-items: center !important;
        gap: 2px !important;
        padding: 2px !important;
        margin-left: 0 !important;
        margin-right: 4px !important;
        vertical-align: middle !important;
        flex-shrink: 0 !important;
        border-radius: 9999px !important;
        box-sizing: border-box !important;
        line-height: 1 !important;
      }
      .tiny20-handed-btn {
        all: unset;
        box-sizing: border-box !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        padding: 3px 8px !important;
        border-radius: 9999px !important;
        font-family: 'JetBrains Mono', 'Inter', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace !important;
        font-variant-numeric: tabular-nums !important;
        font-size: 11px !important;
        font-weight: 800 !important;
        letter-spacing: 0.03em !important;
        line-height: 1.1 !important;
        cursor: pointer !important;
        user-select: none !important;
        transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease !important;
      }

      /* Dark Mode (Default) */
      .tiny20-handed-toggle.tiny20-theme-dark {
        background: #14171F !important;
        border: 1.5px solid rgba(255, 255, 255, 0.32) !important;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45) !important;
      }
      .tiny20-handed-toggle.tiny20-theme-dark .tiny20-handed-btn {
        background: transparent !important;
        color: #FFFFFF !important;
        border: 1px solid transparent !important;
      }
      .tiny20-handed-toggle.tiny20-theme-dark .tiny20-handed-btn.is-active {
        background: #10B981 !important;
        border: 1px solid #34D399 !important;
        color: #FFFFFF !important;
        box-shadow: 0 1px 4px rgba(16, 185, 129, 0.40) !important;
      }

      /* Light Mode */
      .tiny20-handed-toggle.tiny20-theme-light {
        background: #FFFFFF !important;
        border: 1.5px solid #94A3B8 !important;
        box-shadow: 0 2px 6px rgba(15, 23, 42, 0.12) !important;
      }
      .tiny20-handed-toggle.tiny20-theme-light .tiny20-handed-btn {
        background: transparent !important;
        color: #0F172A !important;
        border: 1px solid transparent !important;
      }
      .tiny20-handed-toggle.tiny20-theme-light .tiny20-handed-btn.is-active {
        background: #059669 !important;
        border: 1px solid #047857 !important;
        color: #FFFFFF !important;
        box-shadow: 0 1px 4px rgba(5, 150, 105, 0.30) !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function injectVersatileGripToggles() {
    ensureHandedToggleStyles();
    const rows = document.querySelectorAll(
      '.ct-combat-attack, .ddbc-combat-attack, .ct-attack-table__row, .ddbc-attack-table__row',
    );
    rows.forEach((row) => {
      const info = getVersatileWeaponInfo(row);
      if (!info.isVersatile || !info.notesCell) return;
      if (info.notesCell.querySelector('.tiny20-handed-toggle')) return;

      const title = extractPrimaryName(
        row.querySelector('.ct-combat-attack__label, .ddbc-combat-attack__label, .ct-combat-attack__name'),
      );
      if (!title) return;

      let activeGrip = getSavedWeaponGrip(title);

      const pill = document.createElement('span');
      pill.className = `tiny20-handed-toggle tiny-ext-grip-toggle ${
        currentTiny20Theme === 'light' ? 'tiny20-theme-light' : 'tiny20-theme-dark'
      }`;

      const buttons = {};
      const renderButtons = () => {
        ['1H', '2H'].forEach((g) => {
          const btn = buttons[g];
          const isActive = activeGrip === g;
          btn.classList.toggle('is-active', isActive);
          btn.setAttribute('aria-pressed', String(isActive));
        });
      };

      ['1H', '2H'].forEach((grip) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tiny20-handed-btn';
        btn.textContent = grip;

        const stopOnly = (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (typeof ev.stopImmediatePropagation === 'function') {
            ev.stopImmediatePropagation();
          }
        };

        btn.addEventListener('pointerdown', (ev) => {
          stopOnly(ev);
          activeGrip = grip;
          setSavedWeaponGrip(title, grip);
          renderButtons();
        });
        btn.addEventListener('click', stopOnly);

        buttons[grip] = btn;
        pill.appendChild(btn);
      });

      renderButtons();
      const wrap = document.createElement('div');
      wrap.className = 'tiny20-handed-wrap';
      wrap.appendChild(pill);
      info.notesCell.appendChild(wrap);
    });
  }

  const observer = new MutationObserver((mutations) => {
    refreshWarCasterStatus();
    injectVersatileGripToggles();
    injectShowOnVttButtons();
    for (const mut of mutations) {
      for (const added of mut.addedNodes) {
        parseDiceNotification(added);
      }
    }
  });

  if (document.body || document.documentElement) {
    observer.observe(document.body || document.documentElement, { childList: true, subtree: true });
  }

  // --- D&D Beyond Sheet Heartbeat (2500ms) & Explicit Disconnect Events ---
  let lastHeartbeatCharId = getCharacterId();

  function sendSheetStatus(type, charIdOverride) {
    const charId = charIdOverride !== undefined ? charIdOverride : getCharacterId();
    if (!charId) return;
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
        chrome.runtime.sendMessage(
          {
            type,
            characterId: charId,
            characterName: getCharacterName(),
            timestamp: Date.now(),
          },
          () => {
            void chrome.runtime.lastError;
          },
        );
      }
    } catch {
      // Ignore invalidated extension context errors
    }
  }

  if (lastHeartbeatCharId) {
    sendSheetStatus('DDB_SHEET_HEARTBEAT', lastHeartbeatCharId);
  }

  setInterval(() => {
    const currentId = getCharacterId();
    if (lastHeartbeatCharId && currentId !== lastHeartbeatCharId) {
      sendSheetStatus('DDB_SHEET_DISCONNECTED', lastHeartbeatCharId);
    }
    lastHeartbeatCharId = currentId;
    if (currentId) {
      sendSheetStatus('DDB_SHEET_HEARTBEAT', currentId);
    }
  }, 2500);

  const handleSheetLeave = () => {
    const charId = lastHeartbeatCharId || getCharacterId();
    if (charId) {
      sendSheetStatus('DDB_SHEET_DISCONNECTED', charId);
      lastHeartbeatCharId = null;
    }
  };

  window.addEventListener('pagehide', handleSheetLeave);
  window.addEventListener('beforeunload', handleSheetLeave);
  window.addEventListener('popstate', () => {
    const currentId = getCharacterId();
    if (lastHeartbeatCharId && currentId !== lastHeartbeatCharId) {
      sendSheetStatus('DDB_SHEET_DISCONNECTED', lastHeartbeatCharId);
      lastHeartbeatCharId = currentId;
    }
  });

  // --- Tiny 20 280px Shadow DOM Glassmorphic Dock ---
  function parseCustomFormulaExpression(expr) {
    const compact = String(expr || '').replace(/\s+/g, '');
    if (!compact) return null;
    const tokens = compact.match(/([+-]?[^+-]+)/g);
    if (!tokens || tokens.join('') !== compact) return null;

    let total = 0;
    let totalDice = 0;
    let firstDieSides = null;
    const d20Rolls = [];
    const diceResults = [];
    const terms = [];
    const flatTerms = [];

    for (let i = 0; i < tokens.length; i++) {
      let tok = tokens[i];
      let sign = 1;
      if (tok.startsWith('+')) tok = tok.slice(1);
      else if (tok.startsWith('-')) {
        sign = -1;
        tok = tok.slice(1);
      }
      if (!tok) return null;

      const dm = tok.match(/^(\d*)d(\d+)(?:(kh|kl)(\d+))?$/i);
      if (dm) {
        const count = dm[1] ? Number(dm[1]) : 1;
        const sides = Number(dm[2]);
        const keepMode = dm[3] ? dm[3].toLowerCase() : null;
        const keepCount = dm[4] ? Number(dm[4]) : null;
        if (!Number.isInteger(count) || count < 1 || sides < 2 || sides > 1000) return null;
        if (keepMode && (!keepCount || keepCount < 1 || keepCount > count)) return null;
        totalDice += count;
        if (totalDice > 100) return null;
        if (firstDieSides === null) firstDieSides = sides;

        const rolled = [];
        for (let k = 0; k < count; k++) rolled.push(rollDieCrypto(sides));
        let keptIdx = new Set(rolled.map((_, idx) => idx));
        if (keepMode && keepCount) {
          const sorted = rolled
            .map((v, idx) => ({ v, idx }))
            .sort((a, b) => (keepMode === 'kh' ? b.v - a.v : a.v - b.v));
          keptIdx = new Set(sorted.slice(0, keepCount).map((x) => x.idx));
        }

        rolled.forEach((v, idx) => {
          const kept = keptIdx.has(idx);
          if (kept) {
            total += sign * v;
            diceResults.push(v);
          }
          if (sides === 20 && sign === 1) {
            d20Rolls.push({ value: v, kept });
          }
        });
        terms.push({ sign, text: `${count}d${sides}${keepMode ? `${keepMode}${keepCount}` : ''}` });
        continue;
      }

      if (/^\d+$/.test(tok)) {
        const flat = Number(tok);
        total += sign * flat;
        terms.push({ sign, text: String(flat) });
        flatTerms.push({ sign, flat });
        continue;
      }

      return null;
    }

    if (totalDice === 0) return null;
    const normalized = terms
      .map((t, idx) => `${idx === 0 ? (t.sign < 0 ? '-' : '') : t.sign < 0 ? ' - ' : ' + '}${t.text}`)
      .join('');
    const flatSum = flatTerms.reduce((acc, f) => acc + f.sign * f.flat, 0);
    const modifierText =
      flatSum > 0 ? `+ ${flatSum}` : flatSum < 0 ? `- ${Math.abs(flatSum)}` : '';
    const isSingleD20 = d20Rolls.length > 0 && diceResults.length === 1;
    const keptD20 = d20Rolls.find((d) => d.kept)?.value;

    return {
      formula: normalized,
      total,
      modifierText,
      singleSides: firstDieSides ?? undefined,
      d20Rolls: isSingleD20 ? d20Rolls : [],
      diceResults,
      advantageMode:
        isSingleD20 && d20Rolls.length === 2
          ? /kh1/i.test(normalized)
            ? 'advantage'
            : /kl1/i.test(normalized)
              ? 'disadvantage'
              : 'normal'
          : 'normal',
      isCrit: Boolean(isSingleD20 && keptD20 === 20),
      isFumble: Boolean(isSingleD20 && keptD20 === 1),
    };
  }

  function mountTiny20Dock() {
    if (!getCharacterId()) return;
    if (document.getElementById('tiny20-dock-host')) return;
    if (!document.body) {
      window.addEventListener('DOMContentLoaded', mountTiny20Dock, { once: true });
      return;
    }

    const host = document.createElement('div');
    host.id = 'tiny20-dock-host';
    dockHostEl = host;
    Object.assign(host.style, {
      position: 'fixed',
      left: '16px',
      bottom: '84px',
      zIndex: '2147483647',
      pointerEvents: 'none',
      transition:
        'bottom 160ms cubic-bezier(0.2, 0.8, 0.2, 1), left 160ms cubic-bezier(0.2, 0.8, 0.2, 1)',
    });
    document.body.appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        *, *::before, *::after { box-sizing: border-box; }
        .overlay-root {
          width: 360px;
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          pointer-events: none;
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          -webkit-font-smoothing: antialiased;
        }
        .floating-pills {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 7px;
          margin-bottom: 9px;
          pointer-events: auto;
        }
        .floating-pills.is-empty {
          display: none;
        }
        .status-pill {
          height: 30px;
          padding: 4px 12px;
          border-radius: 9999px;
          font-size: 13.5px;
          font-weight: 600;
          display: inline-flex;
          align-items: center;
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
        }
        @keyframes dockExpandUp {
          from {
            opacity: 0;
            transform: translateY(6px) scale(0.97);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }
        .dock-container {
          width: 360px;
          border-radius: 22px;
          padding: 16px;
          margin-bottom: 8px;
          display: flex;
          flex-direction: column;
          gap: 14px;
          pointer-events: auto;
          transform-origin: bottom left;
          animation: dockExpandUp 160ms cubic-bezier(0.2, 0.8, 0.2, 1);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
        }
        .dock-container.is-collapsed {
          display: none;
          pointer-events: none;
        }
        .dock-toggle-btn {
          position: relative;
          width: 48px;
          height: 48px;
          border-radius: 9999px;
          padding: 0;
          align-self: flex-start;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          pointer-events: auto;
          color: var(--text-primary);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          transition: border-color 140ms ease, transform 100ms ease, margin-left 160ms cubic-bezier(0.2, 0.8, 0.2, 1);
        }
        .dock-toggle-btn:hover {
          border-color: var(--chip-active-border) !important;
        }
        .dock-toggle-btn:active {
          transform: scale(0.95);
        }
        .toggle-active-dot {
          position: absolute;
          top: 3px;
          right: 3px;
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--emerald);
          display: none;
        }
        .toggle-active-dot.visible {
          display: block;
        }
        .whisper-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding-bottom: 13px;
          border-bottom: 0.5px solid var(--divider);
        }
        .whisper-label {
          display: inline-flex;
          align-items: center;
          gap: 9px;
          font-size: 15.5px;
          font-weight: 600;
          color: var(--text-primary);
        }
        .switch {
          position: relative;
          width: 46px;
          height: 26px;
          border-radius: 9999px;
          border: none;
          padding: 3px;
          cursor: pointer;
          background: var(--switch-off);
          transition: background 140ms ease;
        }
        .switch[aria-checked="true"] {
          background: var(--emerald);
        }
        .switch-knob {
          position: absolute;
          top: 3px;
          left: 3px;
          width: 20px;
          height: 20px;
          border-radius: 50%;
          background: var(--knob-off);
          transition: transform 140ms ease, background 140ms ease;
        }
        .switch[aria-checked="true"] .switch-knob {
          transform: translateX(20px);
          background: var(--on-emerald);
        }
        .buff-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 9px;
        }
        .buff-chip {
          border-radius: 14px;
          padding: 11px 8px;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
          cursor: pointer;
          background: var(--recessed-bg);
          border: var(--recessed-border);
          color: var(--text-primary);
          transition: background 120ms ease, border-color 120ms ease;
        }
        .buff-chip.active {
          background: var(--chip-active-bg);
          border: 1px solid var(--chip-active-border);
          color: var(--emerald);
        }
        .buff-name {
          font-size: 14px;
          font-weight: 600;
          line-height: 1.2;
        }
        .buff-mod {
          font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 13.5px;
          font-weight: 600;
          color: var(--text-secondary);
        }
        .buff-chip.active .buff-mod {
          color: var(--emerald);
        }
        .roll-pill {
          height: 46px;
          border-radius: 9999px;
          padding: 4px 4px 4px 16px;
          display: flex;
          align-items: center;
          gap: 8px;
          background: var(--recessed-bg);
          border: var(--recessed-border);
        }
        .roll-input {
          flex: 1;
          min-width: 0;
          border: none;
          outline: none;
          background: transparent;
          font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 14.5px;
          color: var(--text-primary);
        }
        .roll-input::placeholder {
          font-size: 13.5px;
          color: var(--placeholder);
        }
        .roll-btn {
          height: 36px;
          padding: 0 18px;
          border-radius: 9999px;
          border: none;
          background: var(--emerald);
          color: var(--on-emerald);
          font-size: 14px;
          font-weight: 700;
          cursor: pointer;
          flex-shrink: 0;
        }

        /* Dark Mode (Default) */
        .overlay-root.theme-dark {
          --text-primary: #F1F1F3;
          --text-secondary: #C6C6CD;
          --placeholder: #9A9AA3;
          --divider: rgba(255, 255, 255, 0.10);
          --switch-off: rgba(0, 0, 0, 0.36);
          --knob-off: #E5E2E3;
          --recessed-bg: rgba(0, 0, 0, 0.30);
          --recessed-border: 0.5px solid rgba(255, 255, 255, 0.12);
          --emerald: #68DBA9;
          --on-emerald: #002114;
          --chip-active-bg: rgba(104, 219, 169, 0.16);
          --chip-active-border: rgba(104, 219, 169, 0.52);
          --pill-bg: rgba(104, 219, 169, 0.20);
          --pill-border: rgba(104, 219, 169, 0.52);
        }
        .overlay-root.theme-dark .dock-container,
        .overlay-root.theme-dark .dock-toggle-btn {
          background: rgba(16, 17, 20, 0.58);
          border: 1px solid rgba(255, 255, 255, 0.18);
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
        }
        .overlay-root.theme-dark .status-pill {
          background: var(--pill-bg);
          border: 1px solid var(--pill-border);
          color: #68DBA9;
        }

        /* Light Mode (Pure Translucent Milky White) */
        .overlay-root.theme-light {
          --text-primary: #0F172A;
          --text-secondary: #334155;
          --placeholder: #64748B;
          --divider: rgba(15, 23, 42, 0.10);
          --switch-off: rgba(15, 23, 42, 0.16);
          --knob-off: #FFFFFF;
          --recessed-bg: rgba(255, 255, 255, 0.46);
          --recessed-border: 0.5px solid rgba(15, 23, 42, 0.14);
          --emerald: #059669;
          --on-emerald: #FFFFFF;
          --chip-active-bg: #059669;
          --chip-active-border: #047857;
          --pill-bg: #059669;
          --pill-border: #047857;
        }
        .overlay-root.theme-light .dock-container,
        .overlay-root.theme-light .dock-toggle-btn {
          background: rgba(255, 255, 255, 0.64);
          border: 1px solid rgba(15, 23, 42, 0.16);
          box-shadow: 0 10px 28px rgba(15, 23, 42, 0.12);
        }
        .overlay-root.theme-light .dock-toggle-btn:hover {
          border-color: #059669 !important;
        }
        .overlay-root.theme-light .buff-chip.active,
        .overlay-root.theme-light .buff-chip.active .buff-name,
        .overlay-root.theme-light .buff-chip.active .buff-mod {
          color: #FFFFFF;
        }
        .overlay-root.theme-light .roll-btn:hover,
        .overlay-root.theme-light .switch[aria-checked="true"]:hover {
          background: #047857;
        }
        .overlay-root.theme-light .status-pill {
          background: #059669;
          border: 1px solid #047857;
          color: #FFFFFF;
          box-shadow: 0 2px 6px rgba(15, 23, 42, 0.14);
          backdrop-filter: none;
          -webkit-backdrop-filter: none;
        }

        /* War Caster Concentration Prompt */
        .warcaster-backdrop {
          position: fixed;
          inset: 0;
          z-index: 2147483647;
          display: none;
          align-items: center;
          justify-content: center;
          background: rgba(15, 23, 42, 0.34);
          backdrop-filter: blur(4px);
          -webkit-backdrop-filter: blur(4px);
          pointer-events: auto;
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          -webkit-font-smoothing: antialiased;
        }
        .warcaster-backdrop.is-open {
          display: flex;
        }
        .warcaster-card {
          width: 280px;
          border-radius: 20px;
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 12px;
          backdrop-filter: blur(18px) saturate(160%);
          -webkit-backdrop-filter: blur(18px) saturate(160%);
        }
        .warcaster-backdrop.theme-dark {
          --wc-text: #F1F1F3;
          --wc-sub: #C6C6CD;
          --wc-recessed: rgba(255, 255, 255, 0.08);
          --wc-recessed-border: rgba(255, 255, 255, 0.14);
          --wc-primary-bg: #68DBA9;
          --wc-primary-border: #68DBA9;
          --wc-primary-fg: #002114;
        }
        .warcaster-backdrop.theme-dark .warcaster-card {
          background: rgba(16, 17, 20, 0.80);
          border: 1px solid rgba(255, 255, 255, 0.18);
          box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
        }
        .warcaster-backdrop.theme-light {
          --wc-text: #0F172A;
          --wc-sub: #334155;
          --wc-recessed: rgba(241, 245, 249, 0.85);
          --wc-recessed-border: rgba(15, 23, 42, 0.14);
          --wc-primary-bg: #059669;
          --wc-primary-border: #047857;
          --wc-primary-fg: #FFFFFF;
        }
        .warcaster-backdrop.theme-light .warcaster-card {
          background: rgba(255, 255, 255, 0.86);
          border: 1px solid rgba(15, 23, 42, 0.16);
          box-shadow: 0 14px 36px rgba(15, 23, 42, 0.16);
        }
        .warcaster-title {
          margin: 0;
          font-size: 15px;
          font-weight: 700;
          line-height: 1.25;
          color: var(--wc-text);
        }
        .warcaster-subtitle {
          margin: 4px 0 0;
          font-size: 12px;
          font-weight: 500;
          line-height: 1.4;
          color: var(--wc-sub);
        }
        .warcaster-actions {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .warcaster-btn-primary {
          height: 36px;
          border-radius: 9999px;
          border: 1px solid var(--wc-primary-border);
          background: var(--wc-primary-bg);
          color: var(--wc-primary-fg);
          font-size: 12.5px;
          font-weight: 700;
          cursor: pointer;
          font-family: inherit;
          transition: opacity 120ms ease, transform 100ms ease;
        }
        .warcaster-btn-primary:active,
        .warcaster-btn-secondary:active {
          transform: scale(0.98);
        }
        .warcaster-btn-secondary {
          height: 34px;
          border-radius: 9999px;
          background: var(--wc-recessed);
          border: 1px solid var(--wc-recessed-border);
          color: var(--wc-text);
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          font-family: inherit;
          transition: opacity 120ms ease, transform 100ms ease;
        }
      </style>
      <div class="overlay-root theme-dark" id="tiny20-root">
        <div class="floating-pills is-empty" id="tiny20-pills"></div>
        <div class="dock-container" id="tiny20-dock">
          <div class="whisper-row">
            <span class="whisper-label">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 6a9.77 9.77 0 0 1 8.82 5.5 9.8 9.8 0 0 1-2.16 2.86l1.42 1.42A11.83 11.83 0 0 0 23 11.5C21.27 7.11 17 4 12 4c-1.4 0-2.74.25-3.98.7l1.62 1.62A9.7 9.7 0 0 1 12 6zm-1.07 1.14L13 9.21c.57.25 1.03.71 1.28 1.28l2.07 2.07c.08-.34.15-.7.15-1.06a4.5 4.5 0 0 0-5.57-4.36zM2 4.27l2.28 2.28.46.46A11.8 11.8 0 0 0 1 11.5C2.73 15.89 7 19 12 19c1.52 0 2.97-.3 4.3-.82l.42.42L19.73 21 21 19.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65a3 3 0 0 0 3 3c.22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53a4.5 4.5 0 0 1-4.5-4.5c0-.79.2-1.53.53-2.2z"/>
              </svg>
              Whisper Rolls to DM
            </span>
            <button type="button" class="switch" id="tiny20-whisper" role="switch" aria-checked="false" aria-label="Whisper Rolls to DM">
              <span class="switch-knob"></span>
            </button>
          </div>
          <div class="buff-grid">
            <button type="button" class="buff-chip" data-buff="bless">
              <span class="buff-name">Bless</span>
              <span class="buff-mod">+1d4</span>
            </button>
            <button type="button" class="buff-chip" data-buff="guidance">
              <span class="buff-name">Guidance</span>
              <span class="buff-mod">+1d4</span>
            </button>
            <button type="button" class="buff-chip" data-buff="rage">
              <span class="buff-name">Rage</span>
              <span class="buff-mod">+2</span>
            </button>
          </div>
          <form class="roll-pill" id="tiny20-roll-form">
            <input type="text" class="roll-input" id="tiny20-roll-input" placeholder="1d20+7, 2d6+4" autocomplete="off" />
            <button type="submit" class="roll-btn" id="tiny20-roll-btn">Roll</button>
          </form>
        </div>
        <button
          type="button"
          class="dock-toggle-btn"
          id="tiny20-toggle-btn"
          aria-expanded="true"
          title="Toggle Tiny 20"
        >
          <span class="toggle-active-dot" id="tiny20-toggle-dot"></span>
          <span id="tiny20-toggle-icon" style="display:inline-flex;align-items:center;justify-content:center;"></span>
        </button>
      </div>
      <div class="warcaster-backdrop theme-dark" id="tiny20-warcaster-backdrop" role="dialog" aria-modal="true" aria-labelledby="tiny20-wc-title">
        <div class="warcaster-card" id="tiny20-warcaster-card">
          <div>
            <h3 class="warcaster-title" id="tiny20-wc-title">War Caster</h3>
            <p class="warcaster-subtitle">Roll this Constitution save as a Concentration check?</p>
          </div>
          <div class="warcaster-actions">
            <button type="button" class="warcaster-btn-primary" id="tiny20-wc-adv">Concentration (Advantage)</button>
            <button type="button" class="warcaster-btn-secondary" id="tiny20-wc-normal">Regular CON Save</button>
          </div>
        </div>
      </div>
    `;

    const rootEl = shadow.getElementById('tiny20-root');
    dockRootEl = rootEl;
    warCasterBackdropEl = shadow.getElementById('tiny20-warcaster-backdrop');
    const warCasterAdvBtn = shadow.getElementById('tiny20-wc-adv');
    const warCasterNormalBtn = shadow.getElementById('tiny20-wc-normal');
    let pendingWarCasterCtx = null;

    function closeWarCasterPrompt() {
      pendingWarCasterCtx = null;
      if (warCasterBackdropEl) {
        warCasterBackdropEl.classList.remove('is-open');
      }
    }

    openWarCasterPromptFn = (ctx) => {
      pendingWarCasterCtx = ctx;
      if (warCasterBackdropEl) {
        warCasterBackdropEl.classList.toggle('theme-light', currentTiny20Theme === 'light');
        warCasterBackdropEl.classList.toggle('theme-dark', currentTiny20Theme !== 'light');
        warCasterBackdropEl.classList.add('is-open');
      }
    };

    if (warCasterBackdropEl) {
      warCasterBackdropEl.addEventListener('click', (ev) => {
        if (ev.target === warCasterBackdropEl) {
          closeWarCasterPrompt();
        }
      });
    }
    window.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && warCasterBackdropEl?.classList.contains('is-open')) {
        closeWarCasterPrompt();
      }
    });
    if (warCasterAdvBtn) {
      warCasterAdvBtn.addEventListener('click', () => {
        const ctx = pendingWarCasterCtx;
        closeWarCasterPrompt();
        if (!ctx) return;
        if (!checkAndRecordRollRate()) return;
        void rollOnDndBeyond([{ sides: 20, count: 2 }], {
          title: 'Concentration Save',
          category: 'save',
          advantageMode: 'advantage',
          flatModifier: ctx.flatModifier ?? 0,
        });
      });
    }
    if (warCasterNormalBtn) {
      warCasterNormalBtn.addEventListener('click', () => {
        const ctx = pendingWarCasterCtx;
        closeWarCasterPrompt();
        if (!ctx) return;
        if (!checkAndRecordRollRate()) return;
        void rollOnDndBeyond([{ sides: 20, count: 1 }], {
          title: ctx.title || 'CON Save',
          category: 'save',
          advantageMode: 'normal',
          flatModifier: ctx.flatModifier ?? 0,
        });
      });
    }
    const dockEl = shadow.getElementById('tiny20-dock');
    const pillsEl = shadow.getElementById('tiny20-pills');
    const toggleBtn = shadow.getElementById('tiny20-toggle-btn');
    const toggleDot = shadow.getElementById('tiny20-toggle-dot');
    const toggleIcon = shadow.getElementById('tiny20-toggle-icon');
    const whisperBtn = shadow.getElementById('tiny20-whisper');
    const buffBtns = Array.from(shadow.querySelectorAll('.buff-chip'));
    const rollForm = shadow.getElementById('tiny20-roll-form');
    const rollInput = shadow.getElementById('tiny20-roll-input');
    const rollBtn = shadow.getElementById('tiny20-roll-btn');
    let sentTimer = null;

    const DOCK_COLLAPSED_KEY = 'tiny20_dock_collapsed';
    let isDockCollapsed = false;
    try {
      isDockCollapsed = localStorage.getItem(DOCK_COLLAPSED_KEY) === 'true';
    } catch {
      isDockCollapsed = false;
    }

    const D20_ICON_SVG = `
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
        <polygon points="12 2 21 7 21 17 12 22 3 17 3 7"></polygon>
        <text x="12" y="15.2" text-anchor="middle" fill="currentColor" stroke="none" font-size="8.5" font-weight="800" font-family="Inter, sans-serif">20</text>
      </svg>
    `;
    const CHEVRON_DOWN_SVG = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="6 9 12 15 18 9"></polyline>
      </svg>
    `;

    applyTiny20Theme(currentTiny20Theme);

    function renderDockState() {
      whisperBtn.setAttribute('aria-checked', String(dockState.whisper));
      for (const btn of buffBtns) {
        const key = btn.getAttribute('data-buff');
        btn.classList.toggle('active', Boolean(key && dockState[key]));
      }
      const activePills = [];
      if (dockState.whisper) activePills.push('Whisper');
      if (dockState.bless) activePills.push('Bless +1d4');
      if (dockState.guidance) activePills.push('Guidance +1d4');
      if (dockState.rage) activePills.push('Rage +2');

      if (activePills.length === 0) {
        pillsEl.classList.add('is-empty');
        pillsEl.innerHTML = '';
      } else {
        pillsEl.classList.remove('is-empty');
        pillsEl.innerHTML = activePills
          .map((label) => `<span class="status-pill">${label}</span>`)
          .join('');
      }

      if (dockEl) {
        dockEl.classList.toggle('is-collapsed', isDockCollapsed);
      }
      if (toggleBtn) {
        toggleBtn.setAttribute('aria-expanded', String(!isDockCollapsed));
      }
      if (toggleIcon) {
        toggleIcon.innerHTML = isDockCollapsed ? D20_ICON_SVG : CHEVRON_DOWN_SVG;
      }
      if (toggleDot) {
        toggleDot.classList.toggle('visible', isDockCollapsed && activePills.length > 0);
      }
      updateDockPosition();
    }

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        isDockCollapsed = !isDockCollapsed;
        try {
          localStorage.setItem(DOCK_COLLAPSED_KEY, String(isDockCollapsed));
        } catch {
          // Ignore storage errors
        }
        renderDockState();
      });
    }

    whisperBtn.addEventListener('click', () => {
      dockState.whisper = !dockState.whisper;
      saveDockState();
      renderDockState();
    });

    for (const btn of buffBtns) {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-buff');
        if (!key) return;
        dockState[key] = !dockState[key];
        saveDockState();
        renderDockState();
      });
    }

    rollForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = rollInput.value.trim();
      if (!raw) return;
      if (!checkAndRecordRollRate()) {
        showCooldownToast();
        return;
      }

      const parts = raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const customRolls = [];
      for (const expr of parts) {
        const parsed = parseCustomFormulaExpression(expr);
        if (parsed) customRolls.push(parsed);
      }

      if (customRolls.length > 0) {
        const primary = customRolls[0];
        const anyCrit = customRolls.some((c) => c.isCrit);
        const anyFumble = customRolls.some((c) => c.isFumble);
        sendToBridge({
          _isCustomDockRoll: true,
          isCustomRoll: true,
          actionName: 'Custom Roll',
          createdAt: Date.now(),
          characterId: getCharacterId(),
          characterName: getCharacterName(),
          rollerAvatarUrl: getCharacterAvatarUrl(),
          title: 'Custom Roll',
          category: 'custom',
          advantageMode: primary.advantageMode,
          formula: customRolls.map((c) => c.formula).join(', '),
          d20Rolls: primary.d20Rolls,
          diceResults: primary.diceResults,
          total: primary.total,
          isCrit: anyCrit,
          isFumble: anyFumble,
          customRolls,
          damageParts: [],
          whisper: dockState.whisper,
        });

        rollInput.value = '';
        rollBtn.textContent = 'Sent';
        if (sentTimer) clearTimeout(sentTimer);
        sentTimer = setTimeout(() => {
          rollBtn.textContent = 'Roll';
        }, 1400);
      }
    });

    // Anchor directly onto D&D Beyond's custom dice roller section (.Om6VJa_section)
    const TOGGLE_NUDGE_X = 0;
    const DOCK_BOTTOM_GAP = 12;
    const OPEN_ROLLER_GAP = 4;
    const CLOSED_BOTTOM_OFFSET = 84;
    const ROLLER_WIDTH_KEY = 'tiny20_roller_width';
    const ROLLER_LEFT_KEY = 'tiny20_roller_left';

    function loadCachedRollerDims() {
      try {
        const w = Number(localStorage.getItem(ROLLER_WIDTH_KEY));
        const l = Number(localStorage.getItem(ROLLER_LEFT_KEY));
        return {
          width: Number.isFinite(w) && w >= 320 && w <= 480 ? Math.round(w) : 360,
          left: Number.isFinite(l) && l >= 8 ? Math.round(l) : 16,
        };
      } catch {
        return { width: 360, left: 16 };
      }
    }

    function saveCachedRollerDims(width, left) {
      try {
        localStorage.setItem(ROLLER_WIDTH_KEY, String(width));
        localStorage.setItem(ROLLER_LEFT_KEY, String(left));
      } catch {
        // Ignore storage errors
      }
    }

    let cachedDims = loadCachedRollerDims();
    let observedSection = null;
    let resizeObserver = null;
    let rafPending = false;
    let lastWidth = -1;
    let lastLeft = -1;
    let lastBottom = -1;
    let lastToggleSize = -1;
    let lastToggleOffset = -1;

    host.style.right = 'auto';
    host.style.top = 'auto';
    host.style.left = `${cachedDims.left}px`;
    rootEl.style.width = `${cachedDims.width}px`;
    if (dockEl) dockEl.style.width = `${cachedDims.width}px`;
    host.style.transition =
      'bottom 160ms cubic-bezier(0.2, 0.8, 0.2, 1), left 160ms cubic-bezier(0.2, 0.8, 0.2, 1)';

    function getNativeDiceButtonRect() {
      const buttonSelectors = [
        'button[aria-label*="dice" i]',
        '.dice-toolbar button',
        '[class*="dice-toolbar" i] button',
        '[class*="DiceToolbar" i] button',
        '[class*="dice" i] button',
        '[class*="Dice" i] button',
      ].join(', ');
      const candidates = document.querySelectorAll(buttonSelectors);
      for (const el of candidates) {
        if (el === host || host.contains(el)) continue;
        const bStyle = window.getComputedStyle(el);
        if (bStyle.display === 'none' || bStyle.visibility === 'hidden') continue;
        const bRect = el.getBoundingClientRect();
        if (
          bRect.width >= 24 &&
          bRect.height >= 24 &&
          bRect.left >= 0 &&
          bRect.left < 160 &&
          bRect.bottom > window.innerHeight - 160
        ) {
          if (bRect.width <= 64) {
            return bRect;
          }
          // If the button wrapper is wider than 64px, measure its inner circular icon element
          const innerEls = el.querySelectorAll('svg, [class*="icon" i], span, div');
          for (const inner of innerEls) {
            const iStyle = window.getComputedStyle(inner);
            if (iStyle.display === 'none' || iStyle.visibility === 'hidden') continue;
            const iRect = inner.getBoundingClientRect();
            if (iRect.width >= 24 && iRect.width <= 64 && iRect.height >= 24 && iRect.height <= 64) {
              return iRect;
            }
          }
        }
      }
      return null;
    }

    function getCustomDiceAnchor() {
      const section = document.querySelector('.Om6VJa_section');
      if (section && section !== host && !host.contains(section)) {
        const style = window.getComputedStyle(section);
        const rect = section.getBoundingClientRect();
        if (
          rect.width > 0 &&
          rect.height > 0 &&
          style.display !== 'none' &&
          style.visibility !== 'hidden'
        ) {
          if (observedSection !== section) {
            if (resizeObserver) resizeObserver.disconnect();
            observedSection = section;
            if (typeof ResizeObserver !== 'undefined') {
              resizeObserver = new ResizeObserver(() => schedulePositionUpdate());
              resizeObserver.observe(section);
            }
          }

          const effectiveTop = rect.top;

          const matchedWidth = Math.round(Math.min(Math.max(320, rect.width), 480));
          const matchedLeft = Math.round(Math.max(8, rect.left));
          cachedDims = { width: matchedWidth, left: matchedLeft };
          saveCachedRollerDims(matchedWidth, matchedLeft);

          return {
            foundSection: true,
            rectTop: rect.top,
            effectiveTop,
            matchedWidth,
            matchedLeft,
          };
        }
      }

      if (observedSection) {
        if (resizeObserver) resizeObserver.disconnect();
        resizeObserver = null;
        observedSection = null;
      }

      // Collapsed resting anchor: above bottom-left dice button if present, otherwise 76px
      const bRect = getNativeDiceButtonRect();
      if (bRect) {
        return {
          foundSection: false,
          rectTop: bRect.top,
          marginTop: 0,
          effectiveTop: bRect.top,
          matchedWidth: cachedDims.width,
          matchedLeft: cachedDims.left,
        };
      }

      return null;
    }

    function updateDockPosition() {
      const anchor = getCustomDiceAnchor();
      const targetWidth = anchor ? anchor.matchedWidth : cachedDims.width;
      const targetLeft = anchor ? anchor.matchedLeft : cachedDims.left;

      if (Math.abs(targetWidth - lastWidth) >= 2) {
        lastWidth = targetWidth;
        rootEl.style.width = `${targetWidth}px`;
        if (dockEl) dockEl.style.width = `${targetWidth}px`;
      }

      const overlayRect = rootEl.getBoundingClientRect();
      const overlayWidth = overlayRect.width || targetWidth;
      const overlayHeight = overlayRect.height || 240;

      const activeGap = anchor?.foundSection ? OPEN_ROLLER_GAP : DOCK_BOTTOM_GAP;
      const targetBottom = anchor
        ? Math.round(window.innerHeight - anchor.effectiveTop + activeGap)
        : CLOSED_BOTTOM_OFFSET;

      const safeLeft = Math.round(
        Math.min(Math.max(8, targetLeft), Math.max(8, window.innerWidth - overlayWidth - 16)),
      );
      const safeBottom = Math.round(
        Math.min(Math.max(16, targetBottom), Math.max(16, window.innerHeight - overlayHeight - 16)),
      );

      // Align circular toggle button directly above D&D Beyond's native custom dice button
      const btnRect = getNativeDiceButtonRect();
      const toggleSize = btnRect
        ? Math.round(Math.min(Math.max(44, btnRect.width), 56))
        : 48;
      const targetCenterX = btnRect ? btnRect.left + btnRect.width / 2 : null;
      const offsetLeft =
        targetCenterX !== null
          ? Math.round(targetCenterX - safeLeft - toggleSize / 2 + TOGGLE_NUDGE_X)
          : TOGGLE_NUDGE_X;

      if (toggleBtn && (toggleSize !== lastToggleSize || Math.abs(offsetLeft - lastToggleOffset) >= 1)) {
        lastToggleSize = toggleSize;
        lastToggleOffset = offsetLeft;
        toggleBtn.style.width = `${toggleSize}px`;
        toggleBtn.style.height = `${toggleSize}px`;
        toggleBtn.style.marginLeft = `${offsetLeft}px`;
      }

      if (Math.abs(safeLeft - lastLeft) < 2 && Math.abs(safeBottom - lastBottom) < 2) {
        return;
      }

      lastLeft = safeLeft;
      lastBottom = safeBottom;
      host.style.right = 'auto';
      host.style.top = 'auto';
      host.style.left = `${safeLeft}px`;
      host.style.bottom = `${safeBottom}px`;

      console.log('[Tiny20-Pos]', {
        foundSection: anchor?.foundSection ?? false,
        matchedWidth: targetWidth,
        rectTop: anchor ? Math.round(anchor.rectTop) : null,
        DOCK_BOTTOM_GAP,
        CLOSED_BOTTOM_OFFSET,
        OPEN_ROLLER_GAP,
        btnLeft: btnRect ? Math.round(btnRect.left) : null,
        btnWidth: btnRect ? Math.round(btnRect.width) : null,
        offsetLeft,
        safeLeft,
        safeBottom,
      });
    }

    function schedulePositionUpdate() {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        updateDockPosition();
      });
    }

    const domObserver = new MutationObserver((mutations) => {
      const hasExternalMutation = mutations.some(
        (m) => m.target !== host && !host.contains(m.target),
      );
      if (hasExternalMutation) {
        schedulePositionUpdate();
      }
    });
    domObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
    });
    window.addEventListener('resize', schedulePositionUpdate);

    // Post-click re-check for CSS open/close transitions in bottom-left area
    document.addEventListener(
      'click',
      (ev) => {
        if (ev.clientX < 280 && ev.clientY > window.innerHeight - 240) {
          schedulePositionUpdate();
          setTimeout(schedulePositionUpdate, 60);
          setTimeout(schedulePositionUpdate, 180);
        }
      },
      true,
    );

    renderDockState();
    updateDockPosition();
  }

  mountTiny20Dock();
})();
