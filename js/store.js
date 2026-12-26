/* LocalStorage Data Store for BREAD Bakery Delivery PWA.
   Always synchronous. When signed in, js/cloud.js keeps it in step with the shared database:
   every change made here is also handed to Store.onChange. */

const STORE_KEY = 'bread_bakery_store_v1';

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

function getDayKeyFromISO(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const jsDay = new Date(y, m - 1, d).getDay(); // 0=Sun..6=Sat
  return DAY_KEYS[jsDay === 0 ? 6 : jsDay - 1];
}

function getDayLabel(dayKey, short = false) {
  const map = {
    mon: short ? 'dayMonShort' : 'dayMon',
    tue: short ? 'dayTueShort' : 'dayTue',
    wed: short ? 'dayWedShort' : 'dayWed',
    thu: short ? 'dayThuShort' : 'dayThu',
    fri: short ? 'dayFriShort' : 'dayFri',
    sat: short ? 'daySatShort' : 'daySat',
    sun: short ? 'daySunShort' : 'daySun'
  };
  return t(map[dayKey] || 'dayMon');
}

function makeWeekly(mon, tue, wed, thu, fri, sat, sun) {
  return { mon, tue, wed, thu, fri, sat, sun };
}

function fillWeekly(val) {
  const n = Math.max(0, Number(val) || 0);
  return { mon: n, tue: n, wed: n, thu: n, fri: n, sat: n, sun: n };
}

function seedData() {
  const p1 = 'prod_roast_bread';
  const p2 = 'prod_sandwich_bread';
  const p3 = 'prod_tea_bun';
  const p4 = 'prod_seeni_sambol_bun';
  const p5 = 'prod_pol_roti';

  return {
    version: 2,
    products: [
      { id: p1, name: 'රෝස් පාන්', unit: 'ගෙඩිය', price: 110 },
      { id: p2, name: 'සැන්ඩ්විච් පාන්', unit: 'ගෙඩිය', price: 140 },
      { id: p3, name: 'තේ බනිස්', unit: 'ගෙඩිය', price: 50 },
      { id: p4, name: 'සීනි සම්බෝල බනිස්', unit: 'ගෙඩිය', price: 70 },
      { id: p5, name: 'පොල් රොටි', unit: 'ගෙඩිය', price: 60 }
    ],
    shops: [
      {
        id: 'shop_sample_1',
        name: 'සිරිපාල ස්ටෝර්ස්',
        owner: 'සිරිපාල මහතා',
        phone: '0771234567',
        area: 'හන්දිය පාර',
        stopOrder: 1,
        notes: 'උදේ 6.30 ට කලින් දාන්න',
        location: { lat: 6.9271, lng: 79.8612, updatedAt: new Date().toISOString() },
        defaultItems: [
          { productId: p1, qty: 20, price: 105, weeklyQty: makeWeekly(20, 15, 20, 15, 25, 30, 25) },
          { productId: p3, qty: 30, price: 45, weeklyQty: makeWeekly(30, 25, 30, 25, 35, 40, 35) },
          { productId: p4, qty: 15, price: 65, weeklyQty: makeWeekly(15, 10, 15, 10, 20, 25, 20) }
        ]
      },
      {
        id: 'shop_sample_2',
        name: 'නිමල් බේකරි හවුස්',
        owner: 'නිමල්',
        phone: '0712345678',
        area: 'පන්සල පාර',
        stopOrder: 2,
        notes: 'රිටර්න් තියෙනවා නම් පරීක්ෂා කරන්න',
        location: { lat: 6.9147, lng: 79.8732, updatedAt: new Date().toISOString() },
        defaultItems: [
          { productId: p1, qty: 15, price: 105, weeklyQty: makeWeekly(15, 15, 15, 15, 20, 25, 20) },
          { productId: p2, qty: 10, price: 135, weeklyQty: makeWeekly(10, 10, 12, 10, 12, 15, 15) },
          { productId: p5, qty: 20, price: 55, weeklyQty: makeWeekly(20, 20, 20, 20, 25, 30, 25) }
        ]
      },
      {
        id: 'shop_sample_3',
        name: 'රුවන් ෆුඩ් සිටි',
        owner: 'රුවන් කුමාර',
        phone: '0763456789',
        area: 'ටවුන් හන්දිය',
        stopOrder: 3,
        notes: '',
        location: null,
        defaultItems: [
          { productId: p2, qty: 12, price: 135, weeklyQty: makeWeekly(12, 10, 12, 10, 15, 20, 15) },
          { productId: p3, qty: 25, price: 45, weeklyQty: makeWeekly(25, 20, 25, 20, 30, 35, 30) }
        ]
      }
    ],
    // deliveries[YYYY-MM-DD][shopId] = { items: [...], cashReceived, note, updatedAt }
    deliveries: {}
  };
}

