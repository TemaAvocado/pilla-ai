function categoryUrl(info) {
  return 'catalog.html?category=' + info.slug + '#catalog-list';
}

function capsuleUrl(id) {
  return 'assets/capsules/' + id + '.webp';
}

function renderFrontPage() {
  const featuredLists = [...document.querySelectorAll('[data-hero-products]')];
  featuredLists.forEach(list => {
    list.innerHTML = list.dataset.heroProducts.split(' ').map(id => {
      const product = productById.get(id);
      return `<li>
        <a class="front-service-card" href="${productUrl(product)}">
          <span class="front-service-logo">${logoImage(product)}</span>
          <span class="front-service-label">
            <strong>${escapeHTML(product.name)}</strong>
            <span class="front-service-plan"><span>1 месяц</span><b>${rubles(priceOf(product, 'month'))}</b></span>
          </span>
        </a>
      </li>`;
    }).join('');
  });

  // Align each benefit with the first card in its own column.
  const benefitLists = [...document.querySelectorAll('.front-extra')];
  const heroLayout = $('.front-hero-layout');
  const compactHero = matchMedia('(min-width:1200px) and ((max-width:1399px) or (max-height:849px))');
  const alignBenefits = () => {
    const offsets = featuredLists.map((list, index) =>
      list.getBoundingClientRect().top - benefitLists[index].getBoundingClientRect().top);
    let stageDelay = 0;
    if (compactHero.matches) {
      const currentDelay = parseFloat(heroLayout.style.getPropertyValue('--service-delay')) || 0;
      const firstBenefitHeight = Math.max(...benefitLists.map(list => list.firstElementChild.offsetHeight));
      stageDelay = Math.max(0, Math.ceil(firstBenefitHeight + 8 - Math.min(...offsets) + currentDelay));
      offsets.forEach((offset, index) => { offsets[index] = offset + stageDelay - currentDelay; });
    }
    heroLayout.style.setProperty('--service-delay', stageDelay + 'px');
    benefitLists.forEach((list, index) => {
      list.style.setProperty('--service-top', offsets[index] + 'px');
    });
  };
  const heroLayoutObserver = new ResizeObserver(alignBenefits);
  heroLayoutObserver.observe(heroLayout);
  featuredLists.forEach(list => heroLayoutObserver.observe(list));
  benefitLists.forEach(list => heroLayoutObserver.observe(list.firstElementChild));
  compactHero.addEventListener('change', alignBenefits);
  alignBenefits();

  const tasks = [
    ['Текст и чат', 'Написать текст'],
    ['Изображения', 'Создать изображение'],
    ['Видео', 'Сделать видео'],
    ['Аудио', 'Озвучить или создать трек'],
    ['Код', 'Работать с кодом'],
    ['Поиск', 'Найти источники'],
    ['Документы', 'Разобрать документы']
  ];
  const controls = $('#front-directory');
  controls.innerHTML = tasks.map(([category, title]) =>
    '<button type="button" class="filter" data-task="' + category + '" aria-pressed="false" aria-controls="front-results">' +
    icon(categoryInfo[category].icon) + '<span>' + title + '</span></button>'
  ).join('');
  const options = [...controls.querySelectorAll('button')];
  const result = $('#front-results');
  const more = $('#front-more');

  function show(category, withMotion = false) {
    const info = categoryInfo[category];
    const chosen = products.filter(product => matchesCategory(product, category))
      .sort((left, right) => Number(right.category === category) - Number(left.category === category))
      .slice(0, 3);
    options.forEach(option => option.setAttribute('aria-pressed', String(option.dataset.task === category)));
    $('#front-results-title').textContent = category;
    result.classList.toggle('motion-results', withMotion);
    result.innerHTML = chosen.map(product => productCard(product, category, true)).join('');
    more.href = categoryUrl(info);
    $('#front-results-status').textContent = 'Категория «' + category + '». Показано тарифов: ' + chosen.length + '.';
  }

  controls.addEventListener('click', event => {
    const option = event.target.closest('[data-task]');
    if (option && option.getAttribute('aria-pressed') !== 'true') show(option.dataset.task, true);
  });

  show(tasks[0][0]);
  const observer = new IntersectionObserver(([entry]) => {
    document.body.classList.toggle('front-picker-visible', entry.intersectionRatio >= .08);
  }, { rootMargin: '-75px 0px 0px 0px', threshold: .08 });
  observer.observe($('.front-tasks'));
}

const incomingComparison = params.get('ids')?.split(',').filter(id => productById.has(id));
let comparisonOverride = page === 'compare'
  ? (incomingComparison?.length ? incomingComparison : params.get('example') === 'code' ? ['cursor', 'copilot'] : null)
  : null;

function compareIds() {
  return [...new Set(comparisonOverride ?? loadList('comparison'))].filter(id => productById.has(id)).slice(0, 3);
}

