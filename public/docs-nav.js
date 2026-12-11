const menu = document.querySelector('.docs-menu');
const summary = menu.querySelector('summary');
const label = summary.querySelector('.docs-page-label');
const pageLink = menu.querySelector('[aria-current="page"]');
const links = [...menu.querySelectorAll('nav a')];
const phone = matchMedia('(max-width: 760px)');

function syncLayout() {
  menu.classList.remove('user-toggle');
  menu.open = !phone.matches;
}

function syncLocation() {
  const section = location.hash && links.find(link => link.pathname === location.pathname && link.hash === location.hash);
  const current = section || pageLink;
  label.textContent = current.firstChild.textContent.trim();
  for (const link of links) {
    if (link === current) link.setAttribute('aria-current', section ? 'location' : 'page');
    else link.removeAttribute('aria-current');
  }
}

syncLayout();
syncLocation();
phone.addEventListener('change', syncLayout);
window.addEventListener('hashchange', syncLocation);
summary.addEventListener('click', () => menu.classList.add('user-toggle'));
menu.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.open) {
    menu.open = false;
    summary.focus();
  }
});
menu.addEventListener('click', event => {
  const link = event.target.closest('a');
  if (phone.matches && link && link.pathname === location.pathname) {
    menu.classList.remove('user-toggle');
    menu.open = false;
  }
});
