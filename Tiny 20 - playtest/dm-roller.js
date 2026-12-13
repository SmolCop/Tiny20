// [Tiny 20] dm-roller.js — Ported from TinyExtension v1.8.0 (5etools / statblock DM roll capture)
(() => {
  'use strict';

  if (window.__tiny20DmRollerLoaded) return;
  window.__tiny20DmRollerLoaded = true;

  const DEBUG = false;
  const DAMAGE_TYPE_REGEX =
    /\b(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\b/i;
  const CONDITION_NAME_REGEX =
    /^(Blinded|Charmed|Deafened|Exhaustion|Frightened|Grappled|Incapacitated|Invisible|Paralyzed|Petrified|Poisoned|Prone|Restrained|Stunned|Unconscious|Concentration|Surprise)$/i;

  function log(...args) {
    if (DEBUG) console.log('[Tiny20-DM]', ...args);
  }

  function capitalizeWord(str) {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
  }

  function isCompatibleRollerPage() {
    return Boolean(document.querySelector('#pagecontent, .ve-stats, .out-roll-wrp, .out-roll-item'));
  }

  // --- Live Theme & 5 Persisted DM Toggles (chrome.storage.local) ---
  const DM_STORAGE_DEFAULTS = {
    tiny20_dm_bridge_enabled: true,
    tiny20_dm_whisper: false,
    tiny20_dm_show_name: true,
    tiny20_dm_show_descriptions: true,
    tiny20_dm_show_attack_name: false,
    tiny20_dm_auto_damage: true,
  };
  let dmState = { ...DM_STORAGE_DEFAULTS };
  let currentDmTheme = 'dark';
  let dmDockRootEl = null;
  let renderDmDockStateFn = null;
  let applyDmDockPosFn = null;
  let savedDmDockPos = null;

  function applyDmTheme(theme) {
    currentDmTheme = theme === 'light' ? 'light' : 'dark';
    if (dmDockRootEl) {
      dmDockRootEl.classList.toggle('theme-light', currentDmTheme === 'light');
      dmDockRootEl.classList.toggle('theme-dark', currentDmTheme !== 'light');
    }
    const btns = document.querySelectorAll('.tiny20-dm-cond-btn');
    btns.forEach((btn) => {
      btn.classList.toggle('tiny20-theme-light', currentDmTheme === 'light');
      btn.classList.toggle('tiny20-theme-dark', currentDmTheme !== 'light');
    });
  }

  function setDmSetting(key, value) {
    dmState[key] = Boolean(value);
    try {
      chrome.storage?.local?.set?.({ [key]: Boolean(value) });
    } catch {
      // Ignore storage errors
    }
    if (typeof renderDmDockStateFn === 'function') {
      renderDmDockStateFn();
    }
  }

  try {
    if (chrome?.storage?.local) {
      chrome.storage.local.get(
        {
          tiny20_theme: 'dark',
          tiny20_dm_dock_pos: null,
          ...DM_STORAGE_DEFAULTS,
        },
        (res) => {
          applyDmTheme(res?.tiny20_theme === 'light' ? 'light' : 'dark');
          for (const key of Object.keys(DM_STORAGE_DEFAULTS)) {
            if (typeof res?.[key] === 'boolean') {
              dmState[key] = res[key];
            }
          }
          if (
            res?.tiny20_dm_dock_pos &&
            typeof res.tiny20_dm_dock_pos.left === 'number' &&
            typeof res.tiny20_dm_dock_pos.top === 'number'
          ) {
            savedDmDockPos = res.tiny20_dm_dock_pos;
            if (typeof applyDmDockPosFn === 'function') {
              applyDmDockPosFn(savedDmDockPos.left, savedDmDockPos.top);
            }
          }
          if (typeof renderDmDockStateFn === 'function') {
            renderDmDockStateFn();
          }
        },
      );
    }
    if (chrome?.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        if (changes.tiny20_theme) {
          applyDmTheme(changes.tiny20_theme.newValue === 'light' ? 'light' : 'dark');
        }
        if (changes.tiny20_dm_dock_pos?.newValue) {
          const nextPos = changes.tiny20_dm_dock_pos.newValue;
          if (typeof nextPos.left === 'number' && typeof nextPos.top === 'number') {
            savedDmDockPos = nextPos;
            if (typeof applyDmDockPosFn === 'function') {
              applyDmDockPosFn(nextPos.left, nextPos.top);
            }
          }
        }
        let dmChanged = false;
        for (const key of Object.keys(DM_STORAGE_DEFAULTS)) {
          if (changes[key] && typeof changes[key].newValue === 'boolean') {
            dmState[key] = changes[key].newValue;
            dmChanged = true;
          }
        }
        if (dmChanged && typeof renderDmDockStateFn === 'function') {
          renderDmDockStateFn();
        }
      });
    }
    if (chrome?.runtime?.onMessage) {
      chrome.runtime.onMessage.addListener((msg) => {
        if (msg?.type === 'TINY20_THEME_SYNC' && (msg.theme === 'dark' || msg.theme === 'light')) {
          applyDmTheme(msg.theme);
        }
      });
    }
  } catch {
    // Ignore storage/runtime errors
  }

  function ensureDmConditionStyles() {
    if (document.getElementById('tiny20-dm-cond-styles')) return;
    const style = document.createElement('style');
    style.id = 'tiny20-dm-cond-styles';
    style.textContent = `
      .tiny20-dm-cond-btn {
        margin-left: 8px !important;
        padding: 3px 10px !important;
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif !important;
        font-size: 11px !important;
        font-weight: 700 !important;
        line-height: 1.3 !important;
        border-radius: 9999px !important;
        cursor: pointer !important;
        vertical-align: middle !important;
        transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease !important;
      }
      .tiny20-dm-cond-btn.tiny20-theme-dark {
        background: rgba(16, 17, 20, 0.72) !important;
        border: 1px solid rgba(104, 219, 169, 0.45) !important;
        color: #68DBA9 !important;
      }
      .tiny20-dm-cond-btn.tiny20-theme-dark:hover {
        background: #68DBA9 !important;
        color: #002114 !important;
      }
      .tiny20-dm-cond-btn.tiny20-theme-light {
        background: #FFFFFF !important;
        border: 1px solid #047857 !important;
        color: #047857 !important;
        box-shadow: 0 2px 6px rgba(15, 23, 42, 0.10) !important;
      }
      .tiny20-dm-cond-btn.tiny20-theme-light:hover {
        background: #059669 !important;
        color: #FFFFFF !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // --- Click Cache & Auto-Damage Collector (Ported from TinyExtension v1.8.0) ---
  let cachedRollInfo = {
    damageType: '',
    attackName: '',
    description: '',
    attackSource: '',
    range: '',
    isDamage: false,
    isRecharge: false,
    siblingDamageElements: null,
    timestamp: 0,
  };

  let autoRollCollector = {
    active: false,
    baseRoll: null,
    expectedCount: 0,
    expectedTypes: [],
    collectedDamages: [],
    timer: null,
  };

  function cacheClickedRollInfo(
    damageType,
    attackName,
    isDamage,
    description,
    siblingDamageElements,
    attackSource,
    range,
    isRecharge,
  ) {
    cachedRollInfo = {
      damageType: damageType || '',
      attackName: attackName || '',
      description: description || '',
      attackSource: attackSource || '',
      range: range || '',
      isDamage: Boolean(isDamage || damageType),
      isRecharge: Boolean(isRecharge),
      siblingDamageElements:
        siblingDamageElements && siblingDamageElements.length > 0 ? siblingDamageElements : null,
      timestamp: Date.now(),
    };
  }

  function getCachedRollInfo() {
    return Date.now() - cachedRollInfo.timestamp < 1500 ? cachedRollInfo : null;
  }

  function inspectRollerElement(roller) {
    let packedData = null;
    let detectedDamageType = '';
    let isDamage = false;
    let isD20 = false;
    let formula = '';

    const packedAttr = roller.getAttribute('data-packed-dice');
    if (packedAttr) {
      try {
        packedData = JSON.parse(packedAttr);
        if (packedData.subType === 'damage') isDamage = true;
        if (packedData.subType === 'd20') isD20 = true;
        if (packedData.toRoll) {
          formula = String(packedData.toRoll).split(';')[0].trim();
          if (/d20/i.test(formula)) isD20 = true;
        }
        if (packedData.damageType) {
          detectedDamageType = capitalizeWord(packedData.damageType);
        }
      } catch {
        // Ignore malformed packed dice JSON
      }

      if (!detectedDamageType) {
        const match = packedAttr.match(DAMAGE_TYPE_REGEX);
        if (match) {
          detectedDamageType = capitalizeWord(match[1]);
          isDamage = true;
        }
      }
    }

    if (!formula) {
      formula = (roller.textContent || '').trim();
      if (/^\s*[+-]\s*\d+\s*$/.test(formula)) {
        isD20 = true;
      }
    }

    if (!isD20 && !detectedDamageType) {
      let textAfter = '';
      let sibling = roller.nextSibling;
      while (sibling && textAfter.length < 150) {
        if (
          sibling.nodeType === Node.ELEMENT_NODE &&
          (sibling.classList?.contains('roller') || sibling.hasAttribute?.('data-packed-dice'))
        ) {
          break;
        }
        textAfter += (sibling.textContent || '') + ' ';
        sibling = sibling.nextSibling;
      }

      const match = textAfter.match(DAMAGE_TYPE_REGEX);
      if (match) {
        detectedDamageType = capitalizeWord(match[1]);
        isDamage = true;
      }
    }

    const titleAttr = roller.getAttribute('title') || '';
    if (!isD20 && (/damage/i.test(titleAttr) || /damage/i.test(roller.textContent || ''))) {
      isDamage = true;
    }

    return { packedData, detectedDamageType, isDamage, isD20, formula };
  }

  function stripDcsFromDescription(text) {
    if (!text) return '';
    return String(text)
      .replace(/\bDC\s*\d+\s*/gi, '')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }

  function isRechargeRoller(el, info) {
    const title = el.getAttribute('title') || '';
    const rollName = el.getAttribute('data-roll-name') || '';
    if (/\brecharge\b/i.test(title) || /\brecharge\b/i.test(rollName)) return true;
    if (info?.packedData && /\brecharge\b/i.test(String(info.packedData.name || ''))) return true;
    if (el.closest('.rd__h, .entry-title-inner')) {
      const headingText = el.closest('.rd__h, .entry-title-inner').textContent || '';
      if (/\brecharge\b/i.test(headingText)) return true;
    }
    const prevText = el.previousSibling?.textContent || '';
    return /\brecharge\s*$/i.test(prevText);
  }

  function findSiblingDamageRollers(entryEl, clickedRoller) {
    if (!entryEl?.querySelectorAll) return [];
    const rollers = entryEl.querySelectorAll('.roller, [data-packed-dice]');
    const damages = [];

    for (const el of rollers) {
      if (el === clickedRoller || clickedRoller.contains(el) || el.contains(clickedRoller)) continue;
      const info = inspectRollerElement(el);
      if (info.isD20 || isRechargeRoller(el, info)) continue;
      if (!info.formula || !/\d*d\d+|\d+/.test(info.formula)) continue;
      damages.push({
        element: el,
        formula: info.formula,
        damageType: info.detectedDamageType || 'Damage',
      });
    }

    return damages;
  }

  function extractAttackMetadata(descText) {
    let attackSource = '';
    let range = '';
    if (!descText) return { attackSource, range };

    const srcMatch = descText.match(/\b((?:Melee|Ranged)\s+(?:Weapon|Spell)\s+Attack(?:\s+Roll)?)\b/i);
    if (srcMatch) attackSource = srcMatch[1];

    const rangeMatch = descText.match(/\b(?:reach|range)\s+([^.,;]+(?:\s*ft\.)?)/i);
    if (rangeMatch) range = rangeMatch[1].trim();

    return { attackSource, range };
  }

  function handleStatblockDiceClick(evt) {
    try {
      if (!evt.isTrusted) return;
      let target = evt.target;
      if (!target) return;
      if (target.nodeType !== Node.ELEMENT_NODE) target = target.parentElement;
      if (!target) return;

      const roller = target.closest('.roller, [data-packed-dice]');
      if (!roller) return;

      const info = inspectRollerElement(roller);
      const { detectedDamageType, isD20 } = info;
      const isRecharge = isRechargeRoller(roller, info);
      const isDamage = isRecharge ? false : info.isDamage;

      let attackName = roller.getAttribute('data-roll-name') || '';
      if (!attackName && roller.parentElement) {
        const heading = roller.parentElement.querySelector('b, strong, .entry-title');
        if (heading) {
          attackName = heading.textContent.trim().replace(/[.:–—\s]+$/, '');
        }
      }

      const statRoot = roller.closest('#pagecontent, .ve-stats, .stats');
      const entryBlock = roller.closest('.rd__b--3, .rd__b--4, .rd__b, .mon__stat-line');
      const paraBlock = roller.closest('p, li, .mon__stat-line');
      const trBlock = roller.closest('tr');
      const entryEl = paraBlock || entryBlock || (trBlock && !trBlock.querySelector('table') ? trBlock : null);

      let description = '';
      if (attackName && typeof window.findStatblockActionDescription === 'function') {
        const matched = window.findStatblockActionDescription(attackName, statRoot);
        if (matched?.text) description = matched.text;
      }

      if (!description && entryEl && typeof window.extractCleanStatblockText === 'function') {
        let rawDesc = window.extractCleanStatblockText(entryEl);
        if (attackName && rawDesc.startsWith(attackName)) {
          rawDesc = rawDesc.slice(attackName.length).replace(/^[.:\s]+/, '').trim();
        }
        if (rawDesc) description = rawDesc;
      }

      description = stripDcsFromDescription(description);
      const { attackSource, range } = extractAttackMetadata(description);

      let siblingDamageElements = [];
      if (!isDamage && isD20) {
        const searchContainers = [
          paraBlock,
          entryBlock,
          roller.parentElement,
          trBlock && !trBlock.querySelector('table') ? trBlock : null,
        ].filter((el, idx, arr) => {
          if (!el || arr.indexOf(el) !== idx) return false;
          const headings = el.querySelectorAll ? el.querySelectorAll('.entry-title-inner') : [];
          return headings.length <= 1;
        });

        for (const container of searchContainers) {
          siblingDamageElements = findSiblingDamageRollers(container, roller);
          if (siblingDamageElements.length > 0) break;
        }
      }

      if (
        detectedDamageType ||
        isDamage ||
        isRecharge ||
        attackName ||
        description ||
        siblingDamageElements.length > 0
      ) {
        cacheClickedRollInfo(
          detectedDamageType,
          attackName,
          isDamage,
          description,
          siblingDamageElements,
          attackSource,
          range,
          isRecharge,
        );
      }
    } catch (err) {
      log('Error in statblock click handler:', err);
    }
  }

  function extractDamageInfo(rawTitleText, itemTooltip, formulaStr, isDamage) {
    let damageType = '';
    let cleanTitle = rawTitleText || '';

    const searchStr = `${rawTitleText} ${itemTooltip} ${formulaStr}`;
    const match = searchStr.match(DAMAGE_TYPE_REGEX);
    if (match) {
      damageType = capitalizeWord(match[1]);
    }

    if (isDamage) {
      cleanTitle = cleanTitle
        .replace(
          /\s*\(\s*(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\s*(damage)?\s*\)/gi,
          '',
        )
        .replace(
          /\s*[-:]\s*(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\s*(damage)?/gi,
          '',
        )
        .replace(
          /\b(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\s*(damage)?\b/gi,
          '',
        )
        .trim()
        .replace(/^[-:–—\s]+|[-:–—\s]+$/g, '')
        .trim();

      if (!cleanTitle) cleanTitle = 'Damage';
    }

    return { cleanTitle, damageType };
  }

  function extractBreakdownValues(breakdownSpan, breakdownText) {
    const dieValues = [];
    if (breakdownSpan && breakdownSpan.innerHTML) {
      const html = breakdownSpan.innerHTML;
      const re = /(<span[^>]*class="[^"]*rll__dropped[^"]*"[^>]*>[\s\S]*?<\/span>)|\[([^\]]+)\]/gi;
      let m;
      while ((m = re.exec(html)) !== null) {
        if (m[1]) {
          const innerRe = /\[([^\]]+)\]/g;
          let innerM;
          while ((innerM = innerRe.exec(m[1])) !== null) {
            const num = parseInt(innerM[1].replace(/<[^>]+>/g, '').trim(), 10);
            if (!Number.isNaN(num)) dieValues.push({ value: num, discarded: true });
          }
        } else if (m[2]) {
          const num = parseInt(m[2].replace(/<[^>]+>/g, '').trim(), 10);
          if (!Number.isNaN(num)) dieValues.push({ value: num, discarded: false });
        }
      }
    } else if (breakdownText) {
      const re = /\[(\d+)\]/g;
      let m;
      while ((m = re.exec(breakdownText)) !== null) {
        dieValues.push({ value: parseInt(m[1], 10), discarded: false });
      }
    }
    return dieValues;
  }

  function parseRollItem(item) {
    const rollEle = item.querySelector('.roll');
    if (!rollEle) return null;

    let character = '';
    const wrp = item.closest('.out-roll-wrp');
    if (wrp && wrp.getAttribute('data-rollbox-last-rolled-by-name')) {
      character = wrp.getAttribute('data-rollbox-last-rolled-by-name').trim();
    }
    if (!character && wrp) {
      const prev = wrp.previousElementSibling;
      if (prev && prev.classList.contains('out-roll-id')) {
        character = prev.textContent.trim();
      }
    }

    const rawTitle = item.getAttribute('title') || '';
    const titleParts = rawTitle.split(/\s*—\s*/);
    if (!character && titleParts.length > 0 && titleParts[0].trim()) {
      character = titleParts[0].trim();
    }
    if (!character) character = 'Anon';

    let rawLabel = '';
    const labelEle = item.querySelector('.roll-label');
    if (labelEle) {
      rawLabel = labelEle.textContent.trim().replace(/:\s*$/, '');
    } else if (titleParts.length > 1 && titleParts[1].trim()) {
      rawLabel = titleParts[1].trim();
    }

    let formula = '';
    const formulaEle = item.querySelector('.ve-italic.ve-small') || item.querySelector('.ve-muted.ve-italic');
    if (formulaEle) {
      formula = formulaEle.textContent.trim();
    } else if (titleParts.length > 2 && titleParts[2].trim()) {
      formula = titleParts[2].trim();
    }

    let breakdownSpan = null;
    let breakdownText = '';
    const mutedSpans = item.querySelectorAll('span.ve-muted');
    for (const span of mutedSpans) {
      if (!span.classList.contains('ve-italic')) {
        breakdownSpan = span;
        breakdownText = span.textContent.trim();
        break;
      }
    }

    const breakdownDice = extractBreakdownValues(breakdownSpan, breakdownText);
    const totalText = rollEle.textContent.trim();
    const numericMatch = totalText.match(/-?\d+/);
    let total =
      totalText && !Number.isNaN(Number(totalText))
        ? Number(totalText)
        : numericMatch
          ? parseInt(numericMatch[0], 10)
          : breakdownDice.length > 0
            ? breakdownDice.filter((d) => !d.discarded).reduce((sum, d) => sum + d.value, 0)
            : 0;
    const isCritOverall = rollEle.classList.contains('roll-max');
    const isFumbleOverall = rollEle.classList.contains('roll-min');

    const cachedClick = getCachedRollInfo();
    const isAdvantage = formula.includes('dl1') || formula.includes('kh1');
    const isDisadvantage = formula.includes('dh1') || formula.includes('kl1');
    const isD20 = formula.includes('d20') || /^\s*d20/i.test(formula);

    const hasDamageType =
      DAMAGE_TYPE_REGEX.test(rawLabel) ||
      DAMAGE_TYPE_REGEX.test(rawTitle) ||
      DAMAGE_TYPE_REGEX.test(formula) ||
      Boolean(cachedClick && cachedClick.damageType);

    const itemFullText = item.textContent || '';
    const isRecharge =
      Boolean(cachedClick && cachedClick.isRecharge) ||
      (!hasDamageType &&
        !/damage/i.test(rawLabel) &&
        (/\brecharge\b/i.test(rawLabel) ||
          /\brecharge\b/i.test(rawTitle) ||
          /\b(recharged|did not recharge)\b/i.test(itemFullText)));

    let rechargeMin;
    let recharged;
    if (isRecharge) {
      const targetSource = `${rawLabel} ${rawTitle} ${cachedClick?.attackName || ''} ${itemFullText}`;
      const targetMatch = targetSource.match(/recharge\s*(\d+)(?:\s*[-–—]\s*\d+)?/i);
      rechargeMin = targetMatch ? parseInt(targetMatch[1], 10) : 5;
      if (total <= 0 && breakdownDice.length > 0) {
        total = breakdownDice[0].value;
      }
      if (/\bdid not recharge\b/i.test(itemFullText)) {
        recharged = false;
      } else if (/\brecharged\b/i.test(itemFullText)) {
        recharged = true;
      } else {
        recharged = total >= rechargeMin;
      }
    }

    const isDamage =
      !isD20 &&
      !isRecharge &&
      (/damage/i.test(rawLabel) ||
        hasDamageType ||
        Boolean(cachedClick && cachedClick.isDamage) ||
        /d(4|6|8|10|12)\b/i.test(formula));

    let { cleanTitle, damageType } = extractDamageInfo(rawLabel, rawTitle, formula, isDamage);
    if (isDamage && !damageType && cachedClick?.damageType) {
      damageType = cachedClick.damageType;
    }
    if (cachedClick?.attackName && (!cleanTitle || cleanTitle === 'Damage' || cleanTitle === 'Roll')) {
      cleanTitle = cachedClick.attackName;
    }

    let description = cachedClick?.description || '';
    if (
      !description &&
      cleanTitle &&
      cleanTitle !== 'Damage' &&
      cleanTitle !== 'Roll' &&
      typeof window.findStatblockActionDescription === 'function'
    ) {
      const matched = window.findStatblockActionDescription(cleanTitle);
      if (matched?.text) description = matched.text;
    }
    description = stripDcsFromDescription(description);

    const pendingDamageElements =
      !isDamage && isD20 && cachedClick?.siblingDamageElements ? cachedClick.siblingDamageElements : undefined;

    if (cachedClick) {
      cachedRollInfo.timestamp = 0;
    }

    const modMatch = formula.match(/([+-]\s*\d+)\s*$/);
    const modifier = modMatch ? parseInt(modMatch[1].replace(/\s+/g, ''), 10) : 0;

    const d20Rolls = [];

    if (isD20 && (isAdvantage || isDisadvantage) && breakdownSpan) {
      const droppedEl = breakdownSpan.querySelector('.rll__dropped');
      if (droppedEl) {
        const droppedVal = parseInt(droppedEl.textContent.replace(/\D/g, ''), 10);
        const keptVal = total - modifier;
        const isDroppedFirst =
          breakdownSpan.innerHTML.indexOf(droppedEl.outerHTML) <
          breakdownSpan.innerHTML.indexOf(`[${keptVal}]`);
        const droppedObj = { value: droppedVal, kept: false };
        const keptObj = { value: keptVal, kept: true };
        if (isDroppedFirst) d20Rolls.push(droppedObj, keptObj);
        else d20Rolls.push(keptObj, droppedObj);
      }
    }

    if (isD20 && d20Rolls.length === 0) {
      const dieVal = total - modifier;
      d20Rolls.push({ value: dieVal, kept: true });
    }

    const keptD20 = d20Rolls.find((d) => d.kept)?.value;
    const isCrit = isRecharge ? false : isD20 ? keptD20 === 20 : isCritOverall;
    const isFumble = isRecharge ? false : isD20 ? keptD20 === 1 : isFumbleOverall;

    const creatureName =
      character && character !== 'Anon' && character !== 'DM' ? character : undefined;

    let category = 'attack';
    if (isDamage) category = 'damage';
    else if (/\binitiative\b/i.test(cleanTitle)) category = 'initiative';
    else if (/\bsav(?:e|ing throw)\b/i.test(cleanTitle)) category = 'save';
    else if (/\bcheck\b/i.test(cleanTitle)) category = 'skill';
    else if (isRecharge) category = 'feature';

    return {
      creatureName,
      title:
        isRecharge && (!cleanTitle || cleanTitle === 'Damage' || cleanTitle === 'Roll')
          ? 'Recharge'
          : cleanTitle || (isRecharge ? 'Recharge' : isDamage ? 'Damage' : 'Roll'),
      category,
      advantageMode: isAdvantage ? 'advantage' : isDisadvantage ? 'disadvantage' : 'normal',
      formula,
      d20Rolls,
      diceResults: breakdownDice.filter((d) => !d.discarded).map((d) => d.value),
      total,
      isCrit,
      isFumble,
      isDamage,
      isRecharge,
      rechargeMin,
      recharged,
      damageType: damageType || undefined,
      pendingDamageElements,
      description: description || undefined,
    };
  }

  function toTiny20Payload(roll) {
    const now = Date.now();
    const showName = dmState.tiny20_dm_show_name;
    const showDesc = dmState.tiny20_dm_show_descriptions;
    const showAttackName = dmState.tiny20_dm_show_attack_name;
    const visibleCreature = showName ? roll.creatureName : undefined;
    const fallbackTitle = roll.isRecharge
      ? 'Recharge'
      : roll.category === 'damage' || roll.isDamage
        ? 'Damage'
        : roll.category === 'save'
          ? 'Saving Throw'
          : roll.category === 'skill'
            ? 'Ability Check'
            : roll.category === 'initiative'
              ? 'Initiative'
              : roll.category === 'attack'
                ? 'Attack'
                : 'Roll';
    const visibleTitle = roll.isRecharge ? 'Recharge' : showAttackName ? roll.title : fallbackTitle;
    const damageParts = Array.isArray(roll.damages)
      ? roll.damages
      : roll.isDamage
        ? [
            {
              formula: roll.formula || '',
              diceResults: roll.diceResults || [],
              total: roll.total,
              type: roll.damageType || 'Damage',
            },
          ]
        : [];

    return {
      id: `dm-${now}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: now,
      createdAt: now,
      isDmRoll: true,
      senderRole: 'GM',
      creatureName: visibleCreature,
      characterName: visibleCreature || 'DM',
      title: visibleTitle,
      category: roll.category || 'attack',
      advantageMode: roll.advantageMode || 'normal',
      formula: roll.formula,
      d20Rolls: Array.isArray(roll.d20Rolls) ? roll.d20Rolls : [],
      diceResults: Array.isArray(roll.diceResults) ? roll.diceResults : [],
      total: roll.total,
      isCrit: Boolean(roll.isCrit),
      isFumble: Boolean(roll.isFumble),
      isRecharge: Boolean(roll.isRecharge),
      rechargeMin: typeof roll.rechargeMin === 'number' ? roll.rechargeMin : undefined,
      recharged: typeof roll.recharged === 'boolean' ? roll.recharged : undefined,
      damageParts,
      description: roll.isRecharge ? undefined : showDesc ? roll.description : undefined,
      whisper: Boolean(roll.whisper || dmState.tiny20_dm_whisper),
    };
  }

  function sendRollToTiny20(roll) {
    if (!dmState.tiny20_dm_bridge_enabled) {
      log('DM Bridge is OFF; roll skipped.');
      return;
    }
    const payload = toTiny20Payload(roll);
    log('Sending DM roll to Tiny 20:', payload);
    try {
      chrome.runtime.sendMessage({ type: 'TINY_EXT_ROLL', payload }, () => {
        void chrome.runtime.lastError;
      });
    } catch (err) {
      log('Extension context disconnected:', err.message);
    }
  }

  function flushAutoRollCollector() {
    if (!autoRollCollector.active) return;
    const baseRoll = autoRollCollector.baseRoll;
    const collected = autoRollCollector.collectedDamages.slice();

    autoRollCollector.active = false;
    autoRollCollector.baseRoll = null;
    autoRollCollector.expectedCount = 0;
    autoRollCollector.expectedTypes = [];
    autoRollCollector.collectedDamages = [];
    autoRollCollector.timer = null;

    if (!baseRoll) return;
    if (collected.length > 0) {
      baseRoll.damages = collected;
    }
    sendRollToTiny20(baseRoll);
  }

  function handleParsedRoll(roll) {
    if (!dmState.tiny20_dm_bridge_enabled) {
      return;
    }
    if (autoRollCollector.active && roll.isDamage) {
      const idx = autoRollCollector.collectedDamages.length;
      const expectedType = autoRollCollector.expectedTypes[idx] || roll.damageType || 'Damage';
      autoRollCollector.collectedDamages.push({
        formula: roll.formula || '',
        diceResults: roll.diceResults || [],
        total: roll.total,
        type: expectedType,
      });

      if (autoRollCollector.collectedDamages.length >= autoRollCollector.expectedCount) {
        if (autoRollCollector.timer) {
          clearTimeout(autoRollCollector.timer);
          autoRollCollector.timer = null;
        }
        flushAutoRollCollector();
      }
      return;
    }

    const damageTargets = roll.pendingDamageElements;
    delete roll.pendingDamageElements;

    if (dmState.tiny20_dm_auto_damage && damageTargets && damageTargets.length > 0) {
      if (autoRollCollector.active) {
        flushAutoRollCollector();
      }
      autoRollCollector = {
        active: true,
        baseRoll: roll,
        expectedCount: damageTargets.length,
        expectedTypes: damageTargets.map((d) => d.damageType || 'Damage'),
        collectedDamages: [],
        timer: setTimeout(flushAutoRollCollector, 250),
      };

      for (const target of damageTargets) {
        if (target.element && typeof target.element.dispatchEvent === 'function') {
          target.element.dispatchEvent(
            new MouseEvent('click', {
              bubbles: true,
              cancelable: true,
              shiftKey: Boolean(roll.isCrit),
            }),
          );
        }
      }
      return;
    }

    sendRollToTiny20(roll);
  }

  function processRollElement(item) {
    if (!item || item.dataset.tiny20Processed === 'true') return;
    item.dataset.tiny20Processed = 'true';

    const roll = parseRollItem(item);
    if (!roll) {
      setTimeout(() => {
        const retryRoll = parseRollItem(item);
        if (retryRoll) handleParsedRoll(retryRoll);
      }, 20);
      return;
    }

    handleParsedRoll(roll);
  }

  function scanNodeForRolls(node) {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.classList?.contains('out-roll-item')) {
      processRollElement(node);
    }
    if (node.querySelectorAll) {
      const children = node.querySelectorAll('.out-roll-item');
      for (const child of children) {
        processRollElement(child);
      }
    }
  }

  // --- Condition Description Button ("Send to Tiny 20") ---
  function extractConditionDescription(container, conditionName) {
    const rows = container.querySelectorAll('tr');
    const parts = [];
    if (rows.length > 0) {
      for (const row of rows) {
        if (row.querySelector('.stats-name, .ve-tbl-border, .stats-source-footer')) continue;
        const text =
          typeof window.extractCleanStatblockText === 'function'
            ? window.extractCleanStatblockText(row)
            : (row.textContent || '').trim();
        if (!text || text === conditionName || /^Source:/i.test(text)) continue;
        parts.push(text);
      }
    } else {
      const bodyEl = container.querySelector('.rd__b, .hwin__wrp-stats, .ve-stats') || container;
      const text =
        typeof window.extractCleanStatblockText === 'function'
          ? window.extractCleanStatblockText(bodyEl)
          : (bodyEl.textContent || '').trim();
      if (text) parts.push(text);
    }
    return parts.join('\n').trim();
  }

  function tryInjectConditionButton(container) {
    if (!container || container.getAttribute('data-tiny20-cond-injected') === 'true') return;
    if (container.querySelector('.initial-message')) return;
    const nameEl = container.querySelector('.stats-name');
    if (!nameEl) return;

    const nameClone = nameEl.cloneNode(true);
    nameClone.querySelectorAll('.stats-source, .tiny20-dm-cond-btn').forEach((n) => n.remove());
    const conditionName = (nameClone.textContent || '').trim();
    if (!conditionName) return;

    const isConditionsPage = window.location.pathname.toLowerCase().includes('conditionsdiseases');
    const isConditionTitle = CONDITION_NAME_REGEX.test(conditionName);
    const isMonsterStatblock = Boolean(container.querySelector('.mon__wrp-size-type-align'));
    if (isMonsterStatblock || (!isConditionsPage && !isConditionTitle)) return;

    container.setAttribute('data-tiny20-cond-injected', 'true');
    ensureDmConditionStyles();

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tiny20-dm-cond-btn ${
      currentDmTheme === 'light' ? 'tiny20-theme-light' : 'tiny20-theme-dark'
    }`;
    btn.textContent = 'Send to Tiny 20';
    btn.title = 'Send condition description to Tiny 20';

    btn.addEventListener('click', (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      if (!dmState.tiny20_dm_bridge_enabled) return;
      const description = extractConditionDescription(container, conditionName);
      if (!description) return;
      sendRollToTiny20({
        creatureName: 'Condition',
        title: conditionName,
        category: 'feature',
        advantageMode: 'normal',
        d20Rolls: [],
        diceResults: [],
        total: 0,
        isCrit: false,
        isFumble: false,
        isDamage: false,
        description,
      });
      const prevText = btn.textContent;
      btn.textContent = 'Sent!';
      setTimeout(() => {
        btn.textContent = prevText;
      }, 1200);
    });

    const targetParent =
      nameEl.closest('th, .hwin__wrp-title, .stats-name-wrap') || nameEl.parentElement || nameEl;
    targetParent.appendChild(btn);
  }

  function scanNodeForConditions(root) {
    if (!root || root.nodeType !== Node.ELEMENT_NODE) return;
    const candidates = [];
    if (root.id === 'pagecontent' || root.classList?.contains('hwin')) {
      candidates.push(root);
    }
    if (root.querySelectorAll) {
      root.querySelectorAll('#pagecontent, .hwin').forEach((el) => candidates.push(el));
    }
    candidates.forEach(tryInjectConditionButton);
  }

  function mountDmControlDock() {
    if (document.getElementById('tiny20-dm-dock-host')) return;
    if (!document.body) {
      window.addEventListener('DOMContentLoaded', mountDmControlDock, { once: true });
      return;
    }

    const DM_COLLAPSED_KEY = 'tiny20_dm_dock_collapsed';
    let isCollapsed = true;
    try {
      const saved = localStorage.getItem(DM_COLLAPSED_KEY);
      if (saved === 'false') isCollapsed = false;
    } catch {
      isCollapsed = true;
    }

    const TOGGLE_SIZE = 48;
    const EDGE_PAD = 12;

    function clampDmPos(left, top) {
      const maxLeft = Math.max(EDGE_PAD, window.innerWidth - TOGGLE_SIZE - EDGE_PAD);
      const maxTop = Math.max(EDGE_PAD, window.innerHeight - TOGGLE_SIZE - EDGE_PAD);
      return {
        left: Math.round(Math.min(Math.max(EDGE_PAD, left), maxLeft)),
        top: Math.round(Math.min(Math.max(EDGE_PAD, top), maxTop)),
      };
    }

    let dockPos = savedDmDockPos
      ? clampDmPos(savedDmDockPos.left, savedDmDockPos.top)
      : clampDmPos(20, window.innerHeight - 68);

    const host = document.createElement('div');
    host.id = 'tiny20-dm-dock-host';
    Object.assign(host.style, {
      position: 'fixed',
      left: `${dockPos.left}px`,
      top: `${dockPos.top}px`,
      width: `${TOGGLE_SIZE}px`,
      height: `${TOGGLE_SIZE}px`,
      overflow: 'visible',
      zIndex: '2147483640',
      pointerEvents: 'none',
    });
    document.body.appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        *, *::before, *::after { box-sizing: border-box; }
        .overlay-root {
          position: relative;
          width: 48px;
          height: 48px;
          overflow: visible;
          pointer-events: none;
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          -webkit-font-smoothing: antialiased;
        }
        .dm-popover-stack {
          position: absolute;
          display: flex;
          gap: 8px;
          width: max-content;
          overflow: visible;
          pointer-events: none;
        }
        .overlay-root.open-up .dm-popover-stack {
          bottom: 56px;
          top: auto;
          flex-direction: column;
        }
        .overlay-root.open-down .dm-popover-stack {
          top: 56px;
          bottom: auto;
          flex-direction: column-reverse;
        }
        .overlay-root.align-left .dm-popover-stack {
          left: 0;
          right: auto;
          align-items: flex-start;
        }
        .overlay-root.align-right .dm-popover-stack {
          right: 0;
          left: auto;
          align-items: flex-end;
        }
        .floating-pills {
          display: flex;
          flex-wrap: nowrap;
          align-items: center;
          gap: 6px;
          width: max-content;
          white-space: nowrap;
          pointer-events: auto;
        }
        .overlay-root.align-right .floating-pills {
          justify-content: flex-end;
        }
        .floating-pills.is-empty {
          display: none;
        }
        .status-pill {
          height: 26px;
          padding: 3px 10px;
          border-radius: 9999px;
          font-size: 11.5px;
          font-weight: 600;
          white-space: nowrap;
          flex-shrink: 0;
          display: inline-flex;
          align-items: center;
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
        }
        @keyframes dmDockExpandUp {
          from { opacity: 0; transform: translateY(6px) scale(0.97); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .dock-container {
          width: 260px;
          border-radius: 20px;
          padding: 14px;
          display: flex;
          flex-direction: column;
          gap: 10px;
          pointer-events: auto;
          animation: dmDockExpandUp 160ms cubic-bezier(0.2, 0.8, 0.2, 1);
          backdrop-filter: blur(14px) saturate(165%);
          -webkit-backdrop-filter: blur(14px) saturate(165%);
        }
        .dock-container.is-collapsed {
          display: none;
          pointer-events: none;
        }
        .dm-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding-bottom: 10px;
          border-bottom: 0.5px solid var(--divider);
          cursor: grab;
          touch-action: none;
          user-select: none;
        }
        .dm-header.is-dragging {
          cursor: grabbing;
        }
        .dm-title {
          font-size: 13.5px;
          font-weight: 700;
          color: var(--text-primary);
          letter-spacing: -0.01em;
        }
        .dm-toggles-list {
          display: flex;
          flex-direction: column;
          gap: 9px;
          transition: opacity 140ms ease;
        }
        .dm-toggles-list.is-dimmed {
          opacity: 0.45;
        }
        .dm-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }
        .dm-label {
          font-size: 12.5px;
          font-weight: 600;
          color: var(--text-secondary);
        }
        .switch-btn {
          position: relative;
          width: 40px;
          height: 22px;
          border-radius: 9999px;
          border: none;
          padding: 2.5px;
          cursor: pointer;
          flex-shrink: 0;
          background: var(--switch-off);
          transition: background 140ms ease;
        }
        .switch-btn[aria-checked="true"] {
          background: var(--emerald);
        }
        .switch-knob {
          position: absolute;
          top: 2.5px;
          left: 2.5px;
          width: 17px;
          height: 17px;
          border-radius: 50%;
          background: var(--knob-off);
          transition: transform 140ms ease, background 140ms ease;
        }
        .switch-btn[aria-checked="true"] .switch-knob {
          transform: translateX(18px);
          background: var(--on-emerald);
        }
        .dock-toggle-btn {
          position: relative;
          width: 48px;
          height: 48px;
          border-radius: 9999px;
          padding: 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: grab;
          touch-action: none;
          user-select: none;
          pointer-events: auto;
          color: var(--text-primary);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          transition: border-color 140ms ease, transform 100ms ease;
        }
        .dock-toggle-btn.is-dragging {
          cursor: grabbing;
        }
        .dock-toggle-btn:active:not(.is-dragging) {
          transform: scale(0.95);
        }
        .toggle-active-dot {
          position: absolute;
          top: 3px;
          right: 3px;
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: var(--emerald);
          border: 1px solid rgba(0, 0, 0, 0.25);
        }
        .toggle-active-dot.is-off {
          background: var(--amber);
        }

        /* Dark Mode (Default) */
        .overlay-root.theme-dark {
          --text-primary: #F1F1F3;
          --text-secondary: #C6C6CD;
          --divider: rgba(255, 255, 255, 0.10);
          --switch-off: rgba(0, 0, 0, 0.36);
          --knob-off: #E5E2E3;
          --emerald: #68DBA9;
          --on-emerald: #002114;
          --amber: #F59E0B;
        }
        .overlay-root.theme-dark .dock-container,
        .overlay-root.theme-dark .dock-toggle-btn {
          background: rgba(16, 17, 20, 0.68);
          border: 1px solid rgba(255, 255, 255, 0.18);
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
        }
        .overlay-root.theme-dark .dock-toggle-btn:hover {
          border-color: rgba(104, 219, 169, 0.52);
        }
        .overlay-root.theme-dark .status-pill {
          background: rgba(104, 219, 169, 0.20);
          border: 1px solid rgba(104, 219, 169, 0.52);
          color: #68DBA9;
        }
        .overlay-root.theme-dark .status-pill.is-warn {
          background: rgba(245, 158, 11, 0.22);
          border-color: rgba(245, 158, 11, 0.55);
          color: #FCD34D;
        }

        /* Light Mode (Milky Glass + Solid Opaque #059669 Emerald) */
        .overlay-root.theme-light {
          --text-primary: #0F172A;
          --text-secondary: #334155;
          --divider: rgba(15, 23, 42, 0.10);
          --switch-off: rgba(15, 23, 42, 0.16);
          --knob-off: #FFFFFF;
          --emerald: #059669;
          --on-emerald: #FFFFFF;
          --amber: #D97706;
        }
        .overlay-root.theme-light .dock-container,
        .overlay-root.theme-light .dock-toggle-btn {
          background: rgba(255, 255, 255, 0.72);
          border: 1px solid rgba(15, 23, 42, 0.16);
          box-shadow: 0 10px 28px rgba(15, 23, 42, 0.12);
        }
        .overlay-root.theme-light .dock-toggle-btn:hover {
          border-color: #059669;
        }
        .overlay-root.theme-light .status-pill {
          background: #059669;
          border: 1px solid #047857;
          color: #FFFFFF;
          box-shadow: 0 2px 6px rgba(15, 23, 42, 0.14);
          backdrop-filter: none;
          -webkit-backdrop-filter: none;
        }
        .overlay-root.theme-light .status-pill.is-warn {
          background: #D97706;
          border-color: #B45309;
          color: #FFFFFF;
        }
      </style>
      <div class="overlay-root theme-dark open-up align-left" id="tiny20-dm-root">
        <div class="dm-popover-stack" id="tiny20-dm-stack">
          <div class="floating-pills is-empty" id="tiny20-dm-pills"></div>
          <div class="dock-container is-collapsed" id="tiny20-dm-dock">
            <div class="dm-header" id="tiny20-dm-header">
              <span class="dm-title">DM Controls</span>
              <button type="button" class="switch-btn" data-dm-key="tiny20_dm_bridge_enabled" role="switch" aria-checked="true" aria-label="DM Bridge">
                <span class="switch-knob"></span>
              </button>
            </div>
            <div class="dm-toggles-list" id="tiny20-dm-toggles">
              <div class="dm-row">
                <span class="dm-label">Whisper Rolls</span>
                <button type="button" class="switch-btn" data-dm-key="tiny20_dm_whisper" role="switch" aria-checked="false" aria-label="Whisper Rolls">
                  <span class="switch-knob"></span>
                </button>
              </div>
              <div class="dm-row">
                <span class="dm-label">Creature Name</span>
                <button type="button" class="switch-btn" data-dm-key="tiny20_dm_show_name" role="switch" aria-checked="true" aria-label="Creature Name">
                  <span class="switch-knob"></span>
                </button>
              </div>
              <div class="dm-row">
                <span class="dm-label">Descriptions</span>
                <button type="button" class="switch-btn" data-dm-key="tiny20_dm_show_descriptions" role="switch" aria-checked="true" aria-label="Descriptions">
                  <span class="switch-knob"></span>
                </button>
              </div>
              <div class="dm-row">
                <span class="dm-label">Attack Name</span>
                <button type="button" class="switch-btn" data-dm-key="tiny20_dm_show_attack_name" role="switch" aria-checked="false" aria-label="Attack Name">
                  <span class="switch-knob"></span>
                </button>
              </div>
              <div class="dm-row">
                <span class="dm-label">Auto Damage</span>
                <button type="button" class="switch-btn" data-dm-key="tiny20_dm_auto_damage" role="switch" aria-checked="true" aria-label="Auto Damage">
                  <span class="switch-knob"></span>
                </button>
              </div>
            </div>
          </div>
        </div>
        <button type="button" class="dock-toggle-btn" id="tiny20-dm-toggle-btn" aria-expanded="false" title="Toggle Tiny 20 DM Controls">
          <span class="toggle-active-dot" id="tiny20-dm-dot"></span>
          <span id="tiny20-dm-icon" style="display:inline-flex;align-items:center;justify-content:center;"></span>
        </button>
      </div>
    `;

    dmDockRootEl = shadow.getElementById('tiny20-dm-root');
    const dockEl = shadow.getElementById('tiny20-dm-dock');
    const dmHeaderEl = shadow.getElementById('tiny20-dm-header');
    const pillsEl = shadow.getElementById('tiny20-dm-pills');
    const togglesListEl = shadow.getElementById('tiny20-dm-toggles');
    const toggleBtn = shadow.getElementById('tiny20-dm-toggle-btn');
    const dotEl = shadow.getElementById('tiny20-dm-dot');
    const iconEl = shadow.getElementById('tiny20-dm-icon');
    const switchBtns = Array.from(shadow.querySelectorAll('.switch-btn'));

    function updateExpansionDirection() {
      if (!dmDockRootEl) return;
      const openDown = dockPos.top < window.innerHeight / 2;
      const alignRight = dockPos.left > window.innerWidth / 2;
      dmDockRootEl.classList.toggle('open-down', openDown);
      dmDockRootEl.classList.toggle('open-up', !openDown);
      dmDockRootEl.classList.toggle('align-right', alignRight);
      dmDockRootEl.classList.toggle('align-left', !alignRight);
    }

    applyDmDockPosFn = (left, top) => {
      dockPos = clampDmPos(left, top);
      host.style.left = `${dockPos.left}px`;
      host.style.top = `${dockPos.top}px`;
      updateExpansionDirection();
    };

    const DM_ICON_SVG = `
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
        <polygon points="12 2 21 7 21 17 12 22 3 17 3 7"></polygon>
        <text x="12" y="15.1" text-anchor="middle" fill="currentColor" stroke="none" font-size="7.8" font-weight="800" font-family="Inter, sans-serif">DM</text>
      </svg>
    `;
    const CHEVRON_DOWN_SVG = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="6 9 12 15 18 9"></polyline>
      </svg>
    `;

    renderDmDockStateFn = () => {
      for (const btn of switchBtns) {
        const key = btn.getAttribute('data-dm-key');
        if (key) {
          btn.setAttribute('aria-checked', String(Boolean(dmState[key])));
        }
      }
      if (togglesListEl) {
        togglesListEl.classList.toggle('is-dimmed', !dmState.tiny20_dm_bridge_enabled);
      }
      if (dotEl) {
        dotEl.classList.toggle('is-off', !dmState.tiny20_dm_bridge_enabled);
      }
      if (dockEl) {
        dockEl.classList.toggle('is-collapsed', isCollapsed);
      }
      if (toggleBtn) {
        toggleBtn.setAttribute('aria-expanded', String(!isCollapsed));
      }
      if (iconEl) {
        iconEl.innerHTML = isCollapsed ? DM_ICON_SVG : CHEVRON_DOWN_SVG;
      }

      const pills = [];
      if (!dmState.tiny20_dm_bridge_enabled) {
        pills.push({ label: 'Bridge Off', warn: true });
      }
      if (dmState.tiny20_dm_whisper) {
        pills.push({ label: 'Whisper', warn: false });
      }
      if (!dmState.tiny20_dm_show_name) {
        pills.push({ label: 'Hidden Name', warn: false });
      }
      if (pillsEl) {
        if (pills.length === 0) {
          pillsEl.classList.add('is-empty');
          pillsEl.innerHTML = '';
        } else {
          pillsEl.classList.remove('is-empty');
          pillsEl.innerHTML = pills
            .map((p) => `<span class="status-pill${p.warn ? ' is-warn' : ''}">${p.label}</span>`)
            .join('');
        }
      }
    };

    for (const btn of switchBtns) {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-dm-key');
        if (!key) return;
        setDmSetting(key, !dmState[key]);
      });
    }

    function toggleDmCollapsed() {
      isCollapsed = !isCollapsed;
      try {
        localStorage.setItem(DM_COLLAPSED_KEY, String(isCollapsed));
      } catch {
        // Ignore storage errors
      }
      updateExpansionDirection();
      renderDmDockStateFn();
    }

    function attachDragHandlers(el, onShortTap, ignoreSelector) {
      if (!el) return;
      let activePointerId = null;
      let startX = 0;
      let startY = 0;
      let startLeft = 0;
      let startTop = 0;
      let didDrag = false;
      let suppressNextClick = false;

      el.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0) return;
        if (ignoreSelector && ev.target instanceof Element && ev.target.closest(ignoreSelector)) {
          return;
        }
        activePointerId = ev.pointerId;
        startX = ev.clientX;
        startY = ev.clientY;
        startLeft = dockPos.left;
        startTop = dockPos.top;
        didDrag = false;
        try {
          el.setPointerCapture(ev.pointerId);
        } catch {
          // Ignore pointer capture errors
        }
      });

      el.addEventListener('pointermove', (ev) => {
        if (activePointerId !== ev.pointerId) return;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!didDrag && Math.hypot(dx, dy) > 5) {
          didDrag = true;
          el.classList.add('is-dragging');
        }
        if (didDrag) {
          applyDmDockPosFn(startLeft + dx, startTop + dy);
        }
      });

      const endDrag = (ev, cancelled) => {
        if (activePointerId !== ev.pointerId) return;
        activePointerId = null;
        el.classList.remove('is-dragging');
        try {
          if (el.hasPointerCapture(ev.pointerId)) {
            el.releasePointerCapture(ev.pointerId);
          }
        } catch {
          // Ignore pointer capture errors
        }
        if (didDrag) {
          suppressNextClick = true;
          setTimeout(() => {
            suppressNextClick = false;
          }, 0);
          savedDmDockPos = { left: dockPos.left, top: dockPos.top };
          try {
            chrome.storage?.local?.set?.({ tiny20_dm_dock_pos: savedDmDockPos });
          } catch {
            // Ignore storage errors
          }
        } else if (!cancelled && typeof onShortTap === 'function') {
          suppressNextClick = true;
          setTimeout(() => {
            suppressNextClick = false;
          }, 0);
          onShortTap();
        }
      };

      el.addEventListener('pointerup', (ev) => endDrag(ev, false));
      el.addEventListener('pointercancel', (ev) => endDrag(ev, true));
      el.addEventListener('click', (ev) => {
        if (suppressNextClick) {
          ev.preventDefault();
          ev.stopPropagation();
          return;
        }
        if (ev.detail === 0 && typeof onShortTap === 'function') {
          onShortTap();
        }
      });
    }

    attachDragHandlers(toggleBtn, toggleDmCollapsed, null);
    attachDragHandlers(dmHeaderEl, null, 'button');

    window.addEventListener('resize', () => {
      applyDmDockPosFn(dockPos.left, dockPos.top);
    });

    updateExpansionDirection();
    applyDmTheme(currentDmTheme);
    renderDmDockStateFn();
  }

  function startObservers() {
    if (window.__tiny20DmObserversStarted) return;
    window.__tiny20DmObserversStarted = true;

    mountDmControlDock();
    document.addEventListener('click', handleStatblockDiceClick, true);

    document.querySelectorAll('.out-roll-item').forEach((el) => {
      el.dataset.tiny20Processed = 'true';
    });

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'childList') {
          for (const addedNode of mutation.addedNodes) {
            scanNodeForRolls(addedNode);
            scanNodeForConditions(addedNode);
          }
        }
      }
    });

    observer.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true,
    });

    scanNodeForConditions(document.body || document.documentElement);
    log('Tiny 20 DM roller initialized on:', window.location.href);
  }

  if (isCompatibleRollerPage()) {
    startObservers();
  } else {
    const compatObserver = new MutationObserver(() => {
      if (isCompatibleRollerPage()) {
        compatObserver.disconnect();
        startObservers();
      }
    });
    compatObserver.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true,
    });
    setTimeout(() => compatObserver.disconnect(), 10000);
  }
})();
