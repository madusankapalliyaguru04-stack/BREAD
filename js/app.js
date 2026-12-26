/* Main Application Controller for BREAD Bakery Delivery PWA */

const State = {
  tab: 'delivery',
  date: todayISO(),
  searchQuery: '',
  filter: 'all', // all | pending | done
  deferredInstallPrompt: null
};

/* ---------- Utility Helpers ---------- */
function toast(msg, ms = 2400) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => el.classList.remove('show'), ms);
}

function shiftDate(iso, deltaDays) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatDisplayDate(iso) {
  const today = todayISO();
  const yesterday = shiftDate(today, -1);
  if (iso === today) return getLang() === 'si' ? `අද (${iso})` : `Today (${iso})`;
  if (iso === yesterday) return getLang() === 'si' ? `ඊයේ (${iso})` : `Yesterday (${iso})`;
  return iso;
}

/* How far a delivered quantity is from the quantity planned for that day. */
function renderVarianceBadge(deliveredQty, scheduledQty) {
  const diff = (Number(deliveredQty) || 0) - (Number(scheduledQty) || 0);
  if (diff > 0) return `<span class="var-badge more">▲ +${diff} ${t('varianceMore')}</span>`;
  if (diff < 0) return `<span class="var-badge less">▼ ${diff} ${t('varianceLess')}</span>`;
  return `<span class="var-badge match">✓ ${t('varianceMatch')}</span>`;
}

function navLinkFor(loc) {
  return `https://www.google.com/maps/dir/?api=1&destination=${loc.lat},${loc.lng}`;
}

/* ---------- Modal Helper ---------- */
function openModal({ title, bodyHtml, footerHtml = '', onClose = null }) {
  const backdrop = document.getElementById('modal-backdrop');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  const footerEl = document.getElementById('modal-footer');

  titleEl.textContent = title;
  bodyEl.innerHTML = bodyHtml;

  if (footerHtml) {
    footerEl.innerHTML = footerHtml;
    footerEl.hidden = false;
  } else {
    footerEl.innerHTML = '';
    footerEl.hidden = true;
  }

  backdrop.hidden = false;
  document.body.style.overflow = 'hidden';
  openModal._onClose = onClose;
}

function closeModal() {
  const backdrop = document.getElementById('modal-backdrop');
  backdrop.hidden = true;
  document.body.style.overflow = '';
  MapCtrl.destroyPicker();
  if (typeof openModal._onClose === 'function') {
    const fn = openModal._onClose;
    openModal._onClose = null;
    fn();
  }
}

/* ---------- Static Chrome Translation ---------- */
function syncLabels() {
  document.documentElement.lang = getLang();
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    el.textContent = t(key);
  });

  document.getElementById('theme-toggle').title = t('toggleTheme');
  document.getElementById('theme-toggle').setAttribute('aria-label', t('toggleTheme'));
  document.getElementById('header-settings').title = t('navSettings');
  document.getElementById('header-settings').setAttribute('aria-label', t('navSettings'));
  syncPill();

  const titles = {
    delivery: t('titleDelivery'),
    map: t('titleMap'),
    shops: t('titleShops'),
    products: t('titleProducts'),
    reports: t('titleReports'),
    settings: t('titleSettings')
  };
  document.getElementById('header-title').textContent = titles[State.tab] || 'BREAD';
  document.getElementById('header-subtitle').textContent = formatDisplayDate(State.date);

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === State.tab);
  });
}

/* Offline / waiting-to-sync indicator in the header */
function syncPill() {
  const offline = !navigator.onLine;
  const n = Cloud.pendingCount();
  document.getElementById('offline-badge').hidden = !offline;
  const pill = document.getElementById('sync-pill');
  pill.hidden = !n;
  pill.textContent = `↑ ${n}`;
  pill.title = t('syncPending', { n });
}

/* ---------- View Router ---------- */
function render() {
  if (AuthView.visible()) return;
  syncLabels();
  Cloud.ensureDay(State.date);
  const container = document.getElementById('view-container');
  if (State.tab !== 'map') MapCtrl.destroyMain();

  if (State.tab === 'delivery') renderDeliveryView(container);
  else if (State.tab === 'map') renderMapView(container);
  else if (State.tab === 'shops') renderShopsView(container);
  else if (State.tab === 'products') renderProductsView(container);
  else if (State.tab === 'reports') renderReportsView(container);
  else if (State.tab === 'settings') renderSettingsView(container);
}

/* ==========================================================================
   1. TODAY'S DELIVERY VIEW
   ========================================================================== */
