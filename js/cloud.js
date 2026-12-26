/* Shared database (Firebase Auth + Firestore).

   The app always reads and writes js/store.js, which is instant and works offline.
   Changes go into an outbox in localStorage and leave it only when the server has them,
   so nothing is lost when the app is closed with no signal. Server changes come back
   through listeners and replace the local copy, with the outbox laid on top. */

const SESSION_KEY = 'bread_session'; // last signed-in { uid, name, email, role }
const RECENT_DAYS = 7;   // days kept live (keeps the free daily read quota safe)
const KEEP_DAYS = 60;    // older days are fetched again when opened

const Cloud = {
  // off | loading | signedout | pending | disabled | ready
  status: 'off',
  profile: null,
  team: [],
  _auth: null,
  _db: null,
  _uid: null,
  _outbox: {},
  _sending: {},
  _server: {},       // last server copy per collection
  _unsubs: [],
  _syncing: false,
  _fetchedDays: new Set(),
  _recentStart: null,
  onStatus: () => {}, // status, profile or team changed
  onData: () => {},   // shop / product / delivery data changed on the server
  onSync: () => {},   // outbox changed
  onDenied: () => {},
  onEmpty: () => {},  // admin signed in and the shared database has nothing in it

  isConfigured() {
    const c = window.BREAD_FIREBASE_CONFIG;
    return Boolean(c && c.apiKey && c.projectId);
  },

  isAdmin() {
    return this.status === 'off' || Boolean(this.profile && this.profile.role === 'admin');
  },

  author() {
    return { byUid: this.profile.uid, byName: this.profile.name };
  },

  pendingCount() {
    return Object.keys(this._outbox).length;
  },

  /* ---------- Start ---------- */
  async init() {
    if (!this.isConfigured()) return;
    Store.onChange = (path, type, data) => this._queue(path, type, data);

    // Someone who was signed in gets straight to work, even with no signal.
    const session = readJSON(SESSION_KEY);
    if (session && (session.role === 'admin' || session.role === 'worker')) this._open(session);
    else this.status = 'loading';

    try {
      await loadScript('js/vendor/firebase.js');
    } catch (err) {
      console.error('Firebase failed to load:', err);
      if (this.status === 'loading') this._setStatus('signedout');
      return;
    }
    const cfg = window.BREAD_FIREBASE_CONFIG;
    const app = FB.initializeApp(cfg);
    this._auth = FB.initializeAuth(app, {
      persistence: [FB.indexedDBLocalPersistence, FB.browserLocalPersistence]
    });
    // Long-polling fallback gets through mobile networks that break streaming.
    this._db = FB.initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
    if (cfg.emulator) { // automated tests only
      FB.connectAuthEmulator(this._auth, cfg.emulator.auth, { disableWarnings: true });
      FB.connectFirestoreEmulator(this._db, cfg.emulator.host, cfg.emulator.port);
    }
    FB.onAuthStateChanged(this._auth, (user) => this._onUser(user));
  },

  /* ---------- Login ---------- */
  login(email, password) {
    return FB.signInWithEmailAndPassword(this._auth, email, password);
  },

  async register(name, email, password) {
    this._newName = name;
    await FB.createUserWithEmailAndPassword(this._auth, email, password);
  },

  resetPassword(email) {
    return FB.sendPasswordResetEmail(this._auth, email);
  },

  async logout() {
    const uid = this._uid || (this.profile && this.profile.uid);
    this._close();
    if (uid) localStorage.removeItem(dataKey(uid)); // the outbox stays until it is sent
    localStorage.removeItem(SESSION_KEY);
    this._setStatus('signedout');
    if (this._auth) await FB.signOut(this._auth);
  },

  _onUser(user) {
    if (!user) {
      if (this.profile) this._close();
      localStorage.removeItem(SESSION_KEY);
      this._setStatus('signedout');
      return;
    }
    this._uid = user.uid;
    if (this.profile && this.profile.uid !== user.uid) this._close();
    if (!this.profile) this._setStatus('loading');
    this._unsubs.push(
      FB.onSnapshot(FB.doc(this._db, 'users', user.uid), { includeMetadataChanges: true }, (snap) => {
        if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        if (!snap.exists()) {
          if (this._creating) return;
          this._creating = true;
          this._createProfile(user)
            .catch((err) => console.error('Profile creation failed:', err))
            .finally(() => { this._creating = false; });
          return;
        }
        this._onProfile({ uid: user.uid, ...snap.data() });
      }, (err) => console.error('Profile listener:', err))
    );
  },

  /* The first person to register becomes the owner; everyone after that waits for approval.
     firestore.rules enforces this, so it does not depend on the code here. */
  async _createProfile(user) {
    const base = {
      name: this._newName || user.email.split('@')[0],
      email: user.email,
      createdAt: new Date().toISOString()
    };
    const me = FB.doc(this._db, 'users', user.uid);
    const bakery = FB.doc(this._db, 'meta', 'bakery');
    if (!(await FB.getDocFromServer(bakery)).exists()) {
      try {
        const batch = FB.writeBatch(this._db);
        batch.set(me, { ...base, role: 'admin' });
        batch.set(bakery, { ownerUid: user.uid, createdAt: base.createdAt });
        await batch.commit();
        return;
      } catch (err) {
        console.warn('Owner already registered:', err);
      }
    }
    await FB.setDoc(me, { ...base, role: 'pending' });
  },

  _onProfile(profile) {
    const staff = profile.role === 'admin' || profile.role === 'worker';
    if (!staff) {
      if (this.profile) this._close(true);
      localStorage.removeItem(dataKey(profile.uid));
      localStorage.removeItem(SESSION_KEY);
      this.profile = profile;
      this._setStatus(profile.role === 'disabled' ? 'disabled' : 'pending');
      return;
    }
    const roleChanged = this._syncing && this.profile && this.profile.role !== profile.role;
    if (roleChanged) this._stopSync();
    this._open(profile);
    localStorage.setItem(SESSION_KEY, JSON.stringify(profile));
    this._startSync();
    this.onStatus();
  },

  _open(profile) {
    const same = this.status === 'ready' && this.profile && this.profile.uid === profile.uid;
    this.profile = profile;
    if (same) return;
    this._outbox = readJSON(outboxKey(profile.uid)) || {};
    Store.use(dataKey(profile.uid));
    this.status = 'ready';
  },

  _stopSync() {
    // [0] is the profile listener, which has to outlive a role change
    this._unsubs.splice(1).forEach((fn) => fn());
    this._syncing = false;
    this._server = {};
    this._fetchedDays.clear();
    this.team = [];
  },

  _close(keepProfileListener = false) {
    this._stopSync();
    if (!keepProfileListener) this._unsubs.splice(0).forEach((fn) => fn());
    this.profile = null;
    this._outbox = {};
    this._sending = {};
    Store.use(null);
  },

  _setStatus(status) {
    this.status = status;
    this.onStatus();
  },

  /* ---------- Server → phone ---------- */
  _startSync() {
    if (this._syncing) return;
    this._syncing = true;
    this._recentStart = shiftDate(todayISO(), -RECENT_DAYS);
    const db = this._db;
    const listen = (ref, apply) => {
      this._unsubs.push(FB.onSnapshot(ref, { includeMetadataChanges: true }, (snap) => {
        // "fromCache" = not confirmed by the server yet; the phone's own copy is better than that.
        if (!snap.metadata.fromCache) apply(snap);
      }, (err) => console.error('Listener stopped:', err)));
    };
    const docs = (snap) => snap.docs.map((d) => ({ ...d.data(), id: d.id }));

    listen(FB.collection(db, 'products'), (snap) => { this._server.products = docs(snap); this._apply(); });
    listen(FB.collection(db, 'shops'), (snap) => { this._server.shops = docs(snap); this._apply(); });
    listen(
      FB.query(FB.collection(db, 'deliveries'), FB.where('date', '>=', this._recentStart)),
      (snap) => { this._server.recent = snap.docs.map((d) => d.data()); this._apply(); }
    );
    listen(FB.doc(db, 'meta', 'settings'), (snap) => { this._server.settings = snap.data() || {}; this._apply(); });
    if (this.profile.role === 'admin') {
      listen(FB.collection(db, 'users'), (snap) => {
        this.team = snap.docs.map((d) => ({ ...d.data(), uid: d.id }));
        this.onStatus();
      });
    }
    this._flush();
  },

  _apply() {
    if (this.status !== 'ready') return;
    const data = Store.load();
    const before = JSON.stringify(data);
    const srv = this._server;
    const clone = (v) => JSON.parse(JSON.stringify(v));

    if (srv.products) {
      data.products = clone(srv.products)
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || String(a.name).localeCompare(String(b.name)));
    }
    if (srv.shops) data.shops = clone(srv.shops);
    if (srv.settings) data.settings = clone(srv.settings);
    if (srv.recent) {
      const oldest = shiftDate(todayISO(), -KEEP_DAYS);
      Object.keys(data.deliveries).forEach((date) => {
        if (date >= this._recentStart || (date < oldest && !this._fetchedDays.has(date))) delete data.deliveries[date];
      });
      this._putDeliveries(data, clone(srv.recent));
    }
    this._overlayOutbox(data);

    if (JSON.stringify(data) !== before) {
      Store.save();
      this.onData();
    }
    if (srv.products && srv.shops && !data.products.length && !data.shops.length && this.isAdmin() && !this._emptyShown) {
      this._emptyShown = true;
      this.onEmpty();
    }
  },

  _putDeliveries(data, records) {
    records.forEach(({ date, shopId, ...rec }) => {
      if (!data.deliveries[date]) data.deliveries[date] = {};
      data.deliveries[date][shopId] = rec;
    });
  },

  /* What this phone changed but the server does not have yet still wins on this phone. */
  _overlayOutbox(data) {
    Object.entries(this._outbox).forEach(([path, op]) => {
      const [col, id] = path.split('/');
      if (path === 'meta/settings') {
        data.settings = { ...data.settings, ...op.data };
      } else if (col === 'deliveries') {
        const date = id.slice(0, 10);
        const shopId = id.slice(11);
        if (op.type === 'delete') {
          if (data.deliveries[date]) delete data.deliveries[date][shopId];
        } else {
          this._putDeliveries(data, [JSON.parse(JSON.stringify(op.data))]);
        }
      } else {
        const list = data[col];
        const idx = list.findIndex((x) => x.id === id);
        if (op.type === 'delete') {
          if (idx >= 0) list.splice(idx, 1);
        } else if (idx >= 0) {
          list[idx] = { ...(op.type === 'update' ? list[idx] : {}), ...op.data, id };
        } else if (op.type === 'set') {
          list.push({ ...op.data, id });
        }
      }
    });
  },

  /* Days older than the live window are read once, when somebody opens them. */
  async ensureDay(date) {
    if (!this._syncing || date >= this._recentStart || this._fetchedDays.has(date)) return;
    this._fetchedDays.add(date);
    try {
      const snap = await FB.getDocs(FB.query(FB.collection(this._db, 'deliveries'), FB.where('date', '==', date)));
      if (snap.metadata.fromCache) throw new Error('offline');
      if (this.status !== 'ready') return;
      const data = Store.load();
      const before = JSON.stringify(data.deliveries[date] || {});
      data.deliveries[date] = {};
      this._putDeliveries(data, snap.docs.map((d) => d.data()));
      this._overlayOutbox(data);
      if (JSON.stringify(data.deliveries[date]) !== before) {
        Store.save();
        this.onData();
      }
    } catch (err) {
      this._fetchedDays.delete(date);
      console.warn('Could not load', date, err);
    }
  },

  /* ---------- Phone → server ---------- */
  _queue(path, type, data) {
    if (this.status !== 'ready') return;
    const clean = data === undefined ? null : JSON.parse(JSON.stringify(data));
    const prev = this._outbox[path];
    const op = { type, data: clean, v: uid('op') };
    if (type === 'update' && prev && prev.type !== 'delete') {
      op.type = prev.type;
      op.data = { ...prev.data, ...clean };
    }
    this._outbox[path] = op;
    this._saveOutbox();
    this._send(path);
  },

  _saveOutbox() {
    try {
      localStorage.setItem(outboxKey(this.profile.uid), JSON.stringify(this._outbox));
    } catch (err) {
      console.error('Outbox save failed:', err);
      toast(t('storageFull'), 6000);
    }
    this.onSync();
  },

  _flush() {
    Object.keys(this._outbox).forEach((path) => this._send(path));
  },

  async _send(path) {
    const op = this._outbox[path];
    if (!this._syncing || !op || this._sending[path] === op.v) return;
    this._sending[path] = op.v;
    const ref = FB.doc(this._db, ...path.split('/'));
    let denied = false;
    try {
      if (op.type === 'delete') await FB.deleteDoc(ref);
      else if (op.type === 'update') await FB.updateDoc(ref, op.data);
      else await FB.setDoc(ref, op.data);
    } catch (err) {
      console.error('Write refused:', path, err);
      denied = err.code === 'permission-denied' || err.code === 'invalid-argument' || err.code === 'not-found';
      if (!denied) {
        // Keep it; it is sent again on the next start or when the signal returns.
        delete this._sending[path];
        return;
      }
    }
    // Changed again (or signed out) while this was on its way: that newer version is still needed.
    if (!this._outbox[path] || this._outbox[path].v !== op.v) return;
    delete this._outbox[path];
    delete this._sending[path];
    this._saveOutbox();
    if (denied) {
      this._apply();
      this.onDenied();
    }
  },

  /* ---------- Admin ---------- */
  setRole(uidToChange, role) {
    return FB.updateDoc(FB.doc(this._db, 'users', uidToChange), { role });
  },

  async _commit(ops) {
    for (let i = 0; i < ops.length; i += 400) {
      const batch = FB.writeBatch(this._db);
      ops.slice(i, i + 400).forEach(([path, data]) => {
        const ref = FB.doc(this._db, ...path.split('/'));
        if (data === null) batch.delete(ref);
        else batch.set(ref, JSON.parse(JSON.stringify(data)));
      });
      await batch.commit();
    }
  },

  /* Shops and products become exactly those in the backup; deliveries are added to. */
  importBackup(backup) {
    const now = Store.load();
    const ops = [];
    ['products', 'shops'].forEach((col) => {
      const ids = new Set(backup[col].map((x) => x.id));
      now[col].filter((x) => !ids.has(x.id)).forEach((x) => ops.push([`${col}/${x.id}`, null]));
      backup[col].forEach((x, i) => {
        ops.push([`${col}/${x.id}`, col === 'products' ? { ...x, createdAt: x.createdAt || i + 1 } : { location: null, ...x }]);
      });
    });
    Object.entries(backup.deliveries).forEach(([date, day]) => {
      Object.entries(day).forEach(([shopId, rec]) => {
        ops.push([`deliveries/${date}_${shopId}`, { ...rec, date, shopId }]);
      });
    });
    if (backup.settings && Object.keys(backup.settings).length) ops.push(['meta/settings', backup.settings]);
    return this._commit(ops);
  },

  /* A backup has to hold every day, not only those on this phone. */
  async exportJSON() {
    const snap = await FB.getDocs(FB.collection(this._db, 'deliveries'));
    if (snap.metadata.fromCache) throw new Error('offline');
    const data = { ...JSON.parse(Store.exportJSON()), deliveries: {} };
    this._putDeliveries(data, snap.docs.map((d) => d.data()));
    this._overlayOutbox(data);
    return JSON.stringify(data, null, 2);
  }
};

function dataKey(uidValue) {
  return `bread_cloud_v1_${uidValue}`;
}

function outboxKey(uidValue) {
  return `bread_outbox_v1_${uidValue}`;
}

function readJSON(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.onload = resolve;
    el.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(el);
  });
}
