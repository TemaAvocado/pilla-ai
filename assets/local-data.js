const pillaStorage = (() => {
  const prefix = 'pilla-ai:';
  const channel = 'pilla-local-storage';
  const values = new Map();
  const pending = new Map();
  let sequence = 0;
  let startup;
  let frame;
  let shared = false;

  function existingData() {
    try {
      return Object.fromEntries(Object.keys(localStorage)
        .filter(key => key.startsWith(prefix) && key !== prefix + 'session')
        .map(key => [key, localStorage.getItem(key)]));
    } catch {
      return {};
    }
  }

  function send(message) {
    frame.contentWindow.postMessage({ channel, ...message }, '*');
  }

  function ready() {
    if (startup) return startup;
    if (location.protocol !== 'file:') return Promise.resolve();
    startup = new Promise(resolve => {
      frame = document.createElement('iframe');
      frame.hidden = true;
      frame.title = 'Хранилище PILLA AI';
      frame.src = 'assets/storage-vault.html';

      function receive(event) {
        const message = event.data;
        if (event.source !== frame.contentWindow || event.origin !== 'null' || message?.channel !== channel) return;
        if (message.type === 'ready') {
          clearTimeout(timeout);
          shared = true;
          for (const [key, value] of Object.entries(message.values)) values.set(key, value);
          resolve();
        } else if (message.type === 'written') {
          const write = pending.get(message.id);
          if (!write) return;
          pending.delete(message.id);
          if (!message.ok && values.get(write.key) === write.value) {
            if (message.value === null) values.delete(write.key);
            else values.set(write.key, message.value);
          }
          write.resolve(message.ok);
        } else if (message.type === 'changed' && shared) {
          if (message.key === null) values.clear();
          else if (message.value === null) values.delete(message.key);
          else values.set(message.key, message.value);
          window.dispatchEvent(new StorageEvent('storage', { key: message.key, newValue: message.value, oldValue: message.oldValue }));
        }
      }

      const timeout = setTimeout(() => {
        window.removeEventListener('message', receive);
        frame.remove();
        resolve();
      }, 1800);
      window.addEventListener('message', receive);
      frame.addEventListener('load', () => send({ type: 'read', legacy: existingData() }), { once: true });
      document.body.append(frame);
    });
    return startup;
  }

  function write(key, value) {
    if (!shared) {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      return;
    }
    const id = ++sequence;
    if (value === null) values.delete(key);
    else values.set(key, value);
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    pending.set(id, { promise, resolve, key, value });
    send({ type: 'write', id, key, value });
  }

  async function flush() {
    const results = await Promise.all([...pending.values()].map(write => write.promise));
    return results.every(Boolean);
  }

  window.addEventListener('storage', event => {
    if (shared && event.isTrusted && (event.key === null || event.key.startsWith(prefix))) {
      event.stopImmediatePropagation();
    }
  }, true);

  document.addEventListener('click', async event => {
    const link = event.target.closest?.('a[href]');
    if (!pending.size || event.defaultPrevented || !link || link.target || link.hasAttribute('download') ||
        event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = new URL(link.href);
    if (target.protocol !== 'file:' || target.pathname === location.pathname) return;
    event.preventDefault();
    await flush();
    location.assign(target.href);
  });

  return {
    ready,
    flush,
    getItem(key) { return shared ? values.get(key) ?? null : localStorage.getItem(key); },
    setItem(key, value) { write(key, String(value)); },
    removeItem(key) { write(key, null); }
  };
})();

