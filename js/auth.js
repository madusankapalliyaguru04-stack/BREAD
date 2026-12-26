/* Login screens. They cover the app until Cloud.status is "ready"
   (or, while no database is connected, until "this phone only" is chosen). */

const LOCAL_OK_KEY = 'bread_local_ok';

const AuthView = {
  mode: 'login', // login | register | reset

  visible() {
    if (Cloud.status === 'off') return !localStorage.getItem(LOCAL_OK_KEY);
    return Cloud.status !== 'ready';
  },

  sync() {
    const el = document.getElementById('auth-screen');
    const show = this.visible();
    document.querySelector('.app-shell').hidden = show;
    el.hidden = !show;
    if (!show) {
      el.innerHTML = '';
      this._drawn = null;
      return;
    }
    const key = `${Cloud.status}/${this.mode}/${getLang()}`;
    if (this._drawn === key) return; // keep what is being typed
    this._drawn = key;
    this.render(el);
  },

  shell(inner) {
    return `
      <div class="auth-card">
        <button type="button" class="auth-lang" id="auth-lang">${getLang() === 'si' ? 'English' : 'සිංහල'}</button>
        <img src="icons/icon-192.png" alt="" class="auth-logo" />
        <h1 class="auth-brand">BREAD</h1>
        <p class="auth-sub">${t('brandSub')}</p>
        ${inner}
      </div>`;
  },

  render(el) {
    const message = (title, desc, button) => `
      <h2 class="auth-title">${title}</h2>
      <p class="auth-text">${desc}</p>
      ${button}`;

    if (Cloud.status === 'off') {
      el.innerHTML = this.shell(message(t('noDbTitle'), t('noDbDesc'),
        `<button type="button" class="btn btn-primary btn-block" id="auth-local">${t('useLocal')}</button>`));
      document.getElementById('auth-local').onclick = () => {
        localStorage.setItem(LOCAL_OK_KEY, '1');
        this.sync();
        render();
      };
    } else if (Cloud.status === 'loading') {
      el.innerHTML = this.shell(`<p class="auth-text">${t('wait')}</p>`);
    } else if (Cloud.status === 'pending' || Cloud.status === 'disabled') {
      el.innerHTML = this.shell(message(
        t(`${Cloud.status}Title`), t(`${Cloud.status}Desc`),
        `<p class="auth-text"><strong>${escapeHtml(Cloud.profile.email)}</strong></p>
         <button type="button" class="btn btn-secondary btn-block" id="auth-logout">${t('logout')}</button>`));
      document.getElementById('auth-logout').onclick = () => Cloud.logout();
    } else {
      this.renderForm(el);
    }
    document.getElementById('auth-lang').onclick = () => {
      setLang(getLang() === 'si' ? 'en' : 'si');
      this.sync();
    };
  },

  renderForm(el) {
    const m = this.mode;
    const labels = { login: t('login'), register: t('register'), reset: t('sendReset') };
    const link = (mode, text) => `<button type="button" class="auth-link" data-auth-mode="${mode}">${text}</button>`;
    el.innerHTML = this.shell(`
      <form id="auth-form" novalidate>
        ${m === 'register' ? `
          <div class="field"><label for="auth-name">${t('yourName')}</label>
            <input class="input" id="auth-name" autocomplete="name" maxlength="80" /></div>` : ''}
        <div class="field"><label for="auth-email">${t('email')}</label>
          <input class="input" id="auth-email" type="email" inputmode="email" autocomplete="username" autocapitalize="none" /></div>
        ${m !== 'reset' ? `
          <div class="field"><label for="auth-pass">${t('password')}</label>
            <input class="input" id="auth-pass" type="password" autocomplete="${m === 'login' ? 'current-password' : 'new-password'}" /></div>` : ''}
        <p class="auth-msg" id="auth-msg" role="alert"></p>
        <button type="submit" class="btn btn-primary btn-block" id="auth-submit">${labels[m]}</button>
      </form>
      <div class="auth-links">
        ${m === 'login' ? link('register', t('register')) + link('reset', t('forgot')) : ''}
        ${m === 'register' ? link('login', t('haveAccount')) : ''}
        ${m === 'reset' ? link('login', t('back')) : ''}
      </div>`);

    el.querySelectorAll('[data-auth-mode]').forEach((btn) => {
      btn.onclick = () => { this.mode = btn.dataset.authMode; this.sync(); };
    });

    document.getElementById('auth-form').onsubmit = async (e) => {
      e.preventDefault();
      const val = (id) => (document.getElementById(id) || { value: '' }).value;
      const msg = document.getElementById('auth-msg');
      const btn = document.getElementById('auth-submit');
      const say = (text, ok = false) => { msg.textContent = text; msg.classList.toggle('ok', ok); };
      const name = val('auth-name').trim();
      const email = val('auth-email').trim();
      if (m === 'register' && !name) return say(t('errName'));
      if (!/^\S+@\S+\.\S+$/.test(email)) return say(t('errEmail'));
      if (m !== 'reset' && val('auth-pass').length < 6) return say(t(m === 'login' ? 'errLogin' : 'errWeak'));
      if (!Cloud._auth) return say(t('errNet'));

      btn.disabled = true;
      say('');
      btn.textContent = t('wait');
      try {
        if (m === 'login') await Cloud.login(email, val('auth-pass'));
        else if (m === 'register') await Cloud.register(name, email, val('auth-pass'));
        else {
          await Cloud.resetPassword(email);
          say(t('resetSent'), true);
        }
      } catch (err) {
        console.warn('Auth:', err.code || err);
        say(t(AUTH_ERRORS[err.code] || 'errOther'));
      }
      btn.disabled = false;
      btn.textContent = labels[m];
    };
  }
};

const AUTH_ERRORS = {
  'auth/invalid-credential': 'errLogin',
  'auth/wrong-password': 'errLogin',
  'auth/user-not-found': 'errLogin',
  'auth/user-disabled': 'disabledTitle',
  'auth/invalid-email': 'errEmail',
  'auth/email-already-in-use': 'errUsed',
  'auth/weak-password': 'errWeak',
  'auth/network-request-failed': 'errNet',
  'auth/too-many-requests': 'errMany',
  'auth/operation-not-allowed': 'errSetup',
  'auth/configuration-not-found': 'errSetup'
};
