/* Offline map tiles.
   Vector tiles (OpenStreetMap data, served free by OpenFreeMap) are kept in Cache Storage,
   so any area that was viewed or downloaded once keeps working with no signal. */

const TILE_CACHE = 'bread-map-tiles-v1'; // sw.js must keep this cache on updates
const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const TILE_TEMPLATE_KEY = 'bread_tile_template';
const TILE_MAX_ZOOM = 14; // zooming in further is drawn from the zoom-14 tiles

const OfflineMap = {
  _template: null,
  _job: null, // { done, total, cancelled }

  key(z, x, y) {
    return `./_tiles/${z}/${x}/${y}`;
  },

  /* The tile URL carries a data version that changes every week or so. */
  async getTemplate(force = false) {
    if (this._template && !force) return this._template;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(TILE_TEMPLATE_KEY)); } catch { /* ignore */ }
    if (!force && saved && Date.now() - saved.ts < 86400000) {
      this._template = saved.url;
      return saved.url;
    }
    try {
      const res = await fetch(TILEJSON_URL, { signal: timeoutSignal(15000) });
      if (!res.ok) throw new Error(`TileJSON ${res.status}`);
      const url = (await res.json()).tiles[0];
      this._template = url;
      localStorage.setItem(TILE_TEMPLATE_KEY, JSON.stringify({ url, ts: Date.now() }));
      return url;
    } catch (err) {
      if (saved) return saved.url;
      throw err;
    }
  },

  async fetchTile(z, x, y) {
    const get = (tpl) =>
      fetch(tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y), { signal: timeoutSignal(20000) });
    const tpl = await this.getTemplate();
    let res = await get(tpl);
    if (res.status === 404) {
      const fresh = await this.getTemplate(true);
      if (fresh !== tpl) res = await get(fresh);
    }
    // 404/204 = nothing on the map there (open sea)
    if (res.status === 404 || res.status === 204) return new ArrayBuffer(0);
    if (!res.ok) throw new Error(`Tile ${res.status}`);
    return res.arrayBuffer();
  },

  /* Cache first. mustStore: fail when the tile could not be kept (phone storage full). */
  async getTile(z, x, y, mustStore = false) {
    const cache = 'caches' in window ? await caches.open(TILE_CACHE).catch(() => null) : null;
    const hit = cache && (await cache.match(this.key(z, x, y)));
    if (hit) return hit.arrayBuffer();
    const data = await this.fetchTile(z, x, y);
    try {
      await cache.put(this.key(z, x, y), new Response(data.slice(0)));
    } catch (err) {
      if (mustStore) throw err;
    }
    return data;
  },

  /* Shape expected by protomaps-leaflet in place of a PMTiles archive. */
  source() {
    return { getZxy: async (z, x, y) => ({ data: await this.getTile(z, x, y) }) };
  },

  /* ---------- Which tiles does the delivery route need? ---------- */
  toTile(lat, lng) {
    const n = 2 ** TILE_MAX_ZOOM;
    const rad = (Number(lat) * Math.PI) / 180;
    return [
      Math.floor(((Number(lng) + 180) / 360) * n),
      Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n)
    ];
  },

  /* About 5 km around every shop, plus the way between one stop and the next. */
  planTiles(shops) {
    const stops = shops
      .filter((s) => s.location && s.location.lat != null)
      .map((s) => this.toTile(s.location.lat, s.location.lng));
    if (!stops.length) return [];

    const base = new Set();
    const add = (x, y, r) => {
      for (let dx = -r; dx <= r; dx += 1) {
        for (let dy = -r; dy <= r; dy += 1) base.add(`${x + dx}/${y + dy}`);
      }
    };

    const xs = stops.map((p) => p[0]);
    const ys = stops.map((p) => p[1]);
    const x0 = Math.min(...xs) - 2, x1 = Math.max(...xs) + 2;
    const y0 = Math.min(...ys) - 2, y1 = Math.max(...ys) + 2;
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= 600) {
      for (let x = x0; x <= x1; x += 1) for (let y = y0; y <= y1; y += 1) base.add(`${x}/${y}`);
    } else {
      stops.forEach(([x, y]) => add(x, y, 2));
      stops.slice(1).forEach(([bx, by], i) => {
        const [ax, ay] = stops[i];
        const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1);
        // One mistyped far-away location must not download half the country.
        if (steps > 60) return;
        for (let k = 0; k <= steps; k += 1) {
          add(Math.round(ax + ((bx - ax) * k) / steps), Math.round(ay + ((by - ay) * k) / steps), 1);
        }
      });
    }

    const tiles = new Set();
    base.forEach((key) => {
      let [x, y] = key.split('/').map(Number);
      for (let z = TILE_MAX_ZOOM; z >= 0; z -= 1) {
        tiles.add(`${z}/${x}/${y}`);
        if (z <= 11 && z > 0) {
          // Zoomed-out views show much more than the route, and cost only a few tiles.
          const max = 2 ** z - 1;
          for (let dx = -1; dx <= 1; dx += 1) {
            for (let dy = -1; dy <= 1; dy += 1) {
              const nx = x + dx, ny = y + dy;
              if (nx >= 0 && ny >= 0 && nx <= max && ny <= max) tiles.add(`${z}/${nx}/${ny}`);
            }
          }
        }
        x >>= 1;
        y >>= 1;
      }
    });
    return [...tiles].map((k) => k.split('/').map(Number)).sort((a, b) => a[0] - b[0]);
  },

  async missingTiles(shops) {
    const plan = this.planTiles(shops);
    if (!('caches' in window)) return { total: plan.length, missing: plan, stored: 0 };
    const cache = await caches.open(TILE_CACHE);
    const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname.split('/_tiles/')[1]));
    return {
      total: plan.length,
      missing: plan.filter(([z, x, y]) => !have.has(`${z}/${x}/${y}`)),
      stored: have.size
    };
  },

  isRunning() {
    return Boolean(this._job);
  },

  cancel() {
    if (this._job) this._job.cancelled = true;
  },

  async download(shops, onProgress) {
    if (this._job) return { ok: false, busy: true };
    const job = { done: 0, total: 0, cancelled: false };
    this._job = job;
    let failed = 0;
    try {
      // Ask the browser not to throw the map away when the phone runs low on space.
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      const { missing } = await this.missingTiles(shops);
      job.total = missing.length;
      onProgress(job);
      const queue = missing.slice();
      const worker = async () => {
        // Give up early when the connection is clearly gone.
        while (queue.length && !job.cancelled && failed < 12) {
          const [z, x, y] = queue.shift();
          try {
            await this.getTile(z, x, y, true);
            job.done += 1;
          } catch (err) {
            console.warn('Tile download failed', z, x, y, err);
            failed += 1;
          }
          onProgress(job);
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      return { ok: !job.cancelled && job.done === job.total, cancelled: job.cancelled };
    } finally {
      this._job = null;
    }
  },

  clear() {
    return 'caches' in window ? caches.delete(TILE_CACHE) : Promise.resolve();
  }
};

function timeoutSignal(ms) {
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

/* ---------- Map drawing rules (OpenMapTiles schema) ---------- */
function mapStyle(dark) {
  const P = window.protomapsL;
  const c = dark
    ? {
        bg: '#1E1A17', green: '#232B22', built: '#26211D', water: '#16303F', building: '#312A25',
        casing: '#14110F', minor: '#4A4039', main: '#6A5A4C', big: '#8A6238', rail: '#453C35',
        text: '#D9CDBF', halo: '#14110F', road: '#B9AB9B', waterText: '#7FA9C2'
      }
    : {
        bg: '#F6F2EA', green: '#DDEBCF', built: '#EFE8DD', water: '#A9D3E6', building: '#E2D8C9',
        casing: '#D5C9B7', minor: '#FFFFFF', main: '#FFF1C9', big: '#F9C98A', rail: '#BDB2A4',
        text: '#3A2F27', halo: '#FFFFFF', road: '#6C5D50', waterText: '#3C7490'
      };

  const isClass = (...names) => (z, f) => names.includes(f.props.class);
  const isPoly = (z, f) => f.geomType === 3;
  // Line widths in pixels at given zooms
  const w = (...stops) => (z) => {
    if (z <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i += 1) {
      if (z <= stops[i][0]) {
        const [z0, w0] = stops[i - 1];
        const [z1, w1] = stops[i];
        return w0 + ((w1 - w0) * (z - z0)) / (z1 - z0);
      }
    }
    return stops[stops.length - 1][1];
  };
  const fill = (dataLayer, color, filter) => ({ dataLayer, filter, symbolizer: new P.PolygonSymbolizer({ fill: color }) });
  const line = (dataLayer, color, width, filter, minzoom, dash) => ({
    dataLayer, filter, minzoom,
    symbolizer: new P.LineSymbolizer({ color, width, dash, lineCap: dash ? 'butt' : 'round', lineJoin: 'round' })
  });

  const minor = isClass('minor', 'service', 'track');
  const main = isClass('secondary', 'tertiary');
  const big = isClass('motorway', 'trunk', 'primary');
  const minorW = w([12, 0.5], [14, 1.8], [16, 5], [18, 12]);
  const mainW = w([9, 0.6], [12, 1.8], [14, 4], [16, 8], [18, 16]);
  const bigW = w([6, 0.7], [10, 1.8], [12, 3], [14, 5.5], [16, 10], [18, 19]);
  const wider = (fn, by = 1.6) => (z) => fn(z) + by;

  const paintRules = [
    fill('landcover', c.green, isClass('wood', 'grass', 'farmland', 'wetland')),
    fill('landuse', c.built, isClass('residential', 'commercial', 'industrial', 'school', 'hospital')),
    fill('park', c.green, isPoly),
    fill('water', c.water, isPoly),
    line('waterway', c.water, w([10, 0.8], [14, 2], [18, 7])),
    { ...fill('building', c.building, isPoly), minzoom: 15 },
    line('transportation', c.rail, w([10, 0.8], [16, 2]), isClass('rail'), 10),
    line('transportation', c.rail, w([14, 0.8], [18, 2.5]), isClass('path'), 14, [3, 2]),
    line('transportation', c.casing, wider(minorW), minor, 14),
    line('transportation', c.casing, wider(mainW), main, 12),
    line('transportation', c.casing, wider(bigW), big, 10),
    line('transportation', c.minor, minorW, minor, 12),
    line('transportation', c.main, mainW, main, 9),
    line('transportation', c.big, bigW, big, 5)
  ];

  const props = getLang() === 'si'
    ? ['name:si', 'name', 'name:latin', 'name:en']
    : ['name:en', 'name:latin', 'name'];
  const font = (size, weight = 600) => `${weight} ${size}px 'Noto Sans Sinhala', system-ui, sans-serif`;
  const place = (minzoom, maxzoom, size, ...classes) => ({
    dataLayer: 'place', minzoom, maxzoom, filter: isClass(...classes),
    sort: (a, b) => (a.rank || 99) - (b.rank || 99),
    symbolizer: new P.CenteredTextSymbolizer({ labelProps: props, fill: c.text, stroke: c.halo, width: 3, font: font(size, 700) })
  });

  const labelRules = [
    place(4, 14, 15, 'city'),
    place(8, 16, 13, 'town'),
    place(12, 18, 12, 'village', 'suburb'),
    place(14, 19, 11, 'hamlet', 'neighbourhood', 'quarter', 'isolated_dwelling'),
    {
      dataLayer: 'transportation_name', minzoom: 14,
      symbolizer: new P.LineLabelSymbolizer({ labelProps: [...props, 'ref'], fill: c.road, stroke: c.halo, width: 3, font: font(11) })
    },
    {
      dataLayer: 'water_name', minzoom: 11,
      filter: (z, f) => f.geomType === 1,
      symbolizer: new P.CenteredTextSymbolizer({ labelProps: props, fill: c.waterText, stroke: c.halo, width: 2, font: font(11) })
    },
    {
      dataLayer: 'poi', minzoom: 17,
      sort: (a, b) => (a.rank || 99) - (b.rank || 99),
      symbolizer: new P.CenteredTextSymbolizer({ labelProps: props, fill: c.road, stroke: c.halo, width: 2, font: font(10) })
    }
  ];

  return { paintRules, labelRules, backgroundColor: c.bg };
}

function createBaseLayer() {
  return window.protomapsL.leafletLayer({
    url: OfflineMap.source(),
    maxDataZoom: TILE_MAX_ZOOM,
    maxZoom: 19,
    ...mapStyle(isDarkTheme()),
    attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://openmaptiles.org">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  });
}
