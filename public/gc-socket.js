/* GlassChat native WebSocket transport for Cloudflare Workers. */
(() => {
  const API_BASE = 'https://glasschat-api.jdrochotte.workers.dev';
  window.GC_API_BASE = API_BASE;
  const originalFetch = window.fetch.bind(window);
  window.fetch = (resource, options) => {
    const raw = typeof resource === 'string' ? resource : resource?.url;
    if (raw && raw.startsWith('/api/')) resource = API_BASE + raw;
    return originalFetch(resource, options);
  };

  window.io = function glassChatSocketFactory() {
    const listeners = new Map();
    let ws = null, connected = false, closedByUser = false, reconnectTimer = null;
    let retryDelay = 600, socketId = null;
    const queue = [];

    const dispatch = (event, data) => {
      const handlers = listeners.get(event) || [];
      handlers.slice().forEach(fn => { try { fn(data); } catch (err) { console.error('GlassChat event handler failed:', event, err); } });
    };
    const flush = () => {
      while (connected && queue.length) {
        const item = queue.shift();
        try { ws.send(JSON.stringify(item)); } catch { queue.unshift(item); break; }
      }
    };
    const connect = () => {
      if (closedByUser || (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING))) return;
      const clientId = localStorage.getItem('gc_client_id') || '';
      const url = API_BASE.replace(/^http/, 'ws') + '/socket?clientId=' + encodeURIComponent(clientId);
      try { ws = new WebSocket(url); } catch { scheduleReconnect(); return; }
      ws.onopen = () => { connected = true; retryDelay = 600; flush(); };
      ws.onmessage = event => {
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (!message || typeof message.event !== 'string') return;
        if (message.event === 'connect') {
          socketId = message.data?.id || null;
          socket.id = socketId;
          dispatch('connect', message.data);
        } else {
          dispatch(message.event, message.data);
        }
      };
      ws.onerror = () => {};
      ws.onclose = () => {
        const wasConnected = connected;
        connected = false; socketId = null; socket.id = null; ws = null;
        if (wasConnected) dispatch('disconnect', 'transport close');
        scheduleReconnect();
      };
    };
    const scheduleReconnect = () => {
      if (closedByUser || reconnectTimer) return;
      reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, retryDelay);
      retryDelay = Math.min(8000, Math.round(retryDelay * 1.7));
    };

    const socket = {
      id: null,
      connected: false,
      on(event, handler) {
        if (!listeners.has(event)) listeners.set(event, []);
        listeners.get(event).push(handler);
        return socket;
      },
      off(event, handler) {
        if (!listeners.has(event)) return socket;
        listeners.set(event, listeners.get(event).filter(fn => fn !== handler));
        return socket;
      },
      emit(event, data) {
        const item = { event, data };
        if (connected && ws?.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify(item)); } catch { queue.push(item); }
        } else {
          queue.push(item);
          if (!ws || ws.readyState === WebSocket.CLOSED) connect();
        }
        return socket;
      },
      disconnect() {
        closedByUser = true;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = null;
        if (ws) ws.close(1000, 'client disconnect');
        return socket;
      },
      connect() { closedByUser = false; connect(); return socket; }
    };
    Object.defineProperty(socket, 'connected', { get: () => connected });
    setTimeout(connect, 0);
    return socket;
  };
})();