function renderDeliveryView(container) {
  const shops = Store.getShops();
  const dayMap = Store.getDayDeliveries(State.date);
  const summary = Store.getDaySummary(State.date);
  const q = State.searchQuery.trim().toLowerCase();

  const filtered = shops.filter((s) => {
    const isDone = Boolean(dayMap[s.id]);
    if (State.filter === 'done' && !isDone) return false;
    if (State.filter === 'pending' && isDone) return false;
    if (q) {
      const hay = `${s.name} ${s.area || ''} ${s.owner || ''} ${s.phone || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const shopCardsHtml = filtered.length
    ? filtered
        .map((shop, idx) => {
          const rec = dayMap[shop.id];
          const isDone = Boolean(rec);
          const tot = isDone ? Store.calcRecordTotals(rec) : null;
          const variance = isDone ? Store.calcVariance(rec) : null;
          const scheduledList = Store.getScheduledItemsForDate(shop, State.date);
          const scheduledTotal = scheduledList.reduce((sum, it) => sum + (Number(it.scheduledQty) || 0), 0);
          const hasLoc = shop.location && shop.location.lat != null;
          const dayShort = getDayLabel(getDayKeyFromISO(State.date), true);

          return `
            <article class="shop-card ${isDone ? 'done' : ''} ${variance && variance.hasVariance ? 'has-variance' : ''}">
              <div class="shop-card-head">
                <div class="shop-card-main" data-deliver-shop="${escapeHtml(shop.id)}">
                  <div class="shop-stop-row">
                    <span class="stop-num">${escapeHtml(shop.stopOrder || idx + 1)}</span>
                    <h3 class="shop-name">${escapeHtml(shop.name)}</h3>
                  </div>
                  <p class="shop-meta">
                    ${escapeHtml(shop.area || '')}${shop.area && shop.owner ? ' • ' : ''}${escapeHtml(shop.owner || '')}
                    ${!shop.area && !shop.owner ? `${scheduledList.length} items` : ''}
                  </p>
                </div>
                <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
                  <span class="status-badge ${isDone ? 'done' : 'pending'}">
                    ${isDone ? `✓ ${t('statusDone')}` : t('statusPending')}
                  </span>
                  ${
                    variance && variance.hasVariance
                      ? `<span class="var-badge ${variance.totalDiff > 0 ? 'more' : 'less'}">
                          ${variance.totalDiff > 0 ? `▲ +${variance.totalDiff}` : variance.totalDiff < 0 ? `▼ ${variance.totalDiff}` : `≠ ${variance.changedItems}`} ${t('varianceChanged')}
                        </span>`
                      : ''
                  }
                </div>
              </div>

              ${
                isDone
                  ? `<div class="shop-card-stats">
                      <span>${t('suppliedQty')}: <strong>${tot.deliveredQty}</strong></span>
                      <span class="stat-return">${t('returnedQty')}: <strong>${tot.returnQty}</strong></span>
                      <span class="stat-sale">${t('todayNetSale').split(' ')[0]}: <strong>${t('currency')} ${formatMoney(tot.netSale)}</strong></span>
                      ${rec.byName ? `<span>${t('deliveredBy')}: <strong>${escapeHtml(rec.byName)}</strong></span>` : ''}
                    </div>`
                  : `<div class="shop-card-stats">
                      <span>${dayShort} ${t('scheduledLabel')}: <strong>${scheduledTotal}</strong></span>
                      <span>${hasLoc ? `📍 ${t('statusHasLoc')}` : `⚠ ${t('statusNoLoc')}`}</span>
                    </div>`
              }

              <div class="shop-card-actions">
                <button type="button" class="btn ${isDone ? 'btn-soft' : 'btn-primary'} btn-sm btn-deliver" data-deliver-shop="${escapeHtml(shop.id)}">
                  <svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
                  ${isDone ? t('editDelivery') : t('deliverNow')}
                </button>
                ${
                  shop.phone
                    ? `<a href="tel:${escapeHtml(shop.phone)}" class="btn btn-secondary btn-sm" title="${t('callShop')}">
                        <svg viewBox="0 0 24 24"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.86.37 1.7.7 2.5a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.58-1.27a2 2 0 0 1 2.11-.45c.8.33 1.64.58 2.5.7A2 2 0 0 1 22 16.92z"/></svg>
                      </a>`
                    : ''
                }
                ${
                  hasLoc
                    ? `<a href="${navLinkFor(shop.location)}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm" title="${t('navigate')}">
                        <svg viewBox="0 0 24 24"><path d="M12 21s-7-5.6-7-11a7 7 0 1 1 14 0c0 5.4-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>
                        ${getLang() === 'si' ? 'මැප්' : 'Map'}
                      </a>`
                    : `<button type="button" class="btn btn-secondary btn-sm" data-pick-loc="${escapeHtml(shop.id)}">
                        <svg viewBox="0 0 24 24"><path d="M12 21s-7-5.6-7-11a7 7 0 1 1 14 0c0 5.4-7 11-7 11z"/><path d="M12 7v6M9 10h6"/></svg>
                        GPS
                      </button>`
                }
              </div>
            </article>
          `;
        })
        .join('')
    : `<div class="empty-state">
        <svg viewBox="0 0 24 24"><path d="M4 10h16v10H4zM2 10l2-6h16l2 6M9 20v-5h6v5"/></svg>
        <h3>${t('emptyShopsTitle')}</h3>
        ${Cloud.isAdmin() ? `<p>${t('emptyShopsDesc')}</p>
        <button type="button" class="btn btn-primary" id="empty-add-shop-btn">${t('addShop')}</button>` : ''}
      </div>`;

  container.innerHTML = `
    <div class="date-bar">
      <div class="date-control">
        <button type="button" class="date-step-btn" id="date-prev" aria-label="Previous day">
          <svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
        <input type="date" id="date-input" value="${State.date}" />
        <button type="button" class="date-step-btn" id="date-next" aria-label="Next day">
          <svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>
        </button>
      </div>
      ${Cloud.isAdmin() ? `<button type="button" class="btn btn-secondary btn-sm" id="quick-add-shop-btn">+ ${t('addShop')}</button>` : ''}
    </div>

    <section class="summary-hero" aria-label="${t('todayNetSale')}">
      <div class="hero-top">
        <div>
          <p class="hero-label">${t('todayNetSale')}</p>
          <p class="hero-amount">${t('currency')} ${formatMoney(summary.netSale)}</p>
        </div>
        <span class="hero-progress-pill">${summary.doneCount} / ${summary.totalShops} ${t('shopsDone')}</span>
      </div>
      <div class="hero-stats">
        <div>
          <div class="hero-stat-label">${t('suppliedQty')}</div>
          <div class="hero-stat-val">${summary.deliveredQty}</div>
        </div>
        <div>
          <div class="hero-stat-label">${t('returnedQty')}</div>
          <div class="hero-stat-val">${summary.returnQty}</div>
        </div>
        <div>
          <div class="hero-stat-label">${t('cashCollected')}</div>
          <div class="hero-stat-val">${t('currency')} ${formatMoney(summary.cashTotal)}</div>
        </div>
      </div>
    </section>

    <div class="toolbar">
      <div class="toolbar-row">
        <div class="search-box">
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input type="search" class="input" id="delivery-search" placeholder="${t('searchShop')}" value="${escapeHtml(State.searchQuery)}" />
        </div>
        <div class="filter-pills">
          <button type="button" class="filter-pill ${State.filter === 'all' ? 'active' : ''}" data-filter="all">${t('filterAll')}</button>
          <button type="button" class="filter-pill ${State.filter === 'pending' ? 'active' : ''}" data-filter="pending">${t('filterPending')}</button>
          <button type="button" class="filter-pill ${State.filter === 'done' ? 'active' : ''}" data-filter="done">${t('filterDone')}</button>
        </div>
      </div>
    </div>

    <div class="card-list grid-2">
      ${shopCardsHtml}
    </div>
  `;

  document.getElementById('date-prev').onclick = () => { State.date = shiftDate(State.date, -1); render(); };
  document.getElementById('date-next').onclick = () => { State.date = shiftDate(State.date, 1); render(); };
  document.getElementById('date-input').onchange = (e) => { if (e.target.value) { State.date = e.target.value; render(); } };
  const quickAdd = document.getElementById('quick-add-shop-btn');
  if (quickAdd) quickAdd.onclick = () => openShopModal(null);

  const emptyBtn = document.getElementById('empty-add-shop-btn');
  if (emptyBtn) emptyBtn.onclick = () => openShopModal(null);

  const searchEl = document.getElementById('delivery-search');
  searchEl.oninput = (e) => {
    State.searchQuery = e.target.value;
    const pos = e.target.selectionStart;
    renderDeliveryView(container);
    const nextSearch = document.getElementById('delivery-search');
    if (nextSearch) {
      nextSearch.focus();
      nextSearch.setSelectionRange(pos, pos);
    }
  };

  container.querySelectorAll('[data-filter]').forEach((btn) => {
    btn.onclick = () => { State.filter = btn.dataset.filter; renderDeliveryView(container); };
  });

  container.querySelectorAll('[data-deliver-shop]').forEach((el) => {
    el.onclick = () => openDeliveryModal(el.dataset.deliverShop);
  });

  container.querySelectorAll('[data-pick-loc]').forEach((el) => {
    el.onclick = () => openLocationPickerModal(el.dataset.pickLoc);
  });
}

/* ==========================================================================
   SHOP DELIVERY ENTRY MODAL (Core Morning Workflow)
   ========================================================================== */
function openDeliveryModal(shopId) {
  const shop = Store.getShop(shopId);
  if (!shop) return;

  const existing = Store.getDelivery(State.date, shopId);
  const allProducts = Store.getProducts();

  let items = [];
  if (existing && Array.isArray(existing.items)) {
    items = existing.items.map((it) => ({ ...it }));
  } else {
    // Auto-load shop's pre-saved order for TODAY'S day of the week (Mon-Sun)!
    items = Store.getScheduledItemsForDate(shop, State.date);
  }

  let cashReceived = existing ? (existing.cashReceived ?? '') : '';
  let note = existing ? (existing.note || '') : '';

  const buildItemsHtml = () => {
    if (!items.length) {
      return `<div class="empty-state" style="padding:20px;margin-bottom:10px;">
        <p style="margin:0;">${getLang() === 'si' ? 'මේ කඩේට කලින් සෙව් කරපු ඕඩරයක් නැහැ. පහත බොත්තමෙන් නිෂ්පාදන එක් කරන්න.' : 'No default items saved for this shop. Add a product below.'}</p>
      </div>`;
    }
    return items
      .map((it, idx) => {
        const netQty = (Number(it.deliveredQty) || 0) - (Number(it.returnQty) || 0);
        const lineNet = netQty * (Number(it.price) || 0);
        const hasSched = it.scheduledQty != null;
        const diff = hasSched ? (Number(it.deliveredQty) || 0) - (Number(it.scheduledQty) || 0) : 0;
        const cardVarClass = hasSched ? (diff > 0 ? 'is-more' : diff < 0 ? 'is-less' : '') : '';
        return `
          <div class="delivery-item-card ${cardVarClass}" id="delivery-card-${idx}" data-row="${idx}">
            <div class="delivery-item-top">
              <span class="delivery-item-name">${escapeHtml(it.name)}</span>
              <div class="delivery-item-price-wrap">
                <span>${t('currency')}</span>
                <input type="number" min="0" step="0.5" class="price-mini-input" data-field="price" data-idx="${idx}" value="${it.price}" aria-label="${t('priceLabel')}" />
                <button type="button" class="icon-btn" style="width:28px;height:28px;border:none;color:var(--text-soft);" data-remove-row="${idx}" title="${t('delete')}">
                  <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>
                </button>
              </div>
            </div>

            ${
              hasSched
                ? `<div class="scheduled-row">
                    <span>${t('scheduledLabel')}: <strong class="num">${it.scheduledQty}</strong></span>
                    <span id="line-var-${idx}">${renderVarianceBadge(it.deliveredQty, it.scheduledQty)}</span>
                  </div>`
                : ''
            }

            <div class="stepper-grid">
              <div class="stepper-box">
                <span class="stepper-label">${t('deliveredToday')}</span>
                <div class="stepper-controls">
                  <button type="button" class="step-btn" data-step="-1" data-field="deliveredQty" data-idx="${idx}">−</button>
                  <input type="number" min="0" class="step-input" data-field="deliveredQty" data-idx="${idx}" value="${it.deliveredQty}" />
                  <button type="button" class="step-btn" data-step="1" data-field="deliveredQty" data-idx="${idx}">+</button>
                </div>
              </div>

              <div class="stepper-box return-box">
                <span class="stepper-label">${t('returnedYesterday')}</span>
                <div class="stepper-controls">
                  <button type="button" class="step-btn" data-step="-1" data-field="returnQty" data-idx="${idx}">−</button>
                  <input type="number" min="0" class="step-input" data-field="returnQty" data-idx="${idx}" value="${it.returnQty}" />
                  <button type="button" class="step-btn" data-step="1" data-field="returnQty" data-idx="${idx}">+</button>
                </div>
              </div>
            </div>

            <div class="delivery-item-bottom">
              <span>${t('netQty')}: <strong class="num" id="line-qty-${idx}">${netQty}</strong></span>
              <span class="line-net-amount" id="line-net-${idx}">${t('currency')} ${formatMoney(lineNet)}</span>
            </div>
          </div>
        `;
      })
      .join('');
  };

  const hasLoc = shop.location && shop.location.lat != null;
  const availableToAdd = () => allProducts.filter((p) => !items.some((it) => it.productId === p.id));

  const renderModalContent = () => {
    const bodyHtml = `
      <div class="delivery-shop-bar">
        <div>
          <div style="font-size:12.5px;color:var(--text-muted);">${escapeHtml(shop.area || '')}${shop.notes ? ` • ${escapeHtml(shop.notes)}` : ''}</div>
        </div>
        <div class="delivery-shop-links">
          ${shop.phone ? `<a href="tel:${escapeHtml(shop.phone)}" class="btn btn-secondary btn-sm">${t('callShop')}</a>` : ''}
          ${hasLoc ? `<a href="${navLinkFor(shop.location)}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">${t('navigate')}</a>` : ''}
          <button type="button" class="btn btn-soft btn-sm" id="modal-save-gps-btn">${hasLoc ? t('updateGps') : t('saveGps')}</button>
        </div>
      </div>

      <div id="delivery-items-list">${buildItemsHtml()}</div>

      <div style="margin:10px 0 12px;display:flex;gap:8px;align-items:center;">
        <select class="select" id="extra-prod-select" style="flex:1;padding:9px 11px;">
          <option value="">${t('extraProduct')}</option>
          ${availableToAdd().map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${t('currency')} ${formatMoney(p.price)})</option>`).join('')}
        </select>
        <button type="button" class="btn btn-secondary btn-sm" id="add-extra-prod-btn">+</button>
      </div>

      <div class="cash-box">
        <div class="field" style="margin-bottom:8px;">
          <label for="cash-received-input">${t('cashReceivedLabel')}</label>
          <div style="display:flex;gap:8px;">
            <input type="number" min="0" step="1" class="input num" id="cash-received-input" placeholder="0" value="${escapeHtml(cashReceived)}" />
            <button type="button" class="btn btn-soft btn-sm" id="fill-full-cash-btn">${getLang() === 'si' ? 'සම්පූර්ණ' : 'Full'}</button>
          </div>
        </div>
        <div class="cash-balance-row">
          <span>${t('balanceLabel')}</span>
          <span id="modal-balance-label" class="num"></span>
        </div>
      </div>

      <div class="field" style="margin-top:12px;">
        <label for="delivery-note-input">${t('notes')}</label>
        <input type="text" class="input" id="delivery-note-input" value="${escapeHtml(note)}" placeholder="${getLang() === 'si' ? 'විශේෂ සටහන්...' : 'Optional note...'}" />
      </div>
    `;

    const footerHtml = `
      <div class="footer-total-row">
        <span>${t('shopNetBill')}</span>
        <span class="footer-total-amount" id="modal-net-total">${t('currency')} 0</span>
      </div>
      <div class="footer-btn-row">
        ${existing && Cloud.isAdmin() ? `<button type="button" class="btn btn-danger-soft" id="delete-delivery-btn">${t('delete')}</button>` : ''}
        <button type="button" class="btn btn-primary btn-block" id="save-delivery-btn">
          <svg viewBox="0 0 24 24"><path d="M5 13l4 4L19 7"/></svg>
          ${t('saveDelivery')}
        </button>
      </div>
    `;

    openModal({ title: `${shop.name}`, bodyHtml, footerHtml });
    updateTotalsUI();
    bindDeliveryModalEvents();
  };

  const updateTotalsUI = () => {
    let netSale = 0;
    items.forEach((it, idx) => {
      const d = Number(it.deliveredQty) || 0;
      const r = Number(it.returnQty) || 0;
      const p = Number(it.price) || 0;
      const lineQty = d - r;
      const lineNet = lineQty * p;
      netSale += lineNet;

      const qtyEl = document.getElementById(`line-qty-${idx}`);
      const netEl = document.getElementById(`line-net-${idx}`);
      if (qtyEl) qtyEl.textContent = lineQty;
      if (netEl) netEl.textContent = `${t('currency')} ${formatMoney(lineNet)}`;

      const varEl = document.getElementById(`line-var-${idx}`);
      const cardEl = document.getElementById(`delivery-card-${idx}`);
      if (varEl && it.scheduledQty != null) {
        varEl.innerHTML = renderVarianceBadge(d, it.scheduledQty);
      }
      if (cardEl && it.scheduledQty != null) {
        const diff = d - (Number(it.scheduledQty) || 0);
        cardEl.classList.toggle('is-more', diff > 0);
        cardEl.classList.toggle('is-less', diff < 0);
      }
    });

    const totalEl = document.getElementById('modal-net-total');
    if (totalEl) totalEl.textContent = `${t('currency')} ${formatMoney(netSale)}`;

    const balEl = document.getElementById('modal-balance-label');
    if (balEl) {
      const cash = Number(cashReceived) || 0;
      const bal = netSale - cash;
      if (Math.abs(bal) < 0.01 && netSale > 0) {
        balEl.textContent = t('paidFull');
        balEl.style.color = 'var(--success)';
      } else if (bal > 0) {
        balEl.textContent = `${t('creditDue')}: ${t('currency')} ${formatMoney(bal)}`;
        balEl.style.color = 'var(--danger)';
      } else if (bal < 0) {
        balEl.textContent = `${t('currency')} ${formatMoney(Math.abs(bal))} (+)`;
        balEl.style.color = 'var(--info)';
      } else {
        balEl.textContent = `${t('currency')} 0`;
        balEl.style.color = 'var(--text-muted)';
      }
    }
  };

  const bindDeliveryModalEvents = () => {
    const body = document.getElementById('modal-body');

    body.querySelectorAll('[data-step]').forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.idx);
        const field = btn.dataset.field;
        const delta = Number(btn.dataset.step);
        const next = Math.max(0, (Number(items[idx][field]) || 0) + delta);
        items[idx][field] = next;
        const inp = body.querySelector(`input[data-field="${field}"][data-idx="${idx}"]`);
        if (inp) inp.value = next;
        updateTotalsUI();
      };
    });

    body.querySelectorAll('input[data-field]').forEach((inp) => {
      inp.oninput = () => {
        const idx = Number(inp.dataset.idx);
        const field = inp.dataset.field;
        items[idx][field] = Math.max(0, Number(inp.value) || 0);
        updateTotalsUI();
      };
    });

    body.querySelectorAll('[data-remove-row]').forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.removeRow);
        items.splice(idx, 1);
        renderModalContent();
      };
    });

    document.getElementById('add-extra-prod-btn').onclick = () => {
      const sel = document.getElementById('extra-prod-select');
      const prod = Store.getProduct(sel.value);
      if (!prod) return;
      items.push({
        productId: prod.id,
        name: prod.name,
        price: Number(prod.price) || 0,
        deliveredQty: 1,
        returnQty: 0
      });
      renderModalContent();
    };

    const cashInp = document.getElementById('cash-received-input');
    cashInp.oninput = () => {
      cashReceived = cashInp.value;
      updateTotalsUI();
    };

    document.getElementById('fill-full-cash-btn').onclick = () => {
      const tot = Store.calcRecordTotals({ items });
      cashReceived = String(tot.netSale);
      cashInp.value = cashReceived;
      updateTotalsUI();
    };

    document.getElementById('delivery-note-input').oninput = (e) => {
      note = e.target.value;
    };

    document.getElementById('modal-save-gps-btn').onclick = () => {
      closeModal();
      openLocationPickerModal(shop.id, () => openDeliveryModal(shop.id));
    };

    document.getElementById('save-delivery-btn').onclick = () => {
      Store.saveDelivery(State.date, shop.id, {
        items,
        cashReceived: Number(cashReceived) || 0,
        note: note.trim()
      });
      closeModal();
      toast(t('savedMsg'));
      render();
    };

    const delBtn = document.getElementById('delete-delivery-btn');
    if (delBtn) {
      delBtn.onclick = () => {
        Store.deleteDelivery(State.date, shop.id);
        closeModal();
        toast(t('deletedMsg'));
        render();
      };
    }
  };

  renderModalContent();
}