const Store = {
  _data: null,
  _key: STORE_KEY,
  onChange: null, // (path, type: 'set' | 'update' | 'delete', data) => void

  isCloud() {
    return this._key !== STORE_KEY;
  },

  /* Switch between this phone's own data (null) and a signed-in account's copy. */
  use(key) {
    this._key = key || STORE_KEY;
    this._data = null;
  },

  _changed(path, type, data) {
    if (this.onChange) this.onChange(path, type, data);
  },

  load() {
    if (this._data) return this._data;
    try {
      const raw = localStorage.getItem(this._key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.products) && Array.isArray(parsed.shops)) {
          parsed.deliveries = parsed.deliveries || {};
          this._data = parsed;
          return this._data;
        }
      }
    } catch (err) {
      console.warn('Store load error, using seed data:', err);
    }
    this._data = this.isCloud()
      ? { version: 2, products: [], shops: [], deliveries: {}, settings: {} }
      : seedData();
    this.save();
    return this._data;
  },

  save() {
    try {
      localStorage.setItem(this._key, JSON.stringify(this._data));
    } catch (err) {
      console.error('Store save failed:', err);
      if (typeof toast === 'function') toast(t('storageFull'), 6000);
    }
  },

  /* ---------- Bakery details ---------- */
  getSettings() {
    return this.load().settings || {};
  },

  saveSettings(settings) {
    const data = this.load();
    data.settings = { ...data.settings, ...settings };
    this.save();
    this._changed('meta/settings', 'set', data.settings);
  },

  /* ---------- Products ---------- */
  getProducts() {
    return this.load().products;
  },

  getProduct(id) {
    return this.getProducts().find((p) => p.id === id) || null;
  },

  upsertProduct(prod) {
    const data = this.load();
    const idx = prod.id ? data.products.findIndex((p) => p.id === prod.id) : -1;
    let saved;
    if (idx >= 0) {
      saved = data.products[idx] = { ...data.products[idx], ...prod };
    } else {
      saved = { ...prod, id: prod.id || uid('prod'), createdAt: Date.now() };
      data.products.push(saved);
    }
    this.save();
    this._changed(`products/${saved.id}`, 'set', saved);
  },

  deleteProduct(id) {
    const data = this.load();
    data.products = data.products.filter((p) => p.id !== id);
    const touched = data.shops.filter((s) => (s.defaultItems || []).some((it) => it.productId === id));
    touched.forEach((s) => {
      s.defaultItems = s.defaultItems.filter((it) => it.productId !== id);
    });
    this.save();
    this._changed(`products/${id}`, 'delete');
    touched.forEach((s) => this._changed(`shops/${s.id}`, 'set', s));
  },

  /* ---------- Shops ---------- */
  getShops() {
    const shops = [...this.load().shops];
    shops.sort((a, b) => (Number(a.stopOrder) || 999) - (Number(b.stopOrder) || 999));
    return shops;
  },

  getShop(id) {
    return this.load().shops.find((s) => s.id === id) || null;
  },

  upsertShop(shop) {
    const data = this.load();
    const idx = shop.id ? data.shops.findIndex((s) => s.id === shop.id) : -1;
    let saved;
    if (idx >= 0) {
      saved = data.shops[idx] = { ...data.shops[idx], ...shop };
    } else {
      const maxOrder = data.shops.reduce((m, s) => Math.max(m, Number(s.stopOrder) || 0), 0);
      saved = {
        location: null,
        ...shop,
        id: shop.id || uid('shop'),
        stopOrder: Number(shop.stopOrder) || maxOrder + 1
      };
      data.shops.push(saved);
    }
    this.save();
    this._changed(`shops/${saved.id}`, 'set', saved);
  },

  updateShopLocation(shopId, lat, lng, accuracy = null) {
    const data = this.load();
    const shop = data.shops.find((s) => s.id === shopId);
    if (!shop) return;
    shop.location = {
      lat: Number(lat),
      lng: Number(lng),
      accuracy: accuracy != null ? Math.round(Number(accuracy)) : null,
      updatedAt: new Date().toISOString()
    };
    this.save();
    this._changed(`shops/${shopId}`, 'update', { location: shop.location });
  },

  deleteShop(id) {
    const data = this.load();
    data.shops = data.shops.filter((s) => s.id !== id);
    this.save();
    this._changed(`shops/${id}`, 'delete');
  },

  getItemDayQty(defaultItem, dayKey) {
    if (defaultItem && defaultItem.weeklyQty && defaultItem.weeklyQty[dayKey] != null) {
      return Math.max(0, Number(defaultItem.weeklyQty[dayKey]) || 0);
    }
    return Math.max(0, Number(defaultItem && defaultItem.qty) || 0);
  },

  getScheduledItemsForDate(shop, dateStr) {
    const dayKey = getDayKeyFromISO(dateStr);
    const list = [];
    (shop.defaultItems || []).forEach((di) => {
      const prod = this.getProduct(di.productId);
      if (!prod) return;
      const scheduledQty = this.getItemDayQty(di, dayKey);
      list.push({
        productId: prod.id,
        name: prod.name,
        price: Number(di.price != null ? di.price : prod.price) || 0,
        scheduledQty,
        deliveredQty: scheduledQty,
        returnQty: 0
      });
    });
    return list;
  },

  calcVariance(record) {
    if (!record || !Array.isArray(record.items)) {
      return { totalDiff: 0, changedItems: 0, hasVariance: false, moreCount: 0, lessCount: 0 };
    }
    let totalDiff = 0;
    let changedItems = 0;
    let moreCount = 0;
    let lessCount = 0;
    record.items.forEach((it) => {
      if (it.scheduledQty == null) return;
      const diff = (Number(it.deliveredQty) || 0) - (Number(it.scheduledQty) || 0);
      if (diff !== 0) {
        changedItems += 1;
        totalDiff += diff;
        if (diff > 0) moreCount += 1;
        else lessCount += 1;
      }
    });
    return {
      totalDiff,
      changedItems,
      hasVariance: changedItems > 0,
      moreCount,
      lessCount
    };
  },

  /* ---------- Deliveries ---------- */
  getDelivery(dateStr, shopId) {
    const day = this.load().deliveries[dateStr];
    return day ? day[shopId] || null : null;
  },

  getDayDeliveries(dateStr) {
    return this.load().deliveries[dateStr] || {};
  },

  saveDelivery(dateStr, shopId, record) {
    const data = this.load();
    if (!data.deliveries[dateStr]) {
      data.deliveries[dateStr] = {};
    }
    const saved = {
      ...record,
      ...(this.isCloud() ? Cloud.author() : {}),
      updatedAt: new Date().toISOString()
    };
    data.deliveries[dateStr][shopId] = saved;
    this.save();
    this._changed(`deliveries/${dateStr}_${shopId}`, 'set', { ...saved, date: dateStr, shopId });
  },

  deleteDelivery(dateStr, shopId) {
    const data = this.load();
    if (data.deliveries[dateStr]) {
      delete data.deliveries[dateStr][shopId];
      this.save();
      this._changed(`deliveries/${dateStr}_${shopId}`, 'delete');
    }
  },

  calcRecordTotals(record) {
    if (!record || !Array.isArray(record.items)) {
      return { deliveredQty: 0, returnQty: 0, netQty: 0, grossAmount: 0, returnAmount: 0, netSale: 0, cash: 0, balance: 0 };
    }
    let deliveredQty = 0;
    let returnQty = 0;
    let grossAmount = 0;
    let returnAmount = 0;

    record.items.forEach((it) => {
      const d = Number(it.deliveredQty) || 0;
      const r = Number(it.returnQty) || 0;
      const p = Number(it.price) || 0;
      deliveredQty += d;
      returnQty += r;
      grossAmount += d * p;
      returnAmount += r * p;
    });

    const netQty = deliveredQty - returnQty;
    const netSale = grossAmount - returnAmount;
    const cash = Number(record.cashReceived) || 0;
    const balance = netSale - cash;

    return { deliveredQty, returnQty, netQty, grossAmount, returnAmount, netSale, cash, balance };
  },

  getDaySummary(dateStr) {
    const shops = this.getShops();
    const dayMap = this.getDayDeliveries(dateStr);

    let doneCount = 0;
    let deliveredQty = 0;
    let returnQty = 0;
    let netSale = 0;
    let cashTotal = 0;
    const productMap = {};

    shops.forEach((shop) => {
      const rec = dayMap[shop.id];
      if (!rec) return;
      doneCount += 1;
      const tot = this.calcRecordTotals(rec);
      deliveredQty += tot.deliveredQty;
      returnQty += tot.returnQty;
      netSale += tot.netSale;
      cashTotal += tot.cash;

      (rec.items || []).forEach((it) => {
        const key = it.productId || it.name;
        if (!productMap[key]) {
          productMap[key] = {
            name: it.name,
            deliveredQty: 0,
            returnQty: 0,
            netQty: 0,
            netSale: 0
          };
        }
        const d = Number(it.deliveredQty) || 0;
        const r = Number(it.returnQty) || 0;
        const p = Number(it.price) || 0;
        productMap[key].deliveredQty += d;
        productMap[key].returnQty += r;
        productMap[key].netQty += d - r;
        productMap[key].netSale += (d - r) * p;
      });
    });

    return {
      totalShops: shops.length,
      doneCount,
      deliveredQty,
      returnQty,
      netQty: deliveredQty - returnQty,
      netSale,
      cashTotal,
      products: Object.values(productMap)
    };
  },

  /* ---------- Export / Import / Share ---------- */
  exportJSON() {
    return JSON.stringify(this.load(), null, 2);
  },

  parseBackup(rawText) {
    const parsed = JSON.parse(rawText);
    if (!parsed || !Array.isArray(parsed.products) || !Array.isArray(parsed.shops)) {
      throw new Error('Invalid format');
    }
    parsed.deliveries = parsed.deliveries || {};
    return parsed;
  },

  importJSON(rawText) {
    this._data = this.parseBackup(rawText);
    this.save();
  },

  /* Local mode only: remove everything, sample shops included. */
  clearAll() {
    this._data = { version: 2, products: [], shops: [], deliveries: {}, settings: this.getSettings() };
    this.save();
  },

  buildCSV(dateStr) {
    const shops = this.getShops();
    const dayMap = this.getDayDeliveries(dateStr);
    const rows = [['Date', 'Shop', 'Product', 'Delivered', 'Return', 'Net Qty', 'Unit Price', 'Net Sale']];

    shops.forEach((shop) => {
      const rec = dayMap[shop.id];
      if (!rec) return;
      (rec.items || []).forEach((it) => {
        const d = Number(it.deliveredQty) || 0;
        const r = Number(it.returnQty) || 0;
        const p = Number(it.price) || 0;
        if (d === 0 && r === 0) return;
        rows.push([
          dateStr,
          shop.name,
          it.name,
          d,
          r,
          d - r,
          p,
          (d - r) * p
        ]);
      });
    });

    return rows
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
  },

  buildWhatsAppSummary(dateStr) {
    const summary = this.getDaySummary(dateStr);
    const shops = this.getShops();
    const dayMap = this.getDayDeliveries(dateStr);

    const bakery = this.getSettings();
    const lines = [
      `🍞 *${bakery.bakeryName || 'BREAD'} — දෛනික බෙදාහැරීම් වාර්තාව (${dateStr})*`,
      `✅ කඩ ගණන: ${summary.doneCount}/${summary.totalShops}`,
      `📦 දුන්නු ගණන: ${summary.deliveredQty}`,
      `↩️ ඉතුරු (රිටර්න්): ${summary.returnQty}`,
      `💰 *අද මුළු විකුණුම: රු. ${formatMoney(summary.netSale)}*`,
      `💵 ලැබුණු මුදල: රු. ${formatMoney(summary.cashTotal)}`,
      ''
    ];

    shops.forEach((s) => {
      const rec = dayMap[s.id];
      if (!rec) return;
      const tot = this.calcRecordTotals(rec);
      lines.push(`• ${s.name}: දුන්නේ ${tot.deliveredQty} | ඉතුරු ${tot.returnQty} | රු. ${formatMoney(tot.netSale)}`);
    });
    if (bakery.bakeryPhone) lines.push('', `📞 ${bakery.bakeryPhone}`);

    return lines.join('\n');
  }
};

function formatMoney(n) {
  const num = Number(n) || 0;
  return num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
