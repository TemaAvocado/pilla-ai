const paths = {
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  heart: '<path d="M20.8 8.8c0 4.3-8.8 9.7-8.8 9.7s-8.8-5.4-8.8-9.7a4.6 4.6 0 0 1 8.8-2 4.6 4.6 0 0 1 8.8 2Z"/>',
  bag: '<path d="M4 8h16l1 12H3L4 8Z"/><path d="M8.5 10V6a3.5 3.5 0 0 1 7 0v4"/>',
  user: '<circle cx="12" cy="7.5" r="3.5"/><path d="M4.5 21v-2a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5v2"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>',
  calendar: '<rect x="4" y="6" width="16" height="15" rx="2"/><path d="M8 3v6m8-6v6M4 11h16"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19"/>',
  moon: '<path d="M20.8 15.5A9 9 0 0 1 8.5 3.2 9.2 9.2 0 1 0 20.8 15.5Z"/>',
  chat: '<path d="M20 11.5c0 4.2-3.6 7.5-8 7.5a9 9 0 0 1-3.4-.7L4 20l1.4-4.5A7.2 7.2 0 0 1 4 11.5C4 7.4 7.6 4 12 4s8 3.4 8 7.5Z"/><path d="M8 11h8m-8 3h5"/>',
  spark: '<path d="M12 2c.7 6.2 3.8 9.3 10 10-6.2.7-9.3 3.8-10 10-.7-6.2-3.8-9.3-10-10 6.2-.7 9.3-3.8 10-10Z"/>',
  code: '<path d="m8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  sliders: '<path d="M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4v4m6 2v4m-6 2v4"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="m5 18 5-5 3 3 4-5 4 4"/>',
  video: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3V9Z"/>',
  audio: '<path d="M3 11v2m4-5v8m5-12v16m5-14v12m4-9v6"/>',
  file: '<path d="M6 3h8l4 4v14H6V3Zm8 0v5h4M9 12h6m-6 4h6"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 4 9 5 9-5"/>'
};

const $ = selector => document.querySelector(selector);
const page = document.body.dataset.page;
const productById = new Map(products.map(product => [product.id, product]));
const params = new URLSearchParams(location.search);
const headerLinks = [
  ['index.html', 'Главная', 'home'],
  ['catalog.html', 'Каталог', 'catalog'],
  ['collections.html', 'Наборы', 'collections'],
  ['compare.html', 'Сравнение', 'compare'],
  ['about.html', 'О нас', 'about'],
  ['support.html', 'Поддержка', 'support']
];
const storeKey = 'pilla-ai:';
let toastTimeout;

function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

