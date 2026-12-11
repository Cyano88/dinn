const menu = document.querySelector('.docs-menu');
const phone = matchMedia('(max-width: 760px)');
function syncLayout() {
  menu.open = !phone.matches;
}
syncLayout();
phone.addEventListener('change', syncLayout);
menu.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.open) {
    menu.open = false;
    menu.querySelector('summary').focus();
  }
});
menu.addEventListener('click', event => {
  if (phone.matches && event.target.closest('a')) menu.open = false;
});
