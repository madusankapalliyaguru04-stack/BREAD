/* Theme: light | dark | auto. Loaded in <head> so the page never flashes the wrong colours. */
function getTheme() {
  return localStorage.getItem('bread_theme') || 'light';
}

function isDarkTheme() {
  return document.documentElement.dataset.theme === 'dark';
}

function applyTheme() {
  const pref = getTheme();
  const dark = pref === 'dark' || (pref === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = dark ? '#1E1915' : '#C86D1F';
}

function setTheme(pref) {
  localStorage.setItem('bread_theme', pref);
  applyTheme();
}

applyTheme();
