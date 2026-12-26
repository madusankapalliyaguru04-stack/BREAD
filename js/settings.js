/* Settings page + the offline-map panel (also shown under the map) */

const APP_VERSION = '5';

function appUrl() {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

function segmented(name, options, current) {
  return `<div class="segmented" role="group">${options
    .map(([value, label]) => `<button type="button" data-${name}="${value}" aria-pressed="${value === current}">${label}</button>`)
    .join('')}</div>`;
}

function syncStatusText() {
  const n = Cloud.pendingCount();
  const text = n ? t('syncPending', { n }) : t('syncOk');
  return navigator.onLine ? text : `${t('syncOffline')} · ${text}`;
}

function syncSettingsStatus() {
  const el = document.getElementById('set-sync');
  if (el) el.textContent = syncStatusText();
}

function renderSettingsView(container) {
  const cloud = Cloud.status === 'ready';
  const admin = Cloud.isAdmin();
  const bakery = Store.getSettings();
  const roleName = (role) => t(`role${role[0].toUpperCase()}${role.slice(1)}`);
  const card = (title, inner) => `
    <section class="table-card">
      <div class="table-card-head">${title}</div>
      <div class="set-body">${inner}</div>
    </section>`;

  const account = cloud
    ? `<div class="set-row">
        <div class="set-main">
          <strong>${escapeHtml(Cloud.profile.name)}</strong>
          <span class="set-hint">${escapeHtml(Cloud.profile.email)} · ${roleName(Cloud.profile.role)}</span>
          <span class="set-hint" id="set-sync">${syncStatusText()}</span>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="set-logout">${t('logout')}</button>
      </div>`
    : `<p class="set-hint">${t('localOnly')}</p>`;

  const team = [...Cloud.team].sort((a, b) =>
    (a.role === 'pending' ? 0 : 1) - (b.role === 'pending' ? 0 : 1) || String(a.name).localeCompare(String(b.name)));
  const teamHtml = `
    ${team
      .map((m) => {
        const me = m.uid === Cloud.profile.uid;
        return `
          <div class="set-row">
            <div class="set-main">
              <strong>${escapeHtml(m.name)}</strong>
              <span class="set-hint">${escapeHtml(m.email)}</span>
            </div>
            ${
              me
                ? `<span class="status-badge done">${roleName(m.role)}</span>`
                : m.role === 'pending'
                  ? `<button type="button" class="btn btn-primary btn-sm" data-approve="${escapeHtml(m.uid)}">${t('approve')}</button>
                     <button type="button" class="btn btn-danger-soft btn-sm" data-reject="${escapeHtml(m.uid)}" aria-label="${t('roleDisabled')}">×</button>`
                  : `<select class="select set-role" data-role-for="${escapeHtml(m.uid)}" aria-label="${escapeHtml(m.name)}">
                      ${['worker', 'admin', 'disabled'].map((r) => `<option value="${r}" ${r === m.role ? 'selected' : ''}>${roleName(r)}</option>`).join('')}
                    </select>`
            }
          </div>`;
      })
      .join('')}
    <p class="set-hint">${t('teamHint')}</p>
    <button type="button" class="btn btn-success btn-sm" id="set-invite">${t('inviteWorker')}</button>`;

  container.innerHTML = `
    ${card(t('secAccount'), account)}
    ${cloud && admin ? card(t('secTeam'), teamHtml) : ''}
    ${card(t('secLook'), `
      <div class="set-row"><span>${t('theme')}</span>${segmented('theme-pref', [['light', t('themeLight')], ['dark', t('themeDark')], ['auto', t('themeAuto')]], getTheme())}</div>
      <div class="set-row"><span>${t('language')}</span>${segmented('lang-pref', [['si', 'සිංහල'], ['en', 'English']], getLang())}</div>`)}
    ${admin ? card(t('secBakery'), `
      <div class="form-row-2">
        <div class="field"><label for="set-name">${t('bakeryName')}</label>
          <input class="input" id="set-name" maxlength="60" value="${escapeHtml(bakery.bakeryName || '')}" /></div>
        <div class="field"><label for="set-phone">${t('bakeryPhone')}</label>
          <input class="input num" id="set-phone" type="tel" maxlength="30" value="${escapeHtml(bakery.bakeryPhone || '')}" /></div>
      </div>
      <p class="set-hint">${t('bakeryHint')}</p>
      <button type="button" class="btn btn-primary btn-sm" id="set-save-bakery">${t('save')}</button>`) : ''}
    <section class="table-card">
      <div class="table-card-head">${t('secMap')}</div>
      <div class="offline-map-panel" id="offline-map-panel"></div>
    </section>
    ${admin ? card(t('secData'), `
      <p class="set-hint">${cloud ? t('cloudDataHint') : t('clearSampleHint')}</p>
      <div class="backup-actions">
        <button type="button" class="btn btn-secondary btn-sm" id="btn-backup-json">${t('backupJson')}</button>
        <label class="btn btn-soft btn-sm" style="cursor:pointer;">${t('restoreJson')}
          <input type="file" id="input-restore-json" accept="application/json,.json" hidden /></label>
        ${cloud ? '' : `<button type="button" class="btn btn-danger-soft btn-sm" id="btn-clear-all" title="${t('clearAllHint')}">${t('clearAll')}</button>`}
      </div>`) : ''}
    ${card(t('secApp'), `
      <div class="set-row"><span>${t('version')} ${APP_VERSION}</span>
        ${State.deferredInstallPrompt ? `<button type="button" class="btn btn-primary btn-sm" id="set-install">${t('install')}</button>` : ''}
      </div>`)}
  `;

  const on = (id, fn) => {
    const el = document.getElementById(id);
    if (el) el.onclick = fn;
  };

  on('set-logout', () => {
    const n = Cloud.pendingCount();
    if (confirm(n ? t('confirmLogoutPending', { n }) : t('confirmLogout'))) Cloud.logout();
  });
  on('set-invite', () => {
    window.open(`https://wa.me/?text=${encodeURIComponent(`${t('inviteText')}\n${appUrl()}`)}`, '_blank', 'noopener');
  });
  on('set-install', () => State.install());

  const changeRole = (uidToChange, role) =>
    Cloud.setRole(uidToChange, role)
      .then(() => toast(t('savedMsg')))
      .catch((err) => {
        console.error('Role change failed:', err);
        toast(t('syncDenied'), 5000);
        render();
      });
  container.querySelectorAll('[data-approve]').forEach((b) => { b.onclick = () => changeRole(b.dataset.approve, 'worker'); });
  container.querySelectorAll('[data-reject]').forEach((b) => { b.onclick = () => changeRole(b.dataset.reject, 'disabled'); });
  container.querySelectorAll('[data-role-for]').forEach((s) => {
    s.onchange = () => {
      s.blur();
      changeRole(s.dataset.roleFor, s.value);
    };
  });

  container.querySelectorAll('[data-theme-pref]').forEach((b) => {
    b.onclick = () => { setTheme(b.dataset.themePref); render(); };
  });
  container.querySelectorAll('[data-lang-pref]').forEach((b) => {
    b.onclick = () => { setLang(b.dataset.langPref); render(); };
  });

  on('set-save-bakery', () => {
    Store.saveSettings({
      bakeryName: document.getElementById('set-name').value.trim(),
      bakeryPhone: document.getElementById('set-phone').value.trim()
    });
    toast(t('savedMsg'));
  });

  on('btn-backup-json', async () => {
    try {
      const json = cloud ? await Cloud.exportJSON() : Store.exportJSON();
      downloadFile(`bread-backup-${todayISO()}.json`, json, 'application/json');
    } catch (err) {
      console.error('Backup failed:', err);
      toast(t('needOnline'), 4000);
    }
  });
  on('btn-clear-all', () => {
    if (!confirm(t('confirmClearAll'))) return;
    Store.clearAll();
    toast(t('deletedMsg'));
    render();
  });

  const restore = document.getElementById('input-restore-json');
  if (restore) {
    restore.onchange = async () => {
      const file = restore.files[0];
      restore.value = '';
      if (!file) return;
      let backup;
      try {
        backup = Store.parseBackup(await file.text());
      } catch {
        toast(t('restoreError'), 4000);
        return;
      }
      if (!confirm(t('confirmRestore'))) return;
      if (cloud && !navigator.onLine) {
        toast(t('needOnline'), 4000);
        return;
      }
      try {
        if (cloud) await Cloud.importBackup(backup);
        else Store.importJSON(JSON.stringify(backup));
        toast(t('restoreSuccess'));
        render();
      } catch (err) {
        console.error('Restore failed:', err);
        toast(t('errOther'), 4000);
      }
    };
  }

  renderOfflineMapPanel(document.getElementById('offline-map-panel'));
}

/* ---------- Offline map download ---------- */
async function renderOfflineMapPanel(el) {
  if (!el) return;
  if (OfflineMap.isRunning()) {
    drawMapProgress(OfflineMap._job);
    return;
  }
  const shops = Store.getShops();
  const { total, missing, stored } = await OfflineMap.missingTiles(shops);
  if (!el.isConnected || OfflineMap.isRunning()) return;

  const state = !total ? t('mapNoShops')
    : !missing.length ? `✓ ${t('mapReady')}`
    : missing.length === total ? t('mapNeed')
    : t('mapPartly', { n: missing.length });

  el.innerHTML = `
    <p class="${total && !missing.length ? 'map-ok' : 'set-hint'}">${state}</p>
    <div class="backup-actions">
      ${missing.length ? `<button type="button" class="btn btn-primary btn-sm" id="map-dl">${t('mapDownload')}</button>` : ''}
      ${stored && State.tab === 'settings' ? `<button type="button" class="btn btn-danger-soft btn-sm" id="map-del">${t('mapDelete')}</button>` : ''}
    </div>
    <p class="set-hint">${t('mapNavHint')}</p>`;

  const dl = document.getElementById('map-dl');
  if (dl) {
    dl.onclick = async () => {
      if (!navigator.onLine) {
        toast(t('needOnline'), 4000);
        return;
      }
      let result;
      try {
        result = await OfflineMap.download(shops, drawMapProgress);
      } catch (err) {
        console.error('Map download failed:', err);
        result = { ok: false };
      }
      if (result.busy) return;
      if (!result.cancelled) toast(result.ok ? t('mapDone') : t('mapFail'), 5000);
      renderOfflineMapPanel(document.getElementById('offline-map-panel'));
    };
  }
  const del = document.getElementById('map-del');
  if (del) {
    del.onclick = async () => {
      await OfflineMap.clear();
      toast(t('deletedMsg'));
      renderOfflineMapPanel(document.getElementById('offline-map-panel'));
    };
  }
}

function drawMapProgress(job) {
  const el = document.getElementById('offline-map-panel');
  if (!el) return;
  const pct = job.total ? Math.round((job.done / job.total) * 100) : 0;
  if (!el.querySelector('.map-progress')) {
    el.innerHTML = `
      <p class="set-hint" id="map-progress-text"></p>
      <div class="map-progress"><span></span></div>
      <button type="button" class="btn btn-secondary btn-sm" id="map-stop">${t('mapStop')}</button>`;
    document.getElementById('map-stop').onclick = () => OfflineMap.cancel();
  }
  document.getElementById('map-progress-text').textContent = `${t('mapDownloading')}... ${pct}% (${job.done}/${job.total})`;
  el.querySelector('.map-progress span').style.width = `${pct}%`;
}