function loadValue(key, fallback) {
  if ((key === 'commerce' || key === 'favorites') && !currentProfile()) return fallback;
  try {
    const raw = pillaStorage.getItem(storageKeyFor(key));
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function loadList(key) {
  const value = loadValue(key, []);
  return Array.isArray(value) ? value : [];
}

function saveValue(key, value) {
  try {
    pillaStorage.setItem(storageKeyFor(key), JSON.stringify(value));
    return true;
  } catch {
    notify('Браузер не разрешил сохранить данные.');
    return false;
  }
}

function getCommerce() {
  const state = loadValue('commerce', null);
  return {
    cart: Array.isArray(state?.cart)
      ? state.cart.filter(line => productById.has(line?.id) && ['month', 'year'].includes(line.term))
      : [],
    orders: Array.isArray(state?.orders) ? state.orders : [],
    renewals: state?.renewals && typeof state.renewals === 'object' && !Array.isArray(state.renewals) ? state.renewals : {}
  };
}

function getCart() {
  return getCommerce().cart;
}

function changeCommerce(update) {
  const profile = currentProfile();
  if (!profile) return Promise.resolve(null);
  const apply = async () => {
    if (currentProfile()?.id !== profile.id) return null;
    const state = update(getCommerce());
    if (!state || !saveValue('commerce', state)) return null;
    if (await pillaStorage.flush()) return state;
    notify('Браузер не разрешил сохранить данные.');
    return null;
  };
  return withBrowserLock(storeKey + keyForProfile(profile.id, 'commerce'), apply);
}

function notify(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('is-visible');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.remove('is-visible'), 3400);
}

function logo() {
  return '<a class="logo" href="index.html" aria-label="PILLA AI — главная"><img src="assets/mark.png" alt=""><span>PILLA <b>AI</b></span></a>';
}

function actionLink(url, label, image, content = '', current = false) {
  return '<a class="icon-button" href="' + url + '" aria-label="' + label + '" title="' + label + '"' + (current ? ' aria-current="page"' : '') + '>' + icon(image) + content + '</a>';
}

function mountShell() {
  const navPages = page === 'product' ? 'catalog' : page;
  const header = $('#site-header');
  const footer = $('#site-footer');
  const profile = currentProfile();
  const accountHref = profile ? 'account.html' : 'login.html';
  const accountLabel = profile ? 'Личный кабинет' : 'Войти';
  const accountCurrent = ['account', 'login', 'register'].includes(page);
  header.classList.add('site-header');
  footer.classList.add('site-footer');
  const nav = headerLinks.map(([url, label, name]) => '<a href="' + url + '"' + (name === navPages ? ' aria-current="page"' : '') + '>' + label + '</a>').join('');
  header.innerHTML = '<div class="wrap header-inner">' + logo() +
    '<nav id="main-nav" class="header-nav" aria-label="Основное меню">' + nav + '<div class="mobile-nav-actions">' +
    '<a href="catalog.html#catalog-search">' + icon('search') + 'Поиск</a>' +
    '<a href="favorites.html"' + (page === 'favorites' ? ' aria-current="page"' : '') + '>' + icon('heart') + 'Избранное</a>' +
    '<a href="' + accountHref + '"' + (accountCurrent ? ' aria-current="page"' : '') + '>' + icon('user') + accountLabel + '</a>' +
    '</div></nav>' +
    '<div class="header-actions">' +
    actionLink('catalog.html#catalog-search', 'Поиск', 'search') +
    actionLink('favorites.html', 'Избранное', 'heart', '', page === 'favorites') +
    actionLink('cart.html', 'Корзина', 'bag', '<span class="cart-count" id="cart-count" hidden></span>', page === 'cart') +
    actionLink(accountHref, accountLabel, 'user', '', accountCurrent) +
    '<button class="theme-toggle" type="button" aria-label="Переключить тему"><span>' + icon('sun') + '</span><span>' + icon('moon') + '</span></button>' +
    '<button class="icon-button menu-toggle" type="button" aria-label="Меню" aria-expanded="false" aria-controls="main-nav">' + icon('menu') + '</button></div></div>';
  footer.innerHTML = `<div class="wrap"><div class="footer-main footer-columns"><div>${logo()}<p>Подписки на ИИ для работы и творчества.</p></div>
    <nav aria-label="Витрина"><strong>Витрина</strong><a href="catalog.html">Каталог</a><a href="collections.html">Наборы</a><a href="compare.html">Сравнение</a></nav>
    <nav aria-label="Информация"><strong>Информация</strong><a href="about.html">О нас</a><a href="about.html#contacts">Контакты</a><a href="guide.html">Руководство</a><a href="support.html">Поддержка</a></nav>
    <nav aria-label="Мои подписки"><strong>Мои подписки</strong><a href="favorites.html">Избранное</a><a href="cart.html">Корзина</a><a href="account.html">История заказов</a></nav></div>
    <p class="footer-copy">© ${new Date().getFullYear()} PILLA AI. Все права защищены.</p></div>`;

  const menu = $('.menu-toggle');
  const navigation = $('#main-nav');
  function setMenu(open) {
    menu.setAttribute('aria-expanded', String(open));
    navigation.classList.toggle('is-open', open);
  }
  menu.addEventListener('click', event => {
    const opening = menu.getAttribute('aria-expanded') === 'false';
    setMenu(opening);
    if (opening && event.detail === 0) navigation.querySelector('a').focus();
  });
  document.addEventListener('click', event => {
    if (menu.getAttribute('aria-expanded') !== 'true') return;
    if (!header.contains(event.target) || (navigation.contains(event.target) && event.target.closest('a'))) setMenu(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
      setMenu(false);
      menu.focus();
    }
  });
  document.querySelectorAll('[data-icon]').forEach(element => {
    element.innerHTML = icon(element.dataset.icon);
  });
  mountUtilities();
  updateCartCount();
}

function updateCartCount() {
  const count = getCart().length;
  const badge = $('#cart-count');
  if (!badge) return;
  badge.hidden = count === 0;
  badge.textContent = count ? String(count) : '';
  badge.parentElement.setAttribute('aria-label', count ? 'Корзина, позиций: ' + count : 'Корзина');
}

function productUrl(product) {
  return 'product.html?id=' + product.id;
}

function logoImage(product) {
  const monoLogos = ['openai', 'cursor', 'elevenlabs', 'githubcopilot', 'grok', 'ideogram', 'krea', 'midjourney', 'notion', 'pika', 'recraft', 'runway', 'suno', 'windsurf'];
  const style = monoLogos.includes(product.logo) ? ' class="provider-symbol-mono"' : '';
  return '<img' + style + ' src="assets/logos/' + product.logo + '.svg" width="24" height="24" alt="">';
}

function capsuleArt(product) {
  return '<img class="card-capsule" src="' + capsuleUrl(product.id) + '" width="580" height="320" alt="" loading="lazy">';
}

function favoriteButton(product) {
  return '<button class="icon-button favorite" type="button" data-favorite="' + product.id + '" aria-pressed="' +
    loadList('favorites').includes(product.id) + '" title="Избранное" aria-label="Избранное: ' + product.name + '">' + icon('heart') + '</button>';
}

function productCard(product, category = product.category, showAnnual = false) {
  return `<article class="product-card ${product.tone}">
    <a class="card-visual" aria-label="${product.name}" href="${productUrl(product)}">${capsuleArt(product)}</a>
    <div class="product-card-copy"><p class="card-category">${icon(categoryInfo[category].icon)} ${category}</p>
    <h3><a href="${productUrl(product)}">${product.name}</a></h3><p>${product.description}</p></div>
    <div class="card-buy"><span class="card-price">${rubles(product.price)} <small>/ мес.</small>
    ${showAnnual ? '<small class="card-annual">' + rubles(annual(product)) + ' / год</small>' : ''}</span><div class="card-tools">${compareButton(product)}${favoriteButton(product)}</div></div>
    <a class="button button-primary card-choose" href="${productUrl(product)}" aria-label="Выбрать ${product.name}">Выбрать подписку</a></article>`;
}

function emptyState(title, message, url = 'catalog.html', label = 'Перейти в каталог') {
  return '<div class="empty"><h3>' + title + '</h3><p>' + message + '</p><a class="button button-light" href="' + url + '">' + label + '</a></div>';
}

function initHome() {
  renderFrontPage();
}

function initCatalog() {
  const search = $('#catalog-search');
  const sort = $('#catalog-sort');
  const buttons = $('#category-filters');
  const grid = $('#catalog-products');
  const favoritesOnly = page === 'favorites';
  const filters = categories;
  let category = filters.find(name => categoryInfo[name]?.slug === params.get('category')) ?? filters[0];
  search.value = params.get('q') ?? '';
  const stats = $('#catalog-stats');
  if (stats) stats.innerHTML = `<span><strong>${products.length}</strong> подписки</span><span><strong>${categories.length - 1}</strong> категорий</span>`;

  function render(withMotion = false) {
    const query = search.value.toLocaleLowerCase('ru').trim().split(/\s+/);
    const favorites = loadList('favorites');
    const available = products.filter(product => !favoritesOnly || favorites.includes(product.id));
    for (const button of buttons.querySelectorAll('button')) {
      const name = button.dataset.category;
      button.querySelector('small').textContent = name === filters[0] ? available.length : available.filter(product => matchesCategory(product, name)).length;
    }
    const results = available.filter(product => {
      const text = [product.name, product.brand, product.category, product.description, ...product.features].join(' ').toLocaleLowerCase('ru');
      return (category === filters[0] || matchesCategory(product, category)) && query.every(word => text.includes(word));
    });
    if (sort.value === 'price-up') results.sort((a, b) => a.price - b.price);
    if (sort.value === 'price-down') results.sort((a, b) => b.price - a.price);
    if (sort.value === 'name') results.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    if (sort.value === 'popular' && categoryInfo[category]) {
      results.sort((a, b) => Number(b.category === category) - Number(a.category === category));
    }
    $('#result-count').textContent = (category === filters[0] ? 'Все категории' : category) + ' · Найдено: ' + results.length;
    grid.classList.toggle('motion-results', withMotion);
    grid.innerHTML = results.length ? results.map(product => productCard(product, categoryInfo[category] ? category : product.category)).join('') : favoritesOnly
      ? emptyState('Нет подходящих подписок', 'Сохраняйте подписки сердечком на карточке.')
      : '<div class="empty"><h3>Подписки не найдены</h3><p>Измените запрос или выберите другую категорию.</p><button type="button" class="button button-light" id="reset-filters">Сбросить фильтры</button></div>';
  }

  buttons.innerHTML = filters.map(name => `<button class="filter" type="button" data-category="${name}" aria-pressed="${name === category}">${icon(categoryInfo[name]?.icon ?? 'grid')}<span>${name}</span><small></small></button>`).join('');

  function selectCategory(name) {
    category = name;
    buttons.querySelectorAll('button').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.category === name)));
    render(true);
  }

  buttons.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button) selectCategory(button.dataset.category);
  });
  grid.addEventListener('click', event => {
    if (event.target.closest('#reset-filters')) {
      search.value = '';
      sort.value = 'popular';
      selectCategory(filters[0]);
      search.focus();
    }
  });
  search.addEventListener('input', () => render());
  sort.addEventListener('change', () => render(true));
  if (favoritesOnly) document.addEventListener('pilla:favorites', () => {
    const previous = document.activeElement?.dataset.favorite;
    render();
    if (previous) (grid.querySelector('[data-favorite]') ?? search).focus();
  });
  render();
  const categoryButton = buttons.querySelector('[aria-pressed=true]');
  const filtersBounds = buttons.getBoundingClientRect();
  const activeBounds = categoryButton.getBoundingClientRect();
  if (activeBounds.right > filtersBounds.right) buttons.scrollLeft = activeBounds.left - filtersBounds.left;
  if (location.hash === '#catalog-search') search.focus();
}

