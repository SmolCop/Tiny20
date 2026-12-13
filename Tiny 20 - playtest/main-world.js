(() => {
  const BRIDGE_FLAG = '__tiny_ext_ddb_roll__';
  const forwardedIds = new Set();

  function forwardRollMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    const eventType = msg.eventType || msg.type || '';
    if (eventType !== 'dice/roll/fulfilled') return;

    const msgId = msg.id || msg.data?.rollId || `${msg.dateTime || Date.now()}`;
    if (forwardedIds.has(msgId)) return;
    forwardedIds.add(msgId);
    if (forwardedIds.size > 200) {
      const first = forwardedIds.values().next().value;
      if (first) forwardedIds.delete(first);
    }

    try {
      const safe = JSON.parse(JSON.stringify(msg));
      window.postMessage({ [BRIDGE_FLAG]: true, message: safe }, '*');
    } catch {
      // Ignore unserializable payloads
    }
  }

  // 1. Hook D&D Beyond's page-context Message Broker when available
  let mbHooked = false;
  function tryHookMessageBroker() {
    if (mbHooked) return true;
    try {
      const key = Symbol.for('@dndbeyond/message-broker-lib');
      const mb = window[key];
      if (mb && typeof mb.subscribe === 'function') {
        mb.subscribe((msg) => forwardRollMessage(msg));
        mbHooked = true;
        return true;
      }
    } catch {
      // Ignore
    }
    return false;
  }

  if (!tryHookMessageBroker()) {
    const mbTimer = setInterval(() => {
      if (tryHookMessageBroker()) clearInterval(mbTimer);
    }, 250);
    setTimeout(() => clearInterval(mbTimer), 20000);
  }

  // 2. Passively intercept Game Log WebSocket messages (even when Game Log drawer is closed)
  const NativeWebSocket = window.WebSocket;
  if (typeof NativeWebSocket === 'function') {
    const WrappedWebSocket = function (url, protocols) {
      const ws =
        protocols !== undefined
          ? new NativeWebSocket(url, protocols)
          : new NativeWebSocket(url);

      ws.addEventListener('message', (ev) => {
        if (typeof ev.data !== 'string') return;
        try {
          const parsed = JSON.parse(ev.data);
          if (parsed && (parsed.eventType === 'dice/roll/fulfilled' || parsed.type === 'dice/roll/fulfilled')) {
            forwardRollMessage(parsed);
          } else if (parsed?.data && parsed.data.eventType === 'dice/roll/fulfilled') {
            forwardRollMessage(parsed.data);
          }
        } catch {
          // Ignore non-JSON frames
        }
      });

      return ws;
    };
    WrappedWebSocket.prototype = NativeWebSocket.prototype;
    Object.assign(WrappedWebSocket, NativeWebSocket);
    window.WebSocket = WrappedWebSocket;
  }

  // 3. Passively inspect fetch responses from game-log-api endpoints
  const nativeFetch = window.fetch;
  if (typeof nativeFetch === 'function') {
    window.fetch = async function (...args) {
      const response = await nativeFetch.apply(this, args);
      try {
        const url = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
        if (/game-log|dice\/roll/i.test(url)) {
          const clone = response.clone();
          clone
            .json()
            .then((json) => {
              if (Array.isArray(json?.data)) {
                json.data.forEach(forwardRollMessage);
              } else if (json) {
                forwardRollMessage(json);
              }
            })
            .catch(() => {});
        }
      } catch {
        // Ignore fetch inspection errors
      }
      return response;
    };
  }
})();
