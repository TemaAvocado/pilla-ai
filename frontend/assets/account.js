const protectedPages = new Set(['cart', 'favorites', 'account']);
const accountChannel = /^https?:$/.test(location.protocol) && 'BroadcastChannel' in window
  ? new BroadcastChannel('pilla-account') : null;
let accountData;
let accountRequests = Promise.resolve();
let renewalMonthOffset = 0;

function currentProfile() {
  return accountData?.profile ?? null;
}

function validReturn(value) {
  const match = /^(?:index|catalog|product|cart|favorites|account|collections|compare|support|guide|about)\.html(?:[?#][^\r\n\\]*)?$/.test(value ?? '');
  return match ? value : 'account.html';
}

function currentPath() {
  const file = location.pathname.split('/').at(-1) || 'index.html';
  return validReturn(file + location.search + location.hash);
}

function authUrl(next = currentPath(), route = 'login') {
  return route + '.html?next=' + encodeURIComponent(validReturn(next));
}

function requireProfile(next = currentPath()) {
  if (currentProfile()) return true;
  if (!accountData) {
    notify('Сервер недоступен. Обновите страницу и попробуйте ещё раз.');
    return false;
  }
  location.href = authUrl(next);
  return false;
}

async function apiRequest(path, method = 'GET', data, profileId) {
  if (location.protocol === 'file:') throw new Error('Откройте сайт через Go-сервер.');
  const headers = new Headers();
  if (data !== undefined) headers.set('Content-Type', 'application/json');
  if (profileId !== undefined) headers.set('X-Pilla-Profile', String(profileId));
  let response;
  try {
    response = await fetch('/api/' + path, {
      method,
      headers,
      body: data === undefined ? undefined : JSON.stringify(data)
    });
  } catch {
    throw new Error('Не удалось подключиться к серверу.');
  }
  if (response.status === 204) return null;
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const error = new Error(result?.error ?? 'Сервер недоступен. Попробуйте ещё раз.');
    error.status = response.status;
    throw error;
  }
  return result;
}

function queueAccountRequest(operation) {
  const request = accountRequests.then(operation);
  accountRequests = request.catch(() => {});
  return request;
}

function refreshAccount(onRefresh) {
  return queueAccountRequest(async () => {
    const previous = accountData;
    try {
      accountData = await apiRequest(page === 'account' ? 'profile' : 'session');
    } catch (error) {
      if (error.status !== 401) throw error;
      accountData = { profile: null, cart: [], favorites: [] };
    }
    onRefresh?.(previous);
  });
}

function changeAccount(path, method, data) {
  const profileId = currentProfile()?.id;
  return queueAccountRequest(async () => {
    try {
      const result = await apiRequest(path, method, data, profileId);
      accountData = { ...accountData, ...result };
      accountChannel?.postMessage('changed');
      updateCartCount();
      return result;
    } catch (error) {
      if (error.status === 401) location.replace(authUrl());
      else if (error.status === 412) location.reload();
      else notify(error.message);
      return null;
    }
  });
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
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const data = Object.fromEntries(new FormData(form));
    submit.disabled = true;
    status.hidden = true;
    try {
      await apiRequest(registering ? 'register' : 'login', 'POST', data);
      accountChannel?.postMessage('changed');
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
  const button = $('#sign-out');
  button.disabled = true;
  try {
    await queueAccountRequest(() => apiRequest('logout', 'POST'));
    accountChannel?.postMessage('changed');
    location.replace('login.html');
  } catch (error) {
    notify(error.message);
    button.disabled = false;
  }
}

function renderAccountMetrics(orders, activeCount) {
  const items = orders.flatMap(order => order.items);
  const unique = new Set(items.map(item => item?.id || item?.name).filter(Boolean));
  const favorites = new Set(accountData.favorites.filter(id => productById.has(id)));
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
  const tickets = accountData.tickets;
  const dateLabel = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' });
  $('#account-ticket-count').textContent = tickets.length;
  $('#account-tickets').innerHTML = tickets.length ? '<div class="ticket-list">' + tickets.map(ticket => {
    const date = new Date(ticket.date);
    const dateMarkup = Number.isFinite(date.getTime())
      ? '<time datetime="' + date.toISOString() + '">' + dateLabel.format(date) + '</time>'
      : '';
    return '<details><summary><span>Обращение ' + escapeHTML(ticket.id) + '</span>' + dateMarkup +
      '</summary><p>' + escapeHTML(ticket.message) + '</p></details>';
  }).join('') + '</div>' : '<p>Здесь появятся ваши сохранённые обращения.</p>';
}

function subscriptionPeriodLabel(term) {
  return term === 'year' ? '1 год' : '1 месяц';
}

function renderRenewalEvents(events, showPrice) {
  const formatDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
  return '<ul class="renewal-events">' + events.map(event => {
    const date = new Date(event.date);
    const period = subscriptionPeriodLabel(event.term);
    const detail = showPrice ? period : (event.automatic ? 'Автопродление' : 'Окончание') + ' · ' + period;
    return '<li><time datetime="' + date.toISOString() + '">' + formatDate.format(date) + '</time>' +
      '<div><strong>' + escapeHTML(event.name) + '</strong><small>' + detail + '</small></div>' +
      (showPrice ? '<b>' + rubles(event.price) + '</b>' : '') + '</li>';
  }).join('') + '</ul>';
}

function renderRenewalCalendar() {
  const today = new Date();
  const month = new Date(today.getFullYear(), today.getMonth() + renewalMonthOffset, 1);
  const nextMonth = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const daysInMonth = new Date(nextMonth.getFullYear(), nextMonth.getMonth(), 0).getDate();
  const events = accountData.calendar.filter(event => {
    const date = new Date(event.date);
    return date >= month && date < nextMonth;
  });
  const markedDays = new Set(events.map(event => new Date(event.date).getDate()));
  const monthLabel = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' });
  $('#calendar-month').textContent = monthLabel.format(month);
  $('#calendar-prev').disabled = renewalMonthOffset === 0;
  $('#calendar-next').disabled = renewalMonthOffset === 12;
  const grid = $('#calendar-days');
  grid.style.setProperty('--first-day', (month.getDay() + 6) % 7 + 1);
  grid.innerHTML = Array.from({ length: daysInMonth }, (_, index) => {
    const day = index + 1;
    const current = renewalMonthOffset === 0 && day === today.getDate();
    return '<li class="calendar-day' + (markedDays.has(day) ? ' has-events' : '') + '"' + (current ? ' aria-current="date"' : '') + '>' +
      day + (markedDays.has(day) ? '<span class="sr-only">, есть события</span>' : '') + '</li>';
  }).join('');
  $('#calendar-agenda').innerHTML = events.length ? renderRenewalEvents(events, false)
    : '<p class="planner-note">В этом месяце продлений и окончаний нет.</p>';
}

function renderSubscriptionOverview() {
  const { forecast, subscriptions } = accountData;
  renderRenewalCalendar();
  $('#forecast-total').textContent = rubles(forecast.total);
  $('#forecast-events').innerHTML = forecast.events.length ? renderRenewalEvents(forecast.events, true)
    : '<p class="planner-note">На ближайшие 30 дней автопродлений нет.</p>';
  const reminders = subscriptions.filter(row => row.days <= 7);
  const target = $('#renewal-reminders');
  target.hidden = reminders.length === 0;
  target.innerHTML = reminders.length ? '<h3>Ближайшие сроки</h3><ul>' + reminders.map(row =>
    '<li' + (row.days <= 3 ? ' class="renewal-reminder-soon"' : '') + '><strong>' + escapeHTML(row.item.name) + '</strong><span>' +
    (row.automatic ? 'Продление' : 'Окончание') + (row.days === 1 ? ' в течение суток' : ' через ' + row.days + ' дн.') + '</span></li>'
  ).join('') + '</ul>' : '';
  renderSubscriptions(subscriptions);
}

function renderSubscriptions(rows) {
  const target = $('#subscriptions');
  const dates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long' });
  $('#active-count').textContent = rows.length;
  target.innerHTML = rows.length ? '<div class="tracked-list">' + rows.map(({ key, item, orderId, automatic, end, days }) => {
    const product = productById.get(item.id) ?? products.find(entry => entry.name === item.name);
    const label = escapeHTML(item.name);
    const title = product ? '<a href="' + productUrl(product) + '">' + label + '</a>' : label;
    const art = product ? logoImage(product) : icon('calendar');
    const expiryDate = new Date(end);
    const expiration = '<time datetime="' + expiryDate.toISOString() + '">' + dates.format(expiryDate) + '</time>';
    return '<article class="tracked-item"><span class="tracked-logo">' + art + '</span><div><h3>' + title +
      '</h3><p>' + subscriptionPeriodLabel(item.term) + ' · заказ ' + escapeHTML(orderId) + '</p></div>' +
      '<div class="tracked-expiry">' + expiration + '<small>Осталось ' + days + ' дн.</small></div>' +
      '<div class="tracked-renewal"><small>Автопродление</small><button type="button" class="renew-switch" data-renew="' + escapeHTML(key) + '" aria-pressed="' + automatic + '"' +
      ' aria-label="Автопродление ' + label + '"><span></span>' + (automatic ? 'Включено' : 'Выключено') + '</button></div></article>';
  }).join('') + '</div>' : emptyState('Активных подписок пока нет', 'Сохраните заказ, чтобы увидеть сроки в профиле.');
}

function renderProfileIdentity() {
  const profile = currentProfile();
  $('#profile-name').textContent = profile.name.split(/\s+/)[0];
  $('#profile-email').textContent = profile.email;
}

function mountProfileControls() {
  renderProfileIdentity();
  $('#sign-out').addEventListener('click', endSession);
  $('#calendar-prev').addEventListener('click', () => {
    renewalMonthOffset--;
    renderRenewalCalendar();
  });
  $('#calendar-next').addEventListener('click', () => {
    renewalMonthOffset++;
    renderRenewalCalendar();
  });
  let repeating = false;
  $('#orders').addEventListener('click', async event => {
    const button = event.target.closest('[data-repeat-order]');
    if (!button || repeating) return;
    repeating = true;
    button.disabled = true;
    const updated = await changeAccount('orders/' + encodeURIComponent(button.dataset.repeatOrder) + '/repeat', 'POST');
    repeating = false;
    button.disabled = false;
    if (updated) location.href = updated.skipped ? 'cart.html?repeat=partial' : 'cart.html?repeat=done';
  });
  $('#subscriptions').addEventListener('click', async event => {
    const button = event.target.closest('[data-renew]');
    if (!button || button.disabled) return;
    button.disabled = true;
    const key = button.dataset.renew;
    const automatic = button.getAttribute('aria-pressed') !== 'true';
    const updated = await changeAccount('renewals', 'PUT', { key, automatic });
    if (updated) {
      renderSubscriptionOverview();
      [...$('#subscriptions').querySelectorAll('[data-renew]')].find(item => item.dataset.renew === key)?.focus();
    } else {
      button.disabled = false;
    }
  });
}