function compareButton(product) {
  return '<button class="icon-button compare-toggle" type="button" data-compare="' + product.id +
    '" aria-pressed="' + compareIds().includes(product.id) + '" aria-label="Сравнить ' + product.name +
    '" title="Сравнить подписку">' + icon('sliders') + '</button>';
}

function setComparison(ids) {
  if (!saveValue('comparison', ids)) return;
  if (comparisonOverride) {
    comparisonOverride = null;
    try {
      history.replaceState(null, '', 'compare.html');
    } catch {
      // Some browsers restrict history changes for file URLs.
    }
  }
  updateComparisonUI();
}

function updateComparisonUI() {
  const ids = compareIds();
  const compareHref = ids.length ? 'compare.html?ids=' + encodeURIComponent(ids.join(',')) : 'compare.html';
  const navLink = $('#main-nav a[data-compare-link], #main-nav a[href="compare.html"]');
  if (navLink && page !== 'compare') {
    navLink.dataset.compareLink = '';
    navLink.href = compareHref;
  }
  document.querySelectorAll('[data-compare]').forEach(button => {
    button.setAttribute('aria-pressed', String(ids.includes(button.dataset.compare)));
  });
  if (page === 'compare') {
    renderComparison();
  } else if (['home', 'catalog', 'favorites', 'product'].includes(page)) {
    let tray = $('#compare-tray');
    if (!tray) {
      tray = document.createElement('div');
      tray.id = 'compare-tray';
      tray.className = 'compare-tray';
      tray.innerHTML = '<span>' + icon('sliders') + '</span><p>В сравнении <b></b></p><a href="compare.html" class="button button-primary">Сравнить</a>';
      document.body.append(tray);
    }
    tray.querySelector('b').textContent = ids.length + ' / 3';
    tray.querySelector('a').href = compareHref;
    tray.hidden = !ids.length;
    document.body.classList.toggle('has-compare-tray', !!ids.length);
  }
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-compare]');
  if (!button) return;
  const id = button.dataset.compare;
  const ids = compareIds();
  if (ids.includes(id)) {
    setComparison(ids.filter(current => current !== id));
  } else if (ids.length < 3) {
    setComparison([...ids, id]);
  } else {
    notify('В сравнении уже три подписки. Уберите одну, чтобы добавить другую.');
  }
});

function renderComparison() {
  const ids = compareIds();
  const selected = ids.map(id => productById.get(id));
  const select = $('#compare-select');
  const form = $('#compare-form');
  const options = Object.keys(categoryInfo).map(category => {
    const choices = products.filter(product => product.category === category && !ids.includes(product.id));
    return choices.length ? '<optgroup label="' + category + '">' + choices.map(product =>
      '<option value="' + product.id + '">' + product.name + '</option>').join('') + '</optgroup>' : '';
  }).join('');
  select.innerHTML = '<option value="">Выберите сервис</option>' + options;
  select.disabled = ids.length >= 3;
  form.querySelector('button').disabled = select.disabled;
  $('#compare-count').textContent = 'Выбрано ' + ids.length + ' из 3';
  const content = $('#compare-content');
  if (!ids.length) {
    content.innerHTML = '<div class="empty"><h3>Начните с одной подписки</h3><p>Выберите позиции в списке выше или загрузите сравнение трёх популярных чатов.</p><button type="button" class="button button-light" data-compare-example>Сравнить три чата</button></div>';
    return;
  }
  const rows = [
    ['Категория', product => product.category],
    ['Цена за месяц', product => '<strong>' + rubles(product.price) + '</strong>'],
    ['Цена за год', product => '<strong>' + rubles(annual(product)) + '</strong>'],
    ['Для чего подходит', product => product.description],
    ['Возможности', product => '<ul>' + product.features.map(feature => '<li>' + feature + '</li>').join('') + '</ul>'],
    ['Что подготовить', product => categoryInfo[product.category].input],
    ['Что получите', product => categoryInfo[product.category].output]
  ];
  const columns = selected.map(product => '<th scope="col"><div class="compare-cell-head"><span class="compare-brand ' + product.tone + '">' + logoImage(product) +
    '</span><a href="' + productUrl(product) + '">' + product.name + '</a><button type="button" class="icon-button" data-compare-remove="' + product.id +
    '" aria-label="Убрать из сравнения ' + product.name + '">' + icon('trash') + '</button></div></th>').join('');
  const compactHint = selected.length > 1 ? '<p class="compare-mobile-hint">Листайте таблицу вбок, чтобы увидеть все тарифы.</p>' : '';
  content.innerHTML = compactHint + '<div class="compare-scroll" tabindex="0" role="region" aria-label="Таблица сравнения"><table><caption class="sr-only">Сравнение выбранных подписок</caption><thead><tr><th scope="col">Характеристика</th>' +
    columns + '</tr></thead><tbody>' + rows.map(([title, value]) => '<tr><th scope="row">' + title + '</th>' +
      selected.map(product => '<td>' + value(product) + '</td>').join('') + '</tr>').join('') +
    '<tr><th scope="row">Подписка</th>' + selected.map(product => '<td><a class="button button-primary" href="' + productUrl(product) +
      '">Открыть тариф</a></td>').join('') + '</tr></tbody></table></div>';
}