/* ==========================================================================
   2. MAP VIEW
   ========================================================================== */
function renderMapView(container) {
  const shops = Store.getShops();
  const dayMap = Store.getDayDeliveries(State.date);
  const missingLoc = shops.filter((s) => !s.location || s.location.lat == null);

  container.innerHTML = `
    <div class="map-card">
      <div class="map-wrap">
        <div class="map-canvas" id="shops-main-map"></div>
        <button type="button" class="map-locate" id="map-locate" title="${t('myLocation')}" aria-label="${t('myLocation')}">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>
        </button>
      </div>
      <div class="map-legend">
        <span><i class="legend-dot" style="background:#2A6F4E;"></i>${t('legendDone')}</span>
        <span><i class="legend-dot" style="background:#C86D1F;"></i>${t('legendPending')}</span>
        <span style="margin-left:auto;">${shops.length - missingLoc.length} / ${shops.length} GPS</span>
      </div>
    </div>

    <div class="table-card">
      <div class="table-card-head">${t('secMap')}</div>
      <div class="offline-map-panel" id="offline-map-panel"></div>
    </div>

    ${
      missingLoc.length
        ? `<div class="section-header">
            <h2 class="section-title">${t('noLocationShops')} (${missingLoc.length})</h2>
          </div>
          <div class="card-list">
            ${missingLoc
              .map(
                (s) => `
                <div class="product-card">
                  <div class="product-info">
                    <h3 class="product-title">${escapeHtml(s.name)}</h3>
                    <p class="product-sub">${escapeHtml(s.area || s.owner || '')}</p>
                  </div>
                  <button type="button" class="btn btn-primary btn-sm" data-pick-loc="${escapeHtml(s.id)}">
                    <svg viewBox="0 0 24 24"><path d="M12 21s-7-5.6-7-11a7 7 0 1 1 14 0c0 5.4-7 11-7 11z"/><path d="M12 7v6M9 10h6"/></svg>
                    ${t('saveGps')}
                  </button>
                </div>`
              )
              .join('')}
          </div>`
        : ''
    }
  `;

  MapCtrl.renderShopsMap('shops-main-map', shops, dayMap, (shopId) => openDeliveryModal(shopId));
  document.getElementById('map-locate').onclick = (e) => MapCtrl.toggleLocate(e.currentTarget);
  renderOfflineMapPanel(document.getElementById('offline-map-panel'));

  container.querySelectorAll('[data-pick-loc]').forEach((btn) => {
    btn.onclick = () => openLocationPickerModal(btn.dataset.pickLoc);
  });
}