function initProduct() {
  const container = $('#product-detail');
  const id = params.get('id') ?? 'chatgpt';
  const product = productById.get(id);
  if (!product) {
    container.innerHTML = emptyState('Подписка не найдена', 'Выберите доступный сервис в каталоге.');
    return;
  }
  document.title = product.name + ' — PILLA AI';
  const info = categoryInfo[product.category];
  const [scenarioTitle, prompt, practice] = productScenarios[id];
  const sameCategory = products.filter(item => item.id !== id && item.category === product.category);
  const related = (sameCategory.length > 1 ? sameCategory : products.filter(item => item.id !== id)).slice(0, 4);
  container.innerHTML = `
    <nav class="breadcrumbs" aria-label="Путь"><a href="index.html">Главная</a><span> / </span><a href="catalog.html">Каталог</a><span> / </span><a href="${categoryUrl(info)}">${product.category}</a><span> / </span><span>${product.name}</span></nav>
    <div class="product-layout product-workbench">
      <div class="detail-visual ${product.tone}" aria-hidden="true">${capsuleArt(product)}</div>
      <div class="product-main panel"><div class="detail-provider"><span class="provider-logo">${logoImage(product)}</span><div><a href="${categoryUrl(info)}">${product.category}</a><small>${product.brand}</small></div>${compareButton(product)}</div>
        <h1>${product.name}</h1><p class="intro-text">${product.description}</p>
        <ul class="features">${product.features.map(feature => '<li>' + icon('check') + feature + '</li>').join('')}</ul>
        <fieldset class="terms"><legend>Срок подписки</legend><div class="term-options">
          <label class="term"><input class="sr-only" type="radio" name="term" value="month" ${params.get('term') === 'year' ? '' : 'checked'}>1 месяц<small>${rubles(product.price)} за период</small></label>
          <label class="term"><input class="sr-only" type="radio" name="term" value="year" ${params.get('term') === 'year' ? 'checked' : ''}>1 год<small>${rubles(annual(product))} за период</small><span class="term-discount">−17%</span></label>
        </div></fieldset>
        <div class="product-purchase"><div><small>За выбранный срок</small><strong id="product-price" role="status">${rubles(product.price)}</strong></div>
        <button type="button" class="button button-primary" id="add-cart">${icon('bag')}<span>В корзину</span></button>${favoriteButton(product)}</div>
      </div>
    </div>
    <div class="product-context">
      <article class="panel"><span class="tile-icon">${icon(info.icon)}</span><h2>Что подготовить</h2><dl><dt>Исходные материалы</dt><dd>${info.input}</dd><dt>Что можно получить</dt><dd>${info.output}</dd></dl></article>
      <article class="panel prompt-panel"><span class="tile-icon">${icon('spark')}</span><h2>Пример задачи</h2><h3>${scenarioTitle}</h3><blockquote>${prompt}</blockquote><p>${practice}</p><a href="guide.html#formats">Выбрать подходящий формат</a></article>
      <article class="panel"><span class="tile-icon">${icon('calendar')}</span><h2>Условия заказа</h2><p>Срок задаётся для каждой подписки. Его можно изменить в корзине перед сохранением заказа.</p><p>Годовой вариант стоит как десять месяцев по месячной цене.</p><a href="support.html">Вопросы об оформлении</a></article>
    </div>
    <section class="detail-related" aria-labelledby="related-title"><div class="section-header"><div><h2 id="related-title">Другие подписки</h2><p>Откройте карточку или добавьте позицию в сравнение.</p></div><a class="button button-light" href="${categoryUrl(info)}">В категорию</a></div><div class="product-grid">${related.map(item => productCard(item)).join('')}</div></section>`;
  const button = $('#add-cart');
  function chosenTerm() { return $('input[name="term"]:checked').value; }
  function updateChoice() {
    const term = chosenTerm();
    const line = getCart().find(item => item.id === id);
    $('#product-price').textContent = rubles(priceOf(product, term));
    button.querySelector('span').textContent = line?.term === term ? 'Перейти в корзину' : 'В корзину';
  }
  $('.terms').addEventListener('change', updateChoice);
  button.addEventListener('click', async () => {
    const term = chosenTerm();
    if (!requireProfile(productUrl(product) + '&term=' + term)) return;
    let existing;
    const state = await changeCommerce(current => {
      existing = current.cart.find(line => line.id === id);
      if (existing?.term === term) return null;
      const cart = [...current.cart.filter(line => line.id !== id), { id, term }];
      return { ...current, cart };
    });
    if (existing?.term === term) {
      location.href = 'cart.html';
      return;
    }
    if (state) {
      updateCartCount();
      updateChoice();
      notify(existing ? 'Срок подписки в корзине обновлён.' : product.name + ' в корзине.');
    }
  });
  updateChoice();
  window.addEventListener('storage', event => {
    if (changedStorage(event, 'commerce')) updateChoice();
  });
}