function initCompare() {
  const form = $('#compare-form');
  form.addEventListener('submit', event => {
    event.preventDefault();
    const ids = compareIds();
    const id = $('#compare-select').value;
    if (productById.has(id) && ids.length < 3 && !ids.includes(id)) setComparison([...ids, id]);
  });
  $('#compare-content').addEventListener('click', event => {
    const remove = event.target.closest('[data-compare-remove]');
    if (remove) {
      setComparison(compareIds().filter(id => id !== remove.dataset.compareRemove));
      $('#compare-select').focus();
    }
    if (event.target.closest('[data-compare-example]')) {
      setComparison(['chatgpt', 'claude', 'gemini']);
      $('.compare-scroll')?.focus();
    }
  });
}

function collectionTotal(collection) {
  return collection.items.reduce((sum, id) => sum + productById.get(id).price, 0);
}

function initCollections() {
  const list = $('#collections-list');
  list.innerHTML = collections.map(collection => {
    const lines = collection.items.map((id, index) => {
      const product = productById.get(id);
      return '<li><a href="' + productUrl(product) + '"><span class="compare-brand ' + product.tone + '">' + logoImage(product) +
        '</span><span><strong>' + product.name + '</strong><small>' + collection.stages[index] + '</small></span><b>' + rubles(product.price) + '</b></a></li>';
    }).join('');
    const artwork = collection.items.map(id => '<img src="' + capsuleUrl(id) + '" width="580" height="320" alt="" loading="lazy">').join('');
    return `<article class="collection-row ${collection.tone}" id="${collection.id}" aria-labelledby="${collection.id}-title">
      <header class="collection-summary">
        <div class="collection-copy"><small>${collection.label}</small><h3 id="${collection.id}-title">${collection.title}</h3><p>${collection.intro}</p></div>
        <div class="collection-capsules" aria-hidden="true">${artwork}</div>
      </header>
      <div class="collection-plan">
        <h4>Состав и порядок работы</h4>
        <ol>${lines}</ol>
        <footer class="collection-action"><span><small>За месяц</small><strong>${rubles(collectionTotal(collection))}</strong></span>
          <button type="button" class="button button-primary" data-bundle="${collection.id}">${icon('bag')} Добавить набор</button>
        </footer>
      </div>
    </article>`;
  }).join('');

  list.addEventListener('click', async event => {
    const button = event.target.closest('[data-bundle]');
    if (!button) return;
    if (!requireProfile()) return;
    const collection = collections.find(item => item.id === button.dataset.bundle);
    if (collection.items.every(id => getCart().some(line => line.id === id))) {
      location.href = 'cart.html';
      return;
    }
    const updated = await changeCommerce(current => {
      const cart = [...current.cart];
      for (const id of collection.items) {
        if (!cart.some(line => line.id === id)) cart.push({ id, term: 'month' });
      }
      return { ...current, cart };
    });
    if (updated) {
      updateCartCount();
      refreshBundles();
      notify('Набор «' + collection.title + '» в корзине.');
    }
  });

  function refreshBundles() {
    const cart = getCart();
    for (const button of list.querySelectorAll('[data-bundle]')) {
      const bundle = collections.find(item => item.id === button.dataset.bundle);
      const complete = bundle.items.every(id => cart.some(line => line.id === id));
      button.innerHTML = icon('bag') + (complete ? ' Открыть корзину' : ' Добавить набор');
    }
  }
  refreshBundles();
  window.addEventListener('storage', event => {
    if (changedStorage(event, 'commerce')) refreshBundles();
  });
  const anchor = location.hash.slice(1);
  if (collections.some(collection => collection.id === anchor)) document.getElementById(anchor).scrollIntoView();
}

function initGuide() {
  $('#guide-formats').innerHTML = Object.entries(categoryInfo).map(([label, info]) =>
    '<details><summary><span>' + icon(info.icon) + label + '</span>' + icon('chevron') + '</summary><p>' + info.summary +
    '</p><p><strong>На входе:</strong> ' + info.input + '.</p><p><strong>На выходе:</strong> ' + info.output +
    '.</p><p><strong>Пример запроса:</strong> ' + info.example + '</p><a href="' + categoryUrl(info) + '">Смотреть подписки</a></details>').join('');
}

document.addEventListener('DOMContentLoaded', async () => {
  await pillaStorage.ready();
  updateComparisonUI();
});
window.addEventListener('storage', event => {
  if (event.key === storeKey + 'comparison' || event.key === null) updateComparisonUI();
});

