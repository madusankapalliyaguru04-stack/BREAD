/* Leaflet + OpenStreetMap Controller for BREAD Bakery Delivery PWA */

const DEFAULT_CENTER = [6.9271, 79.8612]; // Colombo, Sri Lanka default center

const MapCtrl = {
  mainMap: null,
  pickerMap: null,
  pickerMarker: null,

  isAvailable() {
    return typeof window.L !== 'undefined';
  },

  destroyMain() {
    if (this.mainMap) {
      this.mainMap.remove();
      this.mainMap = null;
    }
  },

  destroyPicker() {
    if (this.pickerMap) {
      this.pickerMap.remove();
      this.pickerMap = null;
      this.pickerMarker = null;
    }
  },

  createPinIcon(label, isDone) {
    const color = isDone ? '#2A6F4E' : '#C86D1F';
    return L.divIcon({
      className: 'custom-pin-wrap',
      html: `<div class="pin-marker" style="background:${color}"><span>${escapeHtml(label)}</span></div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 28],
      popupAnchor: [0, -26]
    });
  },

  renderShopsMap(containerId, shops, dayDeliveries, onDeliverClick) {
    this.destroyMain();
    const el = document.getElementById(containerId);
    if (!el) return;

    if (!this.isAvailable()) {
      el.innerHTML = `<div style="padding:36px 20px;text-align:center;color:#6C5D50;">
        මැප් එක පෙන්වීමට අන්තර්ජාල සම්බන්ධතාවය අවශ්‍යයි. පහත කඩ ලැයිස්තුවෙන් "මැප් එකෙන් යන්න" බොත්තම භාවිතා කරන්න.
      </div>`;
      return;
    }

    const withLoc = shops.filter((s) => s.location && s.location.lat != null && s.location.lng != null);
    const center = withLoc.length
      ? [withLoc[0].location.lat, withLoc[0].location.lng]
      : DEFAULT_CENTER;

    this.mainMap = L.map(containerId, {
      zoomControl: true
    }).setView(center, withLoc.length ? 13 : 10);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    }).addTo(this.mainMap);

    const bounds = [];

    withLoc.forEach((shop, idx) => {
      const lat = Number(shop.location.lat);
      const lng = Number(shop.location.lng);
      const rec = dayDeliveries[shop.id];
      const isDone = Boolean(rec);
      const tot = isDone ? Store.calcRecordTotals(rec) : null;
      const numLabel = shop.stopOrder || idx + 1;

      const marker = L.marker([lat, lng], {
        icon: this.createPinIcon(numLabel, isDone)
      }).addTo(this.mainMap);

      const navUrl = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
      const statusText = isDone
        ? `${t('statusDone')} • ${t('currency')} ${formatMoney(tot.netSale)}`
        : t('statusPending');

      const popupHtml = `
        <div>
          <div class="popup-title">${escapeHtml(shop.name)}</div>
          <div class="popup-meta">${escapeHtml(shop.area || '')}${shop.area ? ' • ' : ''}${escapeHtml(statusText)}</div>
          <div class="popup-actions">
            <button type="button" class="popup-btn-deliver" data-map-deliver="${escapeHtml(shop.id)}">${escapeHtml(t('deliverNow'))}</button>
            <a class="popup-btn-nav" href="${navUrl}" target="_blank" rel="noopener">${escapeHtml(t('navigate'))}</a>
          </div>
        </div>
      `;

      marker.bindPopup(popupHtml);
      marker.on('popupopen', (e) => {
        const btn = e.popup.getElement().querySelector('[data-map-deliver]');
        if (btn && onDeliverClick) {
          btn.onclick = () => onDeliverClick(shop.id);
        }
      });

      bounds.push([lat, lng]);
    });

    if (bounds.length > 1) {
      this.mainMap.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    } else if (bounds.length === 1) {
      this.mainMap.setView(bounds[0], 15);
    }

    setTimeout(() => {
      if (this.mainMap) this.mainMap.invalidateSize();
    }, 150);
  },

  initPickerMap(containerId, initialLat, initialLng, onPick) {
    this.destroyPicker();
    const el = document.getElementById(containerId);
    if (!el) return;

    if (!this.isAvailable()) {
      el.innerHTML = `<div style="padding:24px;text-align:center;color:#6C5D50;font-size:13px;">
        Offline: GPS බොත්තම ඔබා දැන් සිටින ස්ථානය සුරකින්න.
      </div>`;
      return;
    }

    const hasInit = initialLat != null && initialLng != null;
    const start = hasInit ? [Number(initialLat), Number(initialLng)] : DEFAULT_CENTER;

    this.pickerMap = L.map(containerId).setView(start, hasInit ? 16 : 11);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    }).addTo(this.pickerMap);

    const setPin = (lat, lng) => {
      if (this.pickerMarker) {
        this.pickerMarker.setLatLng([lat, lng]);
      } else {
        this.pickerMarker = L.marker([lat, lng], { draggable: true }).addTo(this.pickerMap);
        this.pickerMarker.on('dragend', () => {
          const pos = this.pickerMarker.getLatLng();
          onPick(pos.lat, pos.lng);
        });
      }
      onPick(lat, lng);
    };

    if (hasInit) {
      setPin(Number(initialLat), Number(initialLng));
    }

    this.pickerMap.on('click', (e) => {
      setPin(e.latlng.lat, e.latlng.lng);
    });

    this._pickerSetPin = setPin;

    setTimeout(() => {
      if (this.pickerMap) this.pickerMap.invalidateSize();
    }, 180);
  },

  movePickerPin(lat, lng) {
    if (this.pickerMap && this._pickerSetPin) {
      this._pickerSetPin(lat, lng);
      this.pickerMap.setView([lat, lng], 16);
    }
  }
};