function cartLine(line) {
  const product = productById.get(line.id);
  const terms = [['month', '1 месяц'], ['year', '1 год']];
  return '<article class="cart-line"><a tabindex="-1" aria-hidden="true" href="' + productUrl(product) + '" class="cart-art ' + product.tone + '">' + capsuleArt(product) + '</a>' +
    '<div><p class="cart-category">' + product.category + '</p><h3><a href="' + productUrl(product) + '">' + product.name + '</a></h3>' +
    '<select data-term="' + product.id + '" aria-label="Срок: ' + product.name + '">' +
    terms.map(([value, label]) => '<option value="' + value + '"' + (value === line.term ? ' selected' : '') + '>' + label + '</option>').join('') +
    '</select></div><strong data-line-price="' + product.id + '">' + rubles(priceOf(product, line.term)) + '</strong>' +
    '<button type="button" class="icon-button" data-remove="' + product.id + '" aria-label="Убрать ' + product.name + '">' + icon('trash') + '</button></article>';
}

function getTotal(cart) {
  return cart.reduce((sum, line) => sum + priceOf(productById.get(line.id), line.term), 0);
}

function annualSavings(cart) {
  return cart.reduce((sum, line) => sum + (line.term === 'year' ? productById.get(line.id).price * 2 : 0), 0);
}

