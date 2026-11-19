const privateKeys = new Set(['commerce', 'favorites', 'tickets']);
const protectedPages = new Set(['cart', 'favorites', 'account']);

function readLocal(key, fallback = null) {
  try {
    const raw = pillaStorage.getItem(storeKey + key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function registeredProfiles() {
  const profiles = readLocal('profiles', []);
  return Array.isArray(profiles) ? profiles : [];
}

function currentProfile() {
  const id = readLocal('session');
  if (typeof id !== 'string') return null;
  return registeredProfiles().find(profile => profile?.id === id) ?? null;
}

function keyForProfile(id, key) {
  return 'profile:' + id + ':' + key;
}

function storageKeyFor(key) {
  const profile = privateKeys.has(key) ? currentProfile() : null;
  return storeKey + (profile ? keyForProfile(profile.id, key) : key);
}

function changedStorage(event, key) {
  return event.key === null || event.key === storageKeyFor(key);
}

function validReturn(value) {
  const match = /^(?:index|catalog|product|cart|favorites|account|collections|compare|support|guide|about)\.html(?:[?#][^\r\n\\]*)?$/.test(value ?? '');
  return match ? value : 'account.html';
}

function currentPath() {
  return validReturn(location.pathname.split('/').at(-1) + location.search + location.hash);
}

function authUrl(next = currentPath(), route = 'login') {
  return route + '.html?next=' + encodeURIComponent(validReturn(next));
}

function requireProfile(next = currentPath()) {
  if (currentProfile()) return true;
  location.href = authUrl(next);
  return false;
}

function encodeHex(bytes) {
  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function newLocalId() {
  return crypto.randomUUID?.() ?? encodeHex(crypto.getRandomValues(new Uint8Array(16)));
}

async function withBrowserLock(key, operation) {
  let entered = false;
  try {
    if (navigator.locks) {
      return await navigator.locks.request(key, () => {
        entered = true;
        return operation();
      });
    }
  } catch (error) {
    if (entered || error.name !== 'SecurityError') throw error;
  }
  return operation();
}

async function passwordVerifier(password, salt) {
  const bytes = Uint8Array.from(salt.match(/../g), value => Number.parseInt(value, 16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: bytes, iterations: 210000, hash: 'SHA-256' }, key, 256);
  return encodeHex(new Uint8Array(bits));
}

function inheritLocalData(id) {
  if (registeredProfiles().length !== 1 || readLocal('legacy-owner')) return;
  let copied = true;
  for (const key of privateKeys) {
    const scoped = keyForProfile(id, key);
    const existing = readLocal(scoped);
    const legacy = readLocal(key);
    if (existing === null && legacy !== null && !saveValue(scoped, legacy)) copied = false;
  }
  if (copied) saveValue('legacy-owner', id);
}

function initAuth() {
  const registering = page === 'register';
  const next = validReturn(params.get('next'));
  if (currentProfile()) {
    location.replace(next);
    return;
  }
  const form = $('#auth-form');
  const submit = form.querySelector('button[type="submit"]');
  const status = $('#auth-status');
  $('#auth-alternative').href = authUrl(next, registering ? 'login' : 'register');
  form.addEventListener('invalid', event => {
    const field = event.target;
    if (status.hidden) {
      status.textContent = field.validity.tooShort && field.name === 'password'
        ? 'Введите пароль длиной от восьми символов.'
        : field.validationMessage;
      status.hidden = false;
    }
  }, true);
  form.addEventListener('input', () => { status.hidden = true; });

  async function registerOrFind(data) {
    const email = data.get('email').trim().toLowerCase();
    const password = data.get('password');
    const profiles = registeredProfiles();
    const previous = profiles.find(profile => profile?.email === email);
    if (!registering) {
      if (!previous || await passwordVerifier(password, previous.salt) !== previous.verifier) {
        throw new Error('Проверьте email и пароль. Этот аккаунт должен быть создан в текущем браузере.');
      }
      return previous;
    }
    if (previous) throw new Error('Аккаунт с этим email уже есть. Войдите с вашим паролем.');
    const name = data.get('name').trim();
    if (name.length < 2) throw new Error('Введите имя длиной хотя бы два символа.');
    if (password !== data.get('confirm')) throw new Error('Пароли должны совпадать.');
    const salt = encodeHex(crypto.getRandomValues(new Uint8Array(18)));
    const profile = { id: newLocalId(), name, email, salt, verifier: await passwordVerifier(password, salt) };
    if (!saveValue('profiles', [...profiles, profile]) || !await pillaStorage.flush()) {
      throw new Error('Не удалось создать аккаунт в браузере.');
    }
    return profile;
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const data = new FormData(form);
    submit.disabled = true;
    status.hidden = true;
    try {
      if (!globalThis.crypto?.subtle) throw new Error('Этот браузер не поддерживает локальный вход.');
      const profile = await withBrowserLock(storeKey + 'profiles', () => registerOrFind(data));
      inheritLocalData(profile.id);
      if (!saveValue('session', profile.id) || !await pillaStorage.flush()) {
        throw new Error('Не удалось сохранить вход в браузере.');
      }
      location.replace(next);
    } catch (error) {
      status.textContent = error.message;
      status.hidden = false;
      submit.disabled = false;
    }
  });
  submit.disabled = false;
}

async function endSession() {
  try {
    pillaStorage.removeItem(storeKey + 'session');
    if (!await pillaStorage.flush()) throw new Error();
    location.replace('login.html');
  } catch {
    notify('Не удалось выйти из аккаунта.');
  }
}

function addBillingMonths(timestamp, months, anchorDay) {
  const date = new Date(timestamp);
  const day = anchorDay ?? date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const endOfMonth = new Date(date);
  endOfMonth.setUTCMonth(endOfMonth.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(day, endOfMonth.getUTCDate()));
  return date.getTime();
}

function trackedSubscriptions(state, now = Date.now()) {
  return state.orders.flatMap(order => {
    const start = Date.parse(order?.date);
    if (!Number.isFinite(start) || !Array.isArray(order.items)) return [];
    return order.items.flatMap((item, index) => {
      if (!item || !['month', 'year'].includes(item.term)) return [];
      const key = order.id + ':' + index;
      const settings = state.renewals[key];
      const months = item.term === 'year' ? 12 : 1;
      const initialEnd = addBillingMonths(start, months);
      const savedEnd = Number.isFinite(settings?.end) ? settings.end : initialEnd;
      const automatic = settings?.automatic === true;
      let end = Math.max(initialEnd, savedEnd);
      if (automatic && end <= now) {
        const startMonth = new Date(end);
        const currentMonth = new Date(now);
        const anchorDay = new Date(start).getUTCDate();
        const difference = (currentMonth.getUTCFullYear() - startMonth.getUTCFullYear()) * 12 + currentMonth.getUTCMonth() - startMonth.getUTCMonth();
        const periods = Math.max(1, Math.floor(difference / months));
        const next = addBillingMonths(end, periods * months, anchorDay);
        end = next > now ? next : addBillingMonths(end, (periods + 1) * months, anchorDay);
      }
      return [{ key, item, order, automatic, end, active: end > now, days: Math.max(0, Math.ceil((end - now) / 86400000)) }];
    });
  }).sort((left, right) => Number(right.active) - Number(left.active) || left.end - right.end);
}

function renderAccountMetrics(orders, activeCount) {
  const items = orders.flatMap(order => order.items);
  const unique = new Set(items.map(item => item?.id || item?.name).filter(Boolean));
  const favorites = new Set(loadList('favorites').filter(id => productById.has(id)));
  const metrics = [
    ['Сохранённых покупок', orders.length],
    ['Сумма заказов', rubles(orders.reduce((sum, order) => sum + order.total, 0))],
    ['Позиций в заказах', items.length],
    ['Разных подписок', unique.size],
    ['<a href="favorites.html">В избранном</a>', favorites.size],
    ['Активных подписок', activeCount]
  ];
  $('#account-metrics').innerHTML = metrics.map(([label, value]) =>
    '<div class="account-metric"><dt>' + label + '</dt><dd>' + value + '</dd></div>').join('');
}

function renderAccountTickets() {
  const tickets = loadList('tickets').filter(ticket => ticket && typeof ticket.message === 'string');
  const dateLabel = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' });
  $('#account-ticket-count').textContent = tickets.length;
  $('#account-tickets').innerHTML = tickets.length ? '<div class="ticket-list">' + tickets.map(ticket => {
    const date = new Date(ticket.date);
    const dateMarkup = Number.isFinite(date.getTime())
      ? '<time datetime="' + date.toISOString() + '">' + dateLabel.format(date) + '</time>'
      : '';
    return '<details><summary><span>Обращение ' + escapeHTML(ticket.id) + '</span>' + dateMarkup +
      '</summary><p>' + escapeHTML(ticket.message) + '</p><small>Сохранено в браузере</small></details>';
  }).join('') + '</div>' : '<p>Здесь появятся ваши сохранённые обращения.</p>';
}

function activeSubscriptions(state) {
  return trackedSubscriptions(state).filter(row => row.active);
}

function renderSubscriptions(rows) {
  const target = $('#subscriptions');
  const dates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long' });
  $('#active-count').textContent = rows.length;
  target.innerHTML = rows.length ? '<div class="tracked-list">' + rows.map(({ key, item, order, automatic, end, days }) => {
    const product = productById.get(item.id) ?? products.find(entry => entry.name === item.name);
    const label = escapeHTML(item.name);
    const title = product ? '<a href="' + productUrl(product) + '">' + label + '</a>' : label;
    const art = product ? logoImage(product) : icon('calendar');
    const expiration = '<time datetime="' + new Date(end).toISOString() + '">' + dates.format(end) + '</time>';
    return '<article class="tracked-item"><span class="tracked-logo">' + art + '</span><div><h3>' + title +
      '</h3><p>' + (item.term === 'year' ? '1 год' : '1 месяц') + ' · заказ ' + escapeHTML(order.id) + '</p></div>' +
      '<div class="tracked-expiry">' + expiration + '<small>Осталось ' + days + ' дн.</small></div>' +
      '<div class="tracked-renewal"><small>Автопродление</small><button type="button" class="renew-switch" data-renew="' + escapeHTML(key) + '" aria-pressed="' + automatic + '"' +
      ' aria-label="Автопродление ' + label + '"><span></span>' + (automatic ? 'Включено' : 'Выключено') + '</button></div></article>';
  }).join('') + '</div>' : emptyState('Активных подписок пока нет', 'Сохраните заказ, чтобы увидеть сроки в профиле.');
}

function mountProfileControls() {
  const profile = currentProfile();
  $('#profile-name').textContent = profile.name.split(/\s+/)[0];
  $('#profile-email').textContent = profile.email;
  renderAccountTickets();
  $('#sign-out').addEventListener('click', endSession);
  $('#subscriptions').addEventListener('click', async event => {
    const button = event.target.closest('[data-renew]');
    if (!button) return;
    const key = button.dataset.renew;
    const state = await changeCommerce(current => {
      const row = trackedSubscriptions(current).find(entry => entry.key === key);
      if (!row?.active) return null;
      return { ...current, renewals: { ...current.renewals, [key]: { automatic: !row.automatic, end: row.end } } };
    });
    if (state) {
      renderSubscriptions(activeSubscriptions(state));
      [...$('#subscriptions').querySelectorAll('[data-renew]')].find(item => item.dataset.renew === key)?.focus();
    }
  });
}

window.addEventListener('storage', event => {
  if (event.key === storeKey + 'session') location.reload();
  if (page === 'account' && currentProfile() && changedStorage(event, 'tickets')) renderAccountTickets();
});

