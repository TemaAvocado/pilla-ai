const themeKey = 'pilla-ai:theme';

function savedTheme() {
  try {
    return pillaStorage.getItem(themeKey) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

document.documentElement.dataset.theme = savedTheme();

function mountUtilities() {
  const toggle = document.querySelector('.theme-toggle');
  const root = document.documentElement;
  root.dataset.theme = savedTheme();
  function syncTheme() {
    const isLight = root.dataset.theme === 'light';
    toggle.setAttribute('aria-pressed', String(isLight));
    toggle.setAttribute('aria-label', isLight ? 'Включить тёмную тему' : 'Включить светлую тему');
    toggle.title = isLight ? 'Тёмная тема' : 'Светлая тема';
  }
  syncTheme();

  toggle.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    try {
      pillaStorage.setItem(themeKey, root.dataset.theme);
    } catch {
      // Theme still applies on the current page.
    }
    syncTheme();
  });
  window.addEventListener('storage', event => {
    if (event.key === themeKey || event.key === null) {
      root.dataset.theme = savedTheme();
      syncTheme();
    }
  });

  const topButton = document.createElement('button');
  topButton.type = 'button';
  topButton.className = 'back-top';
  topButton.hidden = true;
  topButton.setAttribute('aria-label', 'Наверх');
  topButton.innerHTML = '<img src="assets/mark.png" width="44" height="44" alt="">';
  document.body.append(topButton);
  const checkTop = () => { topButton.hidden = window.scrollY < 400; };
  window.addEventListener('scroll', checkTop, { passive: true });
  checkTop();
  topButton.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    document.querySelector('.site-header .logo').focus({ preventScroll: true });
  });
}

function mountScrollMotion() {
  if (!('IntersectionObserver' in window)) return;
  const targets = document.querySelectorAll([
    'main .section-header', '.front-spread', '.collection-summary',
    '.support-topics', '.about-note', '.product-context'
  ].join(','));
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('motion-in-view');
      observer.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -20px', threshold: .08 });

  targets.forEach(target => {
    if (target.getBoundingClientRect().top > window.innerHeight) observer.observe(target);
  });
}