function initCart() {
  const container = $('#cart-content');
  function render() {
    const email = container.querySelector('input[name="email"]')?.value ?? currentProfile()?.email ?? '';
    const cart = getCart();
    if (!cart.length) {
      container.innerHTML = emptyState('Корзина пуста', 'Добавьте подписку из каталога.');
      return;
    }
    container.innerHTML = `<div class="cart-items"><div class="cart-list-header"><h2>Выбранные подписки</h2><span>${cart.length}</span></div>
      <div class="cart-lines">${cart.map(cartLine).join('')}</div><p class="cart-footer"><a href="catalog.html">Продолжить выбор</a><a href="support.html">Помощь с корзиной</a></p></div>
      <section class="panel checkout-panel"><h2>Ваш заказ</h2><div class="summary-meta"><span>Подписок в заказе</span><strong>${cart.length}</strong></div>
      <div class="summary-meta savings-row" ${annualSavings(cart) ? '' : 'hidden'}><span>Экономия за год</span><strong id="cart-savings">${rubles(annualSavings(cart))}</strong></div>
      <div class="summary-row"><span>Итого</span><strong id="cart-total" role="status">${rubles(getTotal(cart))}</strong></div>
      <form id="checkout"><label>Электронная почта<input name="email" type="email" placeholder="name@example.com" autocomplete="email" required maxlength="120"></label>
      <button type="submit" class="button button-primary">${icon('bag')} Сохранить заказ</button><p class="form-note">Заказ сохранится в этом браузере. Списания не будет.</p></form></section>`;
    container.querySelector('input[name="email"]').value = email;
  }

  container.addEventListener('change', async event => {
    const id = event.target.dataset.term;
    if (!id) return;
    const term = event.target.value;
    const state = await changeCommerce(current => current.cart.some(line => line.id === id)
      ? { ...current, cart: current.cart.map(line => line.id === id ? { ...line, term } : line) }
      : null);
    if (!state) {
      render();
      return;
    }
    const price = container.querySelector('[data-line-price="' + id + '"]');
    if (price) price.textContent = rubles(priceOf(productById.get(id), term));
    if ($('#cart-total')) {
      $('#cart-total').textContent = rubles(getTotal(state.cart));
      const savings = annualSavings(state.cart);
      $('.savings-row').hidden = !savings;
      $('#cart-savings').textContent = rubles(savings);
    }
  });

  container.addEventListener('click', async event => {
    const button = event.target.closest('[data-remove]');
    if (!button) return;
    const id = button.dataset.remove;
    if (await changeCommerce(current => ({ ...current, cart: current.cart.filter(line => line.id !== id) }))) {
      updateCartCount();
      render();
      container.querySelector('[data-remove], .empty a')?.focus();
      notify('Подписка убрана из корзины.');
    }
  });

  container.addEventListener('submit', async event => {
    event.preventDefault();
    const form = new FormData(event.target);
    const id = newLocalId().slice(0, 8).toUpperCase();
    const submitted = await changeCommerce(state => {
      const { cart, orders } = state;
      if (!cart.length) return null;
      const order = {
        id,
        email: form.get('email').trim(),
        date: new Date().toISOString(),
        total: getTotal(cart),
        items: cart.map(line => {
          const product = productById.get(line.id);
          return { id: product.id, name: product.name, term: line.term, price: priceOf(product, line.term) };
        })
      };
      return { ...state, cart: [], orders: [order, ...orders] };
    });
    if (submitted) {
      location.href = 'account.html?order=' + id;
    } else {
      render();
    }
  });

  window.addEventListener('storage', event => {
    if (changedStorage(event, 'commerce')) render();
  });
  render();
}