/* ==========================================================================
   GPS LOCATION PICKER MODAL
   ========================================================================== */
function openLocationPickerModal(shopId, afterClose = null) {
  const shop = Store.getShop(shopId);
  if (!shop) return;

  let pickedLat = shop.location ? shop.location.lat : null;
  let pickedLng = shop.location ? shop.location.lng : null;
  let pickedAcc = shop.location ? shop.location.accuracy || null : null;

  const bodyHtml = `
    <p style="margin:0 0 10px;font-size:13px;color:var(--text-muted);">${t('gpsHint')}</p>
    <button type="button" class="btn btn-primary btn-block" id="btn-get-gps" style="padding:13px 16px;font-size:14.5px;">
      <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>
      ${t('useCurrentGps')}
    </button>
    <div id="gps-status" style="margin-top:10px;font-size:12.5px;color:var(--text-muted);text-align:center;min-height:22px;">
      ${
        pickedLat != null
          ? `📍 ${pickedLat.toFixed(6)}, ${pickedLng.toFixed(6)}${pickedAcc ? ` <span class="gps-accuracy-pill">±${pickedAcc}m</span>` : ''}`
          : ''
      }
    </div>
    <div class="picker-map-canvas" id="picker-map-el"></div>
  `;

  const footerHtml = `
    <div class="footer-btn-row">
      <button type="button" class="btn btn-secondary" id="picker-cancel">${t('cancel')}</button>
      <button type="button" class="btn btn-success btn-block" id="picker-save" ${pickedLat == null ? 'disabled' : ''}>
        ${t('saveLocation')}
      </button>
    </div>
  `;

  openModal({
    title: `${t('locationPickerTitle')} — ${shop.name}`,
    bodyHtml,
    footerHtml,
    onClose: afterClose
  });

  const updateCoordsUI = (lat, lng, acc = null) => {
    pickedLat = lat;
    pickedLng = lng;
    if (acc != null) pickedAcc = Math.round(acc);
    const status = document.getElementById('gps-status');
    const saveBtn = document.getElementById('picker-save');
    if (status) {
      status.innerHTML = `📍 ${lat.toFixed(6)}, ${lng.toFixed(6)}${pickedAcc ? ` <span class="gps-accuracy-pill">${t('gpsAccuracy')} ±${pickedAcc}m</span>` : ''}`;
    }
    if (saveBtn) saveBtn.disabled = false;
  };

  MapCtrl.initPickerMap('picker-map-el', pickedLat, pickedLng, (lat, lng) => updateCoordsUI(lat, lng, null));

  document.getElementById('btn-get-gps').onclick = () => {
    const status = document.getElementById('gps-status');
    const gpsBtn = document.getElementById('btn-get-gps');

    if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      status.innerHTML = `<span style="color:var(--danger);font-weight:600;">${
        getLang() === 'si'
          ? 'GPS වැඩ කරන්නේ HTTPS ලින්ක් එකකින් පමණයි. GitHub Pages (https://...) ලින්ක් එකෙන් ඇප් එක විවෘත කරන්න.'
          : 'GPS requires HTTPS. Open the app using your GitHub Pages HTTPS URL.'
      }</span>`;
      return;
    }

    if (!navigator.geolocation) {
      status.innerHTML = `<span style="color:var(--danger);">${t('gpsError')}</span>`;
      return;
    }

    const onSuccess = (pos) => {
      const { latitude, longitude, accuracy } = pos.coords;
      updateCoordsUI(latitude, longitude, accuracy);
      MapCtrl.movePickerPin(latitude, longitude);
      // Save current live GPS location directly right when standing at the shop!
      Store.updateShopLocation(shop.id, latitude, longitude, accuracy);
      gpsBtn.disabled = false;
      toast(`${t('gpsSaved')} (±${Math.round(accuracy)}m)`);
      closeModal();
      render();
    };

    const isStandalonePWA =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;

    const showGpsError = (err) => {
      gpsBtn.disabled = false;
      const isSi = getLang() === 'si';
      const codeInfo = err ? ` [code ${err.code}${err.message ? `: ${escapeHtml(err.message)}` : ''}]` : '';
      if (err && err.code === 1) {
        status.innerHTML = `<div style="color:var(--danger);background:var(--danger-soft);padding:10px 12px;border-radius:10px;text-align:left;line-height:1.5;font-size:12px;">
          <strong>${isSi ? 'Location Permission අවහිර කර ඇත.' : 'Location Permission Denied.'}</strong>${codeInfo}<br/>
          ${
            isSi
              ? `iPhone ${isStandalonePWA ? '<b>Home Screen PWA</b> එකේ ' : 'එකේ '}Location enable කරන්න:<br/>
                 1. <b>Settings → Privacy &amp; Security → Location Services → ON</b><br/>
                 2. <b>Safari Websites → While Using the App</b> (+ <b>Precise Location: ON</b>)<br/>
                 3. ${isStandalonePWA ? 'Safari එකෙන් ලින්ක් එක විවෘත කරල Allow දී, ආයෙ PWA එක open කරන්න.' : 'මේ පිටුව Refresh කරල නැවත ඔබන්න.'}`
              : `Enable location on iPhone:<br/>
                 1. <b>Settings → Privacy &amp; Security → Location Services → ON</b><br/>
                 2. <b>Safari Websites → While Using the App</b> (+ <b>Precise Location: ON</b>)<br/>
                 3. ${isStandalonePWA ? 'Open this link in Safari once and tap Allow, then reopen the PWA.' : 'Refresh and try again.'}`
          }
        </div>`;
      } else if (err && err.code === 3) {
        status.innerHTML = `<span style="color:var(--danger);font-size:12px;">${
          isSi
            ? `GPS සංඥා ලබාගැනීමට කාලය ඉකුත් වුණා.${codeInfo} එළියට ගිහින් නැවත උත්සාහ කරන්න (හෝ මැප් එකේ ටච් කරන්න).`
            : `GPS timed out.${codeInfo} Step outside and retry, or tap the map.`
        }</span>`;
      } else {
        status.innerHTML = `<span style="color:var(--danger);font-size:12px;">${t('gpsError')}${codeInfo}</span>`;
      }
    };

    gpsBtn.disabled = true;
    status.textContent = t('gettingGps');

    let settled = false;
    const finishSuccess = (pos) => {
      if (settled) return;
      settled = true;
      onSuccess(pos);
    };

    const tryWatchFallback = (lastErr) => {
      if (settled) return;
      status.textContent = getLang() === 'si' ? 'නැවත GPS උත්සාහ කරමින්...' : 'Retrying GPS...';
      let watchId = null;
      const timer = setTimeout(() => {
        if (watchId != null) navigator.geolocation.clearWatch(watchId);
        if (!settled) {
          settled = true;
          showGpsError(lastErr || { code: 3, message: 'Timeout' });
        }
      }, 14000);

      try {
        watchId = navigator.geolocation.watchPosition(
          (pos) => {
            clearTimeout(timer);
            if (watchId != null) navigator.geolocation.clearWatch(watchId);
            finishSuccess(pos);
          },
          (err2) => {
            clearTimeout(timer);
            if (watchId != null) navigator.geolocation.clearWatch(watchId);
            if (!settled) {
              settled = true;
              showGpsError(err2);
            }
          },
          { enableHighAccuracy: false, maximumAge: 60000, timeout: 12000 }
        );
      } catch (e) {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          showGpsError(lastErr || { code: 2, message: e.message });
        }
      }
    };

    navigator.geolocation.getCurrentPosition(
      finishSuccess,
      (err) => {
        // On iPhone standalone PWAs, getCurrentPosition can return code 2/3 indoors; retry via watchPosition
        if (err && (err.code === 2 || err.code === 3)) {
          tryWatchFallback(err);
        } else {
          settled = true;
          showGpsError(err);
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 10000 }
    );
  };

  document.getElementById('picker-cancel').onclick = () => closeModal();
  document.getElementById('picker-save').onclick = () => {
    if (pickedLat == null || pickedLng == null) return;
    Store.updateShopLocation(shop.id, pickedLat, pickedLng, pickedAcc);
    toast(t('gpsSaved'));
    closeModal();
    render();
  };
}