function initAccount() {
  const state = getCommerce();
  const orders = state.orders.filter(order => order && Array.isArray(order.items) && Number.isFinite(order.total) && !Number.isNaN(Date.parse(order.date)));
  const current = params.get('order');
  const dateLabel = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
  $('#orders').innerHTML = orders.length ? '<div class="order-list">' + orders.map(order =>
    '<details class="order"' + (order.id === current ? ' open' : '') + '><summary><div><strong>Заказ ' + escapeHTML(order.id) +
    '</strong><time datetime="' + escapeHTML(order.date) + '">' + dateLabel.format(new Date(order.date)) +
    '</time></div><strong>' + rubles(order.total) + '</strong></summary><p class="order-data">' + escapeHTML(order.email) +
    '</p><ul>' + order.items.map(item => '<li>' + escapeHTML(item.name) + ' · ' +
      (item.term === 'year' ? '1 год' : '1 месяц') + ' · ' + escapeHTML(rubles(item.price)) + '</li>').join('') +
    '</ul></details>').join('') + '</div>' : emptyState('Заказов пока нет', 'Сохранённые заказы появятся здесь.');
  const subscriptions = activeSubscriptions(state);
  renderAccountMetrics(orders, subscriptions.length);
  renderSubscriptions(subscriptions);
  if (current && orders.some(order => order.id === current)) notify('Заказ ' + current + ' сохранён.');
}

function initSupport() {
  const form = $('#support-form');
  const status = $('#support-status');
  const message = form.elements.message;
  message.addEventListener('input', () => message.setCustomValidity(''));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(form);
    if (data.get('message').trim().length < 5) {
      message.setCustomValidity('Введите хотя бы 5 символов без учёта пробелов по краям.');
      message.reportValidity();
      return;
    }
    const id = newLocalId().slice(0, 8).toUpperCase();
    const ticket = { id, email: data.get('email').trim(), message: data.get('message').trim(), date: new Date().toISOString() };
    if (saveValue('tickets', [ticket, ...loadList('tickets')])) {
      form.reset();
      status.textContent = 'Обращение ' + id + ' сохранено в этом браузере.';
      status.hidden = false;
    }
  });
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-favorite]');
  if (!button) return;
  if (!requireProfile()) return;
  const id = button.dataset.favorite;
  const favorites = loadList('favorites');
  const added = !favorites.includes(id);
  const next = added ? [...favorites, id] : favorites.filter(item => item !== id);
  if (saveValue('favorites', next)) {
    button.setAttribute('aria-pressed', String(added));
    document.dispatchEvent(new Event('pilla:favorites'));
    notify(added ? 'Подписка добавлена в избранное.' : 'Подписка убрана из избранного.');
  }
});

window.addEventListener('storage', event => {
  if (changedStorage(event, 'commerce')) {
    updateCartCount();
    if (page === 'account' && currentProfile()) initAccount();
  }
  if (changedStorage(event, 'favorites')) {
    const favorites = loadList('favorites');
    document.querySelectorAll('[data-favorite]').forEach(button => {
      button.setAttribute('aria-pressed', String(favorites.includes(button.dataset.favorite)));
    });
    document.dispatchEvent(new Event('pilla:favorites'));
    if (page === 'account' && currentProfile()) initAccount();
  }
});

document.addEventListener('DOMContentLoaded', async () => {
  await pillaStorage.ready();
  if (protectedPages.has(page) && !currentProfile()) {
    location.replace(authUrl());
    return;
  }
  mountShell();
  if (page === 'catalog' && params.get('view') === 'favorites') {
    location.replace('favorites.html');
    return;
  }
  const init = {
    home: initHome, catalog: initCatalog, favorites: initCatalog, product: initProduct,
    cart: initCart, account: () => { mountProfileControls(); initAccount(); }, support: initSupport,
    login: initAuth, register: initAuth,
    compare: initCompare, collections: initCollections, guide: initGuide
  };
  init[page]?.();
  mountScrollMotion();
});