/* ==========================================================================
   3. SHOPS MANAGEMENT VIEW
   ========================================================================== */
function renderShopsView(container) {
  const canEdit = Cloud.isAdmin();
  const shops = Store.getShops();

  container.innerHTML = `
    <div class="section-header">
      <h2 class="section-title">${t('titleShops')} (${shops.length})</h2>
      ${canEdit ? `<button type="button" class="btn btn-primary btn-sm" id="add-shop-btn">+ ${t('addShop')}</button>` : ''}
    </div>

    ${
      shops.length
        ? `<div class="card-list grid-2">
            ${shops
              .map((s, idx) => {
                const hasLoc = s.location && s.location.lat != null;
                const orderCount = (s.defaultItems || []).length;
                return `
                  <article class="shop-card">
                    <div class="shop-card-head">
                      <div class="shop-card-main" ${canEdit ? `data-edit-shop="${escapeHtml(s.id)}"` : ''}>
                        <div class="shop-stop-row">
                          <span class="stop-num">${escapeHtml(s.stopOrder || idx + 1)}</span>
                          <h3 class="shop-name">${escapeHtml(s.name)}</h3>
                        </div>
                        <p class="shop-meta">
                          ${escapeHtml(s.area || '')}${s.phone ? ` • ${escapeHtml(s.phone)}` : ''}
                        </p>
                      </div>
                      <span class="status-badge ${hasLoc ? 'done' : 'warn'}">
                        ${hasLoc ? t('statusHasLoc') : t('statusNoLoc')}
                      </span>
                    </div>

                    <div class="shop-card-stats">
                      <span>${getLang() === 'si' ? 'සෙව් කළ ඕඩරය' : 'Default items'}: <strong>${orderCount}</strong></span>
                      ${hasLoc ? `<span class="coord-chip">${s.location.lat.toFixed(4)}, ${s.location.lng.toFixed(4)}</span>` : ''}
                    </div>

                    <div class="shop-card-actions">
                      ${canEdit ? `<button type="button" class="btn btn-secondary btn-sm" data-edit-shop="${escapeHtml(s.id)}">${t('edit')}</button>` : ''}
                      <button type="button" class="btn btn-soft btn-sm" data-pick-loc="${escapeHtml(s.id)}">${hasLoc ? t('updateGps') : t('saveGps')}</button>
                      ${
                        hasLoc
                          ? `<a href="${navLinkFor(s.location)}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">${t('navigate')}</a>`
                          : ''
                      }
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>`
        : `<div class="empty-state">
            <svg viewBox="0 0 24 24"><path d="M4 10h16v10H4zM2 10l2-6h16l2 6M9 20v-5h6v5"/></svg>
            <h3>${t('emptyShopsTitle')}</h3>
            ${canEdit ? `<p>${t('emptyShopsDesc')}</p>
            <button type="button" class="btn btn-primary" id="empty-shop-btn">${t('addShop')}</button>` : ''}
          </div>`
    }
  `;

  const addBtn = document.getElementById('add-shop-btn');
  if (addBtn) addBtn.onclick = () => openShopModal(null);
  const eb = document.getElementById('empty-shop-btn');
  if (eb) eb.onclick = () => openShopModal(null);

  container.querySelectorAll('[data-edit-shop]').forEach((el) => {
    el.onclick = () => openShopModal(el.dataset.editShop);
  });
  container.querySelectorAll('[data-pick-loc]').forEach((el) => {
    el.onclick = () => openLocationPickerModal(el.dataset.pickLoc);
  });
}

function openShopModal(shopId) {
  const existing = shopId ? Store.getShop(shopId) : null;
  const products = Store.getProducts();
  let activeDay = getDayKeyFromISO(State.date);

  let defaultItems = existing && Array.isArray(existing.defaultItems)
    ? existing.defaultItems.map((it) => ({
        productId: it.productId,
        price: Number(it.price) || 0,
        qty: Number(it.qty) || 0,
        weeklyQty: it.weeklyQty
          ? { ...fillWeekly(it.qty), ...it.weeklyQty }
          : fillWeekly(it.qty)
      }))
    : [];

  const buildDayTabs = () => `
    <div class="day-tabs" id="shop-day-tabs">
      ${DAY_KEYS.map(
        (dk) => `<button type="button" class="day-tab ${dk === activeDay ? 'active' : ''}" data-day-tab="${dk}">${getDayLabel(dk, true)}</button>`
      ).join('')}
    </div>
    <div class="day-tab-actions">
      <span class="day-tab-current" id="active-day-label">${getDayLabel(activeDay, false)}</span>
      <button type="button" class="btn btn-soft btn-sm" id="copy-all-days-btn">${t('copyAllDays')}</button>
    </div>
  `;

  const buildOrderRows = () => {
    if (!products.length) {
      return `<p style="font-size:12.5px;color:var(--text-muted);margin:0;">${t('emptyProductsDesc')}</p>`;
    }
    return `
      <div class="default-order-head">
        <span>${t('navProducts')}</span>
        <span>${getDayLabel(activeDay, true)} ${t('qtyLabel')}</span>
        <span>${t('priceLabel')}</span>
        <span></span>
      </div>
      ${defaultItems
        .map(
          (row, idx) => `
          <div class="default-order-row" data-di-row="${idx}">
            <select class="select" data-di-field="productId" data-di-idx="${idx}" style="padding:7px 8px;font-size:13px;">
              ${products.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === row.productId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
            </select>
            <input type="number" min="0" class="input num" data-di-field="dayQty" data-di-idx="${idx}" value="${row.weeklyQty[activeDay] ?? 0}" />
            <input type="number" min="0" step="0.5" class="input num" data-di-field="price" data-di-idx="${idx}" value="${row.price}" />
            <button type="button" class="icon-btn" style="width:30px;height:30px;border:none;color:var(--danger);" data-di-remove="${idx}">×</button>
          </div>
        `
        )
        .join('')}
    `;
  };

  const bodyHtml = `
    <div class="field">
      <label for="shop-name-input">${t('shopName')} *</label>
      <input type="text" class="input" id="shop-name-input" value="${escapeHtml(existing ? existing.name : '')}" required />
    </div>
    <div class="form-row-2">
      <div class="field">
        <label for="shop-owner-input">${t('ownerName')}</label>
        <input type="text" class="input" id="shop-owner-input" value="${escapeHtml(existing ? existing.owner || '' : '')}" />
      </div>
      <div class="field">
        <label for="shop-phone-input">${t('phone')}</label>
        <input type="tel" class="input num" id="shop-phone-input" value="${escapeHtml(existing ? existing.phone || '' : '')}" placeholder="077..." />
      </div>
    </div>
    <div class="form-row-2">
      <div class="field">
        <label for="shop-area-input">${t('area')}</label>
        <input type="text" class="input" id="shop-area-input" value="${escapeHtml(existing ? existing.area || '' : '')}" />
      </div>
      <div class="field">
        <label for="shop-order-input">${t('stopOrder')}</label>
        <input type="number" min="1" class="input num" id="shop-order-input" value="${escapeHtml(existing ? existing.stopOrder || '' : '')}" placeholder="1" />
      </div>
    </div>
    <div class="field">
      <label for="shop-notes-input">${t('notes')}</label>
      <input type="text" class="input" id="shop-notes-input" value="${escapeHtml(existing ? existing.notes || '' : '')}" />
    </div>

    <div class="default-order-box">
      <div style="font-weight:700;font-size:13.5px;margin-bottom:3px;">${t('defaultOrderTitle')}</div>
      <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">${t('defaultOrderHint')}</div>
      <div id="di-day-tabs-wrap">${buildDayTabs()}</div>
      <div id="di-rows-container">${buildOrderRows()}</div>
      ${
        products.length
          ? `<button type="button" class="btn btn-soft btn-sm" id="di-add-btn" style="margin-top:10px;">${t('addDefaultItem')}</button>`
          : ''
      }
    </div>
  `;

  const footerHtml = `
    <div class="footer-btn-row">
      ${existing ? `<button type="button" class="btn btn-danger-soft" id="shop-delete-btn">${t('delete')}</button>` : ''}
      <button type="button" class="btn btn-primary btn-block" id="shop-save-btn">${t('save')}</button>
    </div>
  `;

  openModal({
    title: existing ? t('editShop') : t('addShop'),
    bodyHtml,
    footerHtml
  });

  const refreshDayUI = () => {
    document.getElementById('di-day-tabs-wrap').innerHTML = buildDayTabs();
    document.getElementById('di-rows-container').innerHTML = buildOrderRows();
    bindDayTabs();
    bindDefaultRows();
  };

  const bindDayTabs = () => {
    document.querySelectorAll('[data-day-tab]').forEach((btn) => {
      btn.onclick = () => {
        activeDay = btn.dataset.dayTab;
        refreshDayUI();
      };
    });
    const copyBtn = document.getElementById('copy-all-days-btn');
    if (copyBtn) {
      copyBtn.onclick = () => {
        defaultItems.forEach((it) => {
          const val = Math.max(0, Number(it.weeklyQty[activeDay]) || 0);
          it.weeklyQty = fillWeekly(val);
          it.qty = val;
        });
        toast(t('copiedAllDays'));
      };
    }
  };

  const bindDefaultRows = () => {
    const wrap = document.getElementById('di-rows-container');
    wrap.querySelectorAll('[data-di-field]').forEach((el) => {
      el.onchange = el.oninput = () => {
        const idx = Number(el.dataset.diIdx);
        const field = el.dataset.diField;
        if (field === 'productId') {
          defaultItems[idx].productId = el.value;
          const p = Store.getProduct(el.value);
          if (p) {
            defaultItems[idx].price = p.price;
            wrap.innerHTML = buildOrderRows();
            bindDefaultRows();
          }
        } else if (field === 'dayQty') {
          const val = Math.max(0, Number(el.value) || 0);
          defaultItems[idx].weeklyQty[activeDay] = val;
          defaultItems[idx].qty = val;
        } else {
          defaultItems[idx][field] = Math.max(0, Number(el.value) || 0);
        }
      };
    });
    wrap.querySelectorAll('[data-di-remove]').forEach((btn) => {
      btn.onclick = () => {
        defaultItems.splice(Number(btn.dataset.diRemove), 1);
        wrap.innerHTML = buildOrderRows();
        bindDefaultRows();
      };
    });
  };
  bindDayTabs();
  bindDefaultRows();

  const addDiBtn = document.getElementById('di-add-btn');
  if (addDiBtn) {
    addDiBtn.onclick = () => {
      const nextProd = products.find((p) => !defaultItems.some((d) => d.productId === p.id)) || products[0];
      if (!nextProd) return;
      defaultItems.push({
        productId: nextProd.id,
        qty: 10,
        price: Number(nextProd.price) || 0,
        weeklyQty: fillWeekly(10)
      });
      document.getElementById('di-rows-container').innerHTML = buildOrderRows();
      bindDefaultRows();
    };
  }

  document.getElementById('shop-save-btn').onclick = () => {
    const name = document.getElementById('shop-name-input').value.trim();
    if (!name) {
      document.getElementById('shop-name-input').focus();
      return;
    }
    Store.upsertShop({
      id: existing ? existing.id : undefined,
      name,
      owner: document.getElementById('shop-owner-input').value.trim(),
      phone: document.getElementById('shop-phone-input').value.trim(),
      area: document.getElementById('shop-area-input').value.trim(),
      stopOrder: Number(document.getElementById('shop-order-input').value) || undefined,
      notes: document.getElementById('shop-notes-input').value.trim(),
      defaultItems
    });
    closeModal();
    toast(t('savedMsg'));
    render();
  };

  const delBtn = document.getElementById('shop-delete-btn');
  if (delBtn) {
    delBtn.onclick = () => {
      if (!confirm(t('confirmDeleteShop'))) return;
      Store.deleteShop(existing.id);
      closeModal();
      toast(t('deletedMsg'));
      render();
    };
  }
}

/* ==========================================================================
   4. PRODUCTS MANAGEMENT VIEW
   ========================================================================== */
function renderProductsView(container) {
  const canEdit = Cloud.isAdmin();
  const products = Store.getProducts();

  container.innerHTML = `
    <div class="section-header">
      <h2 class="section-title">${t('titleProducts')} (${products.length})</h2>
      ${canEdit ? `<button type="button" class="btn btn-primary btn-sm" id="add-prod-btn">+ ${t('addProduct')}</button>` : ''}
    </div>

    ${
      products.length
        ? `<div class="card-list grid-2">
            ${products
              .map(
                (p) => `
                <article class="product-card">
                  <div class="product-info">
                    <h3 class="product-title">${escapeHtml(p.name)}</h3>
                    <p class="product-sub">${escapeHtml(p.unit || '')}</p>
                  </div>
                  <div class="product-price">${t('currency')} ${formatMoney(p.price)}</div>
                  ${canEdit ? `<div class="product-actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-edit-prod="${escapeHtml(p.id)}">${t('edit')}</button>
                  </div>` : ''}
                </article>`
              )
              .join('')}
          </div>`
        : `<div class="empty-state">
            <svg viewBox="0 0 24 24"><path d="M5 13c0-4 3-7 7-7s7 3 7 7v5H5v-5zM4 18h16"/></svg>
            <h3>${t('emptyProductsTitle')}</h3>
            ${canEdit ? `<p>${t('emptyProductsDesc')}</p>
            <button type="button" class="btn btn-primary" id="empty-prod-btn">${t('addProduct')}</button>` : ''}
          </div>`
    }
  `;

  const addBtn = document.getElementById('add-prod-btn');
  if (addBtn) addBtn.onclick = () => openProductModal(null);
  const eb = document.getElementById('empty-prod-btn');
  if (eb) eb.onclick = () => openProductModal(null);

  container.querySelectorAll('[data-edit-prod]').forEach((btn) => {
    btn.onclick = () => openProductModal(btn.dataset.editProd);
  });
}

function openProductModal(prodId) {
  const existing = prodId ? Store.getProduct(prodId) : null;

  const bodyHtml = `
    <div class="field">
      <label for="prod-name-input">${t('productName')} *</label>
      <input type="text" class="input" id="prod-name-input" value="${escapeHtml(existing ? existing.name : '')}" placeholder="${getLang() === 'si' ? 'උදා: රෝස් පාන්' : 'e.g. Roast Bread'}" />
    </div>
    <div class="form-row-2">
      <div class="field">
        <label for="prod-price-input">${t('unitPrice')} *</label>
        <input type="number" min="0" step="0.5" class="input num" id="prod-price-input" value="${escapeHtml(existing ? existing.price : '')}" placeholder="110" />
      </div>
      <div class="field">
        <label for="prod-unit-input">${t('unitLabel')}</label>
        <input type="text" class="input" id="prod-unit-input" value="${escapeHtml(existing ? existing.unit || '' : (getLang() === 'si' ? 'ගෙඩිය' : 'Piece'))}" />
      </div>
    </div>
  `;

  const footerHtml = `
    <div class="footer-btn-row">
      ${existing ? `<button type="button" class="btn btn-danger-soft" id="prod-delete-btn">${t('delete')}</button>` : ''}
      <button type="button" class="btn btn-primary btn-block" id="prod-save-btn">${t('save')}</button>
    </div>
  `;

  openModal({
    title: existing ? t('editProduct') : t('addProduct'),
    bodyHtml,
    footerHtml
  });

  document.getElementById('prod-save-btn').onclick = () => {
    const name = document.getElementById('prod-name-input').value.trim();
    const price = Number(document.getElementById('prod-price-input').value);
    if (!name || isNaN(price)) {
      document.getElementById('prod-name-input').focus();
      return;
    }
    Store.upsertProduct({
      id: existing ? existing.id : undefined,
      name,
      price,
      unit: document.getElementById('prod-unit-input').value.trim()
    });
    closeModal();
    toast(t('savedMsg'));
    render();
  };

  const delBtn = document.getElementById('prod-delete-btn');
  if (delBtn) {
    delBtn.onclick = () => {
      if (!confirm(t('confirmDeleteProduct'))) return;
      Store.deleteProduct(existing.id);
      closeModal();
      toast(t('deletedMsg'));
      render();
    };
  }
}

/* ==========================================================================
   5. REPORTS VIEW
   ========================================================================== */
function renderReportsView(container) {
  const summary = Store.getDaySummary(State.date);
  const shops = Store.getShops();
  const dayMap = Store.getDayDeliveries(State.date);

  const shopRows = shops
    .filter((s) => Boolean(dayMap[s.id]))
    .map((s) => {
      const rec = dayMap[s.id];
      const tot = Store.calcRecordTotals(rec);
      const variance = Store.calcVariance(rec);
      const varChip = variance.hasVariance
        ? ` <span class="var-badge ${variance.totalDiff > 0 ? 'more' : 'less'}">${variance.totalDiff > 0 ? `▲ +${variance.totalDiff}` : variance.totalDiff < 0 ? `▼ ${variance.totalDiff}` : `≠ ${variance.changedItems}`}</span>`
        : '';
      return `
        <tr>
          <td><strong>${escapeHtml(s.name)}</strong>${varChip}${rec.byName ? `<div class="cell-sub">${escapeHtml(rec.byName)}</div>` : ''}</td>
          <td class="text-right">${tot.deliveredQty}</td>
          <td class="text-right" style="color:var(--danger);">${tot.returnQty}</td>
          <td class="text-right" style="color:var(--success);font-weight:700;">${formatMoney(tot.netSale)}</td>
          <td class="text-right">${formatMoney(tot.cash)}</td>
        </tr>`;
    })
    .join('');

  const prodRows = summary.products
    .map(
      (p) => `
      <tr>
        <td><strong>${escapeHtml(p.name)}</strong></td>
        <td class="text-right">${p.deliveredQty}</td>
        <td class="text-right" style="color:var(--danger);">${p.returnQty}</td>
        <td class="text-right">${p.netQty}</td>
        <td class="text-right" style="color:var(--success);font-weight:700;">${formatMoney(p.netSale)}</td>
      </tr>`
    )
    .join('');

  container.innerHTML = `
    <div class="date-bar">
      <div class="date-control">
        <button type="button" class="date-step-btn" id="rep-date-prev">
          <svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
        <input type="date" id="rep-date-input" value="${State.date}" />
        <button type="button" class="date-step-btn" id="rep-date-next">
          <svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>
        </button>
      </div>
      <div class="backup-actions">
        <button type="button" class="btn btn-success btn-sm" id="btn-share-wa">${t('shareWhatsApp')}</button>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-export-csv">${t('exportCsv')}</button>
      </div>
    </div>

    <div class="report-grid">
      <div class="kpi-card">
        <div class="kpi-label">${t('todayNetSale')}</div>
        <div class="kpi-value success">${t('currency')} ${formatMoney(summary.netSale)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${t('suppliedQty')}</div>
        <div class="kpi-value accent">${summary.deliveredQty}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${t('returnedQty')}</div>
        <div class="kpi-value danger">${summary.returnQty}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${t('cashCollected')}</div>
        <div class="kpi-value">${t('currency')} ${formatMoney(summary.cashTotal)}</div>
      </div>
    </div>

    ${
      summary.doneCount === 0
        ? `<div class="empty-state" style="margin-bottom:16px;"><p style="margin:0;">${t('emptyReports')}</p></div>`
        : `
          <div class="table-card">
            <div class="table-card-head">${t('productSummaryTitle')}</div>
            <div class="table-scroll">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>${t('navProducts')}</th>
                    <th class="text-right">${t('suppliedQty')}</th>
                    <th class="text-right">${t('returnedQty')}</th>
                    <th class="text-right">${t('netQty')}</th>
                    <th class="text-right">${t('currency')}</th>
                  </tr>
                </thead>
                <tbody>${prodRows}</tbody>
              </table>
            </div>
          </div>

          <div class="table-card">
            <div class="table-card-head">${t('shopBreakdownTitle')}</div>
            <div class="table-scroll">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>${t('navShops')}</th>
                    <th class="text-right">${t('suppliedQty')}</th>
                    <th class="text-right">${t('returnedQty')}</th>
                    <th class="text-right">${t('currency')}</th>
                    <th class="text-right">${t('cashCollected')}</th>
                  </tr>
                </thead>
                <tbody>${shopRows}</tbody>
              </table>
            </div>
          </div>
        `
    }
  `;

  document.getElementById('rep-date-prev').onclick = () => { State.date = shiftDate(State.date, -1); render(); };
  document.getElementById('rep-date-next').onclick = () => { State.date = shiftDate(State.date, 1); render(); };
  document.getElementById('rep-date-input').onchange = (e) => { if (e.target.value) { State.date = e.target.value; render(); } };

  document.getElementById('btn-share-wa').onclick = () => {
    const text = Store.buildWhatsAppSummary(State.date);
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };

  document.getElementById('btn-export-csv').onclick = () => {
    const csv = Store.buildCSV(State.date);
    downloadFile(`bread-delivery-${State.date}.csv`, csv, 'text/csv;charset=utf-8;');
  };
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/* ---------- Boot & Event Wiring ---------- */
function openEmptyCloudModal() {
  const local = readJSON(STORE_KEY); // what this phone had before the database was connected
  if (!local || !Array.isArray(local.shops) || !(local.shops.length || local.products.length)) return;
  openModal({
    title: t('uploadTitle'),
    bodyHtml: `<p style="margin:0 0 10px;">${t('uploadDesc', { s: local.shops.length, p: local.products.length })}</p>
      <p style="margin:0;color:var(--text-muted);font-size:13px;">${local.shops.slice(0, 12).map((s) => escapeHtml(s.name)).join(', ')}${local.shops.length > 12 ? '…' : ''}</p>`,
    footerHtml: `<div class="footer-btn-row">
      <button type="button" class="btn btn-secondary" id="upload-no">${t('uploadNo')}</button>
      <button type="button" class="btn btn-primary btn-block" id="upload-yes">${t('uploadYes')}</button></div>`
  });
  document.getElementById('upload-no').onclick = closeModal;
  document.getElementById('upload-yes').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = t('wait');
    try {
      await Cloud.importBackup({ deliveries: {}, ...local });
      closeModal();
      toast(t('uploadDone'), 4000);
    } catch (err) {
      console.error('Upload failed:', err);
      btn.disabled = false;
      btn.textContent = t('uploadYes');
      toast(t('errOther'), 4000);
    }
  };
}

/* Someone else's change arrived: redraw, but never under the user's fingers. */
function refreshFromCloud() {
  clearTimeout(refreshFromCloud._timer);
  const el = document.activeElement;
  const typing = el && el.closest('#view-container') && el.matches('input, select, textarea');
  if (typing) refreshFromCloud._timer = setTimeout(refreshFromCloud, 2000);
  else render();
}

function wireCloud() {
  let last = Cloud.status;
  Cloud.onStatus = () => {
    const changed = last !== Cloud.status;
    last = Cloud.status;
    if (changed && Cloud.status === 'signedout') {
      AuthView.mode = 'login';
      State.tab = 'delivery';
    }
    AuthView.sync();
    if (changed && Cloud.status !== 'ready') closeModal();
    if (changed) {
      render();
    } else if (State.tab === 'settings') {
      refreshFromCloud();
    }
  };
  Cloud.onData = refreshFromCloud;
  Cloud.onSync = () => {
    syncPill();
    syncSettingsStatus();
  };
  Cloud.onDenied = () => toast(t('syncDenied'), 5000);
  Cloud.onEmpty = openEmptyCloudModal;
  Cloud.init();
}

function initApp() {
  wireCloud();
  AuthView.sync();

  const openTab = (tab) => {
    State.tab = tab;
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.onclick = () => openTab(btn.dataset.tab);
  });

  const toggleLang = () => {
    setLang(getLang() === 'si' ? 'en' : 'si');
    render();
  };
  document.getElementById('lang-toggle-desktop').onclick = toggleLang;

  document.getElementById('header-settings').onclick = () => openTab('settings');
  document.getElementById('sync-pill').onclick = () => openTab('settings');
  document.getElementById('theme-toggle').onclick = () => {
    setTheme(isDarkTheme() ? 'light' : 'dark');
    render();
  };
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getTheme() !== 'auto') return;
    applyTheme();
    render();
  });

  document.getElementById('modal-close').onclick = closeModal;
  document.getElementById('modal-backdrop').onclick = (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  };

  // Online / Offline indicator
  window.addEventListener('online', () => {
    Cloud._flush();
    if (MapCtrl.mainMap) MapCtrl.mainLayer.redraw(); // fill in tiles that were missing
    syncPill();
    syncSettingsStatus();
  });
  window.addEventListener('offline', () => {
    syncPill();
    syncSettingsStatus();
  });
  syncPill();

  // PWA Install Prompt
  const installBtn = document.getElementById('install-pwa-btn');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    State.deferredInstallPrompt = e;
    installBtn.hidden = false;
  });
  installBtn.onclick = State.install = async () => {
    if (!State.deferredInstallPrompt) return;
    State.deferredInstallPrompt.prompt();
    await State.deferredInstallPrompt.userChoice;
    State.deferredInstallPrompt = null;
    installBtn.hidden = true;
  };

  // Service Worker Registration with auto-update for installed PWAs
  if ('serviceWorker' in navigator) {
    let firstInstall = !navigator.serviceWorker.controller; // the very first install needs no reload
    const reloadWhenIdle = () => {
      // A half-filled delivery must not disappear because an update arrived.
      const el = document.activeElement;
      const busy = !document.getElementById('modal-backdrop').hidden
        || OfflineMap.isRunning()
        || (el && el.matches('input, select, textarea'));
      if (busy) setTimeout(reloadWhenIdle, 3000);
      else window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (firstInstall) {
        firstInstall = false;
        return;
      }
      reloadWhenIdle();
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          reg.update().catch(() => {});
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') reg.update().catch(() => {});
          });
        })
        .catch((err) => {
          console.warn('SW registration failed:', err);
        });
    });
  }

  render();
}

document.addEventListener('DOMContentLoaded', initApp);
