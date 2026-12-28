/*! Bahamas Stays: Stay Layout component
 *
 * Renders unit cards and a full-bleed dark viewer:
 *   cutaway floor plan (left) + frosted specs panel (right)
 *   -> click a room: plan zooms toward the room and cross-fades into its full-screen interior
 *   -> room pills switch rooms with a cross-fade; "Back to Floor Plan" zooms back out.
 *
 * Usage:
 *   StayLayout.mount({
 *     el: '#stay-cards',
 *     units: [ ...see schema below... ],
 *     taxes: [ { label: 'VAT', rate: 0.10 }, { label: 'Tourism levy', amount: 10 } ],  // rate = percent, amount = flat per night
 *     onReserve: function (unit, room) { ... },          // optional
 *     onRequestFloorPlan: function (unit) { ... }        // optional
 *   });
 *
 * Unit schema:
 *   {
 *     id, name, island, floorLabel, cover,               // cover = card image URL (optional)
 *     beds, baths, sqft, nightlyRate,
 *     gallery: [ { label, description, image } ],        // used when there is no plan
 *     plan: {                                            // present only on flagship units
 *       image,                                           // isometric cutaway image URL
 *       aspect: 1.6,                                     // image width / height
 *       rooms: [ {
 *         id, label, description, image,                 // image = full-screen interior
 *         hotspot: { x, y, w, h },                       // percent of the cutaway image (0 to 100)
 *         rate                                           // optional per-room nightly rate
 *       } ]
 *     }
 *   }
 *
 * Property schema (exterior view; visitors start here and click a floor or section):
 *   {
 *     id, name, island, cover,
 *     exterior: {
 *       image, aspect,                                   // exterior photo or render, width / height
 *       hint,                                            // optional, e.g. 'Hover a cottage to explore.'
 *       zones: [ {
 *         id, label, floorLabel,
 *         hotspot: { x, y, w, h },                       // rectangle, percent of the image
 *         points: [ [x, y], [x, y], ... ],               // OR a polygon, percent of the image
 *         unitId                                         // which unit in "units" this zone opens
 *       } ]
 *     },
 *     units: [ ...unit objects as above, each may carry: available (false hides it),
 *              blocked: ['2027-01-10', ...]  // occupied nights, ISO dates ]
 *   }
 * Pass properties in the same "units" array as plain units. Availability:
 *   - default: unit.available === false, or any blocked night inside the chosen dates, means unavailable
 *   - or pass availability: function (unit, dates) { return true/false or a Promise of it }
 *     where dates is { in: 'YYYY-MM-DD', out: 'YYYY-MM-DD' } (either may be empty)
 *   - mount(...).setDates(checkIn, checkOut) re-checks every floor; onDatesChange(dates) fires when
 *     the visitor changes the dates inside the viewer.
 *
 * If onReserve is not given, a "stay:reserve" CustomEvent is dispatched on window
 * with detail { unit, room }. Same for "stay:requestplan" with detail { unit }.
 */
(function (global) {
  'use strict';

  var DEFAULTS = {
    currency: 'USD',
    locale: 'en-US',
    zoom: 2.6,
    taxes: [
      { label: 'VAT', rate: 0.10 },
      { label: 'Tourism levy', amount: 10 }
    ],
    labels: {
      flagship: 'Signature',
      viewPlan: 'View floor plan',
      viewGallery: 'View gallery',
      requestPlan: 'Request floor plan',
      reserve: 'Reserve This Room',
      back: '\u2190 Back to Floor Plan',
      closeGallery: '\u2190 Close gallery',
      backToStays: 'Back to stays',
      hint: 'Hover a room to preview it.',
      perNight: 'per night',
      nightly: 'Nightly rate',
      total: 'Total per night',
      explore: 'Explore property',
      propertyBadge: 'Explore',
      backToProperty: 'Back to property',
      propHint: 'Hover a floor to explore.',
      checkIn: 'Check-in',
      checkOut: 'Check-out',
      available: 'Available',
      unavailable: 'Unavailable',
      checking: 'Checking...',
      from: 'From'
    }
  };

  /* ---------- helpers ---------- */
  function h(tag, props, kids) {
    var el = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v == null || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2).toLowerCase(), v);
        else el.setAttribute(k, v === true ? '' : v);
      });
    }
    (kids || []).forEach(function (c) {
      if (c == null) return;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return el;
  }

  function merge(base, extra) {
    var out = {};
    Object.keys(base).forEach(function (k) { out[k] = base[k]; });
    Object.keys(extra || {}).forEach(function (k) {
      if (k === 'labels') {
        out.labels = {};
        Object.keys(base.labels).forEach(function (l) { out.labels[l] = base.labels[l]; });
        Object.keys(extra.labels || {}).forEach(function (l) { out.labels[l] = extra.labels[l]; });
      } else if (extra[k] !== undefined) out[k] = extra[k];
    });
    return out;
  }

  function hasPlan(u) {
    return !!(u && u.plan && u.plan.image && u.plan.rooms && u.plan.rooms.length);
  }
  function hasGallery(u) { return !!(u && u.gallery && u.gallery.length); }

  function makeMoney(o, digits) {
    var f = new Intl.NumberFormat(o.locale, {
      style: 'currency', currency: o.currency,
      minimumFractionDigits: digits, maximumFractionDigits: digits
    });
    return function (n) { return f.format(n); };
  }

  function pct(r) { return (Math.round(r * 1000) / 10) + '%'; }

  /* ---------- availability ---------- */
  function isoNights(d) {
    var out = [];
    if (!d || !d.in || !d.out) return out;
    var a = new Date(d.in + 'T00:00:00Z'), b = new Date(d.out + 'T00:00:00Z');
    if (isNaN(a) || isNaN(b)) return out;
    for (var t = a, n = 0; t < b && n < 366; t = new Date(t.getTime() + 86400000), n++) out.push(t.toISOString().slice(0, 10));
    return out;
  }
  function defaultAvailability(u, d) {
    if (u.available === false) return false;
    if (u.blocked && u.blocked.length) {
      var nights = isoNights(d);
      for (var i = 0; i < nights.length; i++) if (u.blocked.indexOf(nights[i]) !== -1) return false;
    }
    return true;
  }
  function sv(tag, attrs) {
    var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    return el;
  }
  function zonePoints(z) {
    if (z.points && z.points.length) return z.points;
    var s = z.hotspot || { x: 0, y: 0, w: 0, h: 0 };
    return [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]];
  }
  function zoneCenter(z) {
    var p = zonePoints(z), x = 0, y = 0;
    p.forEach(function (q) { x += q[0]; y += q[1]; });
    return { x: x / p.length, y: y / p.length, top: Math.min.apply(null, p.map(function (q) { return q[1]; })) };
  }
  function isProperty(x) { return !!(x && x.exterior && x.exterior.image && x.exterior.zones && x.exterior.zones.length); }
  function propUnits(p) { return p.units || []; }
  function minRate(list) {
    var m = null;
    list.forEach(function (u) { if (u.nightlyRate != null && (m == null || u.nightlyRate < m)) m = u.nightlyRate; });
    return m;
  }

  /* ---------- cards ---------- */
  function renderCards(host, units, o, viewer) {
    var money0 = makeMoney(o, 0);
    host.textContent = '';
    host.classList.add('sl-cards');
    units.forEach(function (u) {
      var prop = isProperty(u);
      var flagship = !prop && hasPlan(u);
      var media = h('div', { class: 'sl-card-media' });
      if (u.cover) media.appendChild(h('img', { src: u.cover, alt: u.name || '', loading: 'lazy' }));
      if (prop) media.appendChild(h('span', { class: 'sl-badge', text: o.labels.propertyBadge }));
      else if (flagship) media.appendChild(h('span', { class: 'sl-badge', text: o.labels.flagship }));

      var meta = [];
      var rate = u.nightlyRate;
      if (prop) {
        var pu = propUnits(u);
        meta.push(pu.length + (pu.length === 1 ? ' stay' : ' stays'));
        rate = minRate(pu);
      } else {
        if (u.beds != null) meta.push(u.beds + (u.beds === 1 ? ' bed' : ' beds'));
        if (u.baths != null) meta.push(u.baths + (u.baths === 1 ? ' bath' : ' baths'));
        if (u.sqft) meta.push(Number(u.sqft).toLocaleString(o.locale) + ' sq ft');
      }

      var actions = h('div', { class: 'sl-actions' });
      function openBtn(cls, text) {
        return h('button', { type: 'button', class: 'sl-btn ' + cls, text: text, onclick: function (e) { viewer.open(u, e.currentTarget); } });
      }
      if (prop) actions.appendChild(openBtn('sl-btn-primary', o.labels.explore));
      else if (flagship) actions.appendChild(openBtn('sl-btn-primary', o.labels.viewPlan));
      else if (hasGallery(u)) actions.appendChild(openBtn('sl-btn-outline', o.labels.viewGallery));
      else {
        actions.appendChild(h('button', { type: 'button', class: 'sl-btn sl-btn-outline', text: o.labels.requestPlan,
          onclick: function () { requestPlan(o, u); } }));
      }

      host.appendChild(h('article', { class: 'sl-card', 'data-tier': prop ? 'property' : (flagship ? 'flagship' : 'standard') }, [
        media,
        h('div', { class: 'sl-card-body' }, [
          u.island ? h('p', { class: 'sl-eyebrow', text: u.island }) : null,
          h('h3', { class: 'sl-card-title', text: u.name || '' }),
          meta.length ? h('p', { class: 'sl-meta', text: meta.join(' \u00b7 ') }) : null,
          rate != null ? h('p', { class: 'sl-price' }, ['From ' + money0(rate) + ' ', h('span', { text: '/ night' })]) : null,
          actions
        ])
      ]));
    });
  }

  function requestPlan(o, u) {
    if (o.onRequestFloorPlan) o.onRequestFloorPlan(u);
    else global.dispatchEvent(new CustomEvent('stay:requestplan', { detail: { unit: u } }));
  }

  /* ---------- viewer ---------- */
  function createViewer(o) {
    var money2 = makeMoney(o, 2);
    var S = {
      unit: null, rooms: [], room: null, hasPlan: false, lastFocus: null, front: null, timer: null,
      property: null, zone: null, avail: {}, token: 0, dates: { in: (o.dates && o.dates.in) || '', out: (o.dates && o.dates.out) || '' }
    };

    var title = h('span', { class: 'sl-top-title' });
    var reserveTop = h('button', { type: 'button', class: 'sl-btn sl-btn-primary sl-top-reserve', text: o.labels.reserve, onclick: reserve });
    var closeBtn = h('button', { type: 'button', class: 'sl-close', 'aria-label': 'Close', text: '\u00d7', onclick: close });
    var top = h('div', { class: 'sl-top' }, [title, h('div', { class: 'sl-top-right' }, [reserveTop, closeBtn])]);

    /* level 1: exterior of the property */
    var propImg = h('img', { class: 'sl-prop-img', alt: '' });
    var zonesSvg = sv('svg', { class: 'sl-zones', viewBox: '0 0 100 100', preserveAspectRatio: 'none' });
    var tip = h('div', { class: 'sl-tip', 'aria-hidden': 'true' });
    var propInner = h('div', { class: 'sl-prop-inner' }, [propImg, zonesSvg, tip]);
    var propStage = h('div', { class: 'sl-prop' }, [propInner]);

    var ppEyebrow = h('p', { class: 'sl-panel-eyebrow' });
    var ppTitle = h('h2', { class: 'sl-panel-title' });
    var ppSummary = h('p', { class: 'sl-summary', 'aria-live': 'polite' });
    var inIn = h('input', { type: 'date', id: 'sl-in', class: 'sl-date', onchange: datesChanged });
    var inOut = h('input', { type: 'date', id: 'sl-out', class: 'sl-date', onchange: datesChanged });
    var ppDates = h('div', { class: 'sl-dates' }, [
      h('label', { for: 'sl-in' }, [h('span', { text: o.labels.checkIn }), inIn]),
      h('label', { for: 'sl-out' }, [h('span', { text: o.labels.checkOut }), inOut])
    ]);
    var ppHint = h('p', { class: 'sl-hint', 'aria-live': 'polite' });
    var ppList = h('ul', { class: 'sl-room-list' });
    var ppActions = h('div', { class: 'sl-panel-actions' }, [
      h('button', { type: 'button', class: 'sl-btn sl-btn-ghost', text: o.labels.backToStays, onclick: close })
    ]);
    var ppanel = h('aside', { class: 'sl-panel sl-ppanel' }, [ppEyebrow, ppTitle, ppSummary, ppDates, ppHint, ppList, ppActions]);

    /* level 2: cutaway floor plan */
    var planImg = h('img', { class: 'sl-plan-img', alt: '' });
    var hotLayer = h('div', { class: 'sl-hotspots' });
    var inner = h('div', { class: 'sl-plan-inner' }, [planImg, hotLayer]);
    var plan = h('div', { class: 'sl-plan' }, [inner]);

    var pEyebrow = h('p', { class: 'sl-panel-eyebrow' });
    var pTitle = h('h2', { class: 'sl-panel-title' });
    var pStats = h('dl', { class: 'sl-stats' });
    var pRate = h('p', { class: 'sl-rate' });
    var pBreak = h('div', { class: 'sl-breakdown' });
    var pHint = h('p', { class: 'sl-hint', 'aria-live': 'polite' });
    var pList = h('ul', { class: 'sl-room-list' });
    var upBtn = h('button', { type: 'button', class: 'sl-btn sl-btn-ghost', text: o.labels.backToStays, onclick: up });
    var pActions = h('div', { class: 'sl-panel-actions' }, [
      upBtn,
      h('button', { type: 'button', class: 'sl-btn sl-btn-primary', text: o.labels.reserve, onclick: reserve })
    ]);
    var panel = h('aside', { class: 'sl-panel' }, [pEyebrow, pTitle, pStats, pRate, pBreak, pHint, pList, pActions]);

    /* level 3: full-screen room */
    var imgA = h('img', { class: 'sl-room-img', alt: '' });
    var imgB = h('img', { class: 'sl-room-img', alt: '' });
    var rEyebrow = h('p', { class: 'sl-panel-eyebrow' });
    var rTitle = h('h2', { class: 'sl-room-title' });
    var rDesc = h('p', { class: 'sl-room-desc' });
    var copy = h('div', { class: 'sl-copy' }, [rEyebrow, rTitle, rDesc]);
    var backBtn = h('button', { type: 'button', class: 'sl-btn sl-btn-ghost', onclick: back });
    var crumb = h('div', { class: 'sl-crumb' });
    var switcher = h('nav', { class: 'sl-switch', 'aria-label': 'Rooms' });
    var room = h('div', { class: 'sl-room' }, [
      imgA, imgB, h('div', { class: 'sl-shade' }), copy,
      h('div', { class: 'sl-foot-left' }, [backBtn, crumb]), switcher
    ]);

    var root = h('div', {
      class: 'sl-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-hidden': 'true', tabindex: '-1',
      'data-state': 'plan', 'data-mode': 'plan'
    }, [propStage, plan, ppanel, panel, room, top]);
    root.style.setProperty('--sl-zoom', String(o.zoom));
    document.body.appendChild(root);
    S.front = imgA;

    /* ---- helpers ---- */
    function byId(id) {
      for (var i = 0; i < S.rooms.length; i++) if (S.rooms[i].id === id) return S.rooms[i];
      return null;
    }
    function zoneById(id) {
      var zs = S.property ? S.property.exterior.zones : [];
      for (var i = 0; i < zs.length; i++) if (zs[i].id === id) return zs[i];
      return null;
    }
    function resolveUnit(z) {
      if (z.unit) return z.unit;
      var us = propUnits(S.property);
      for (var i = 0; i < us.length; i++) if (String(us[i].id) === String(z.unitId)) return us[i];
      return null;
    }
    function setOriginOn(el, c) {
      el.style.transition = 'none';
      el.style.transformOrigin = c.x + '% ' + c.y + '%';
      void el.offsetWidth;
      el.style.transition = '';
    }
    function setTitle(name, sub) {
      title.textContent = '';
      title.appendChild(h('strong', { text: name || '' }));
      if (sub) title.appendChild(document.createTextNode(sub));
    }
    function setHot(id, on) {
      var nodes = root.querySelectorAll('[data-room="' + id + '"], [data-zone="' + id + '"]');
      Array.prototype.forEach.call(nodes, function (n) { n.classList.toggle('is-hot', on); });
    }

    /* ---- level 1: property ---- */
    function zoneState(z) { return S.avail.hasOwnProperty(z.id) ? S.avail[z.id] : null; }
    function statusText(z) {
      var st = zoneState(z), u = resolveUnit(z);
      if (st === null) return o.labels.checking;
      if (!st) return o.labels.unavailable;
      return u && u.nightlyRate != null ? o.labels.from + ' ' + makeMoney(o, 0)(u.nightlyRate) : o.labels.available;
    }
    function showTip(z) {
      var c = zoneCenter(z), u = resolveUnit(z);
      tip.textContent = '';
      tip.appendChild(h('span', { class: 'sl-tip-eyebrow', text: z.floorLabel || '' }));
      tip.appendChild(h('strong', { text: (u && u.name) || z.label || '' }));
      tip.appendChild(h('span', { class: 'sl-tip-status', text: statusText(z) }));
      tip.style.left = c.x + '%';
      tip.style.top = c.top + '%';
      tip.classList.add('is-on');
    }
    function hideTip() { tip.classList.remove('is-on'); }
    function hintText() { return (S.property && S.property.exterior.hint) || o.labels.propHint; }
    function hoverZone(z, on) {
      setHot(z.id, on);
      if (on) {
        showTip(z);
        ppHint.textContent = '';
        ppHint.appendChild(h('strong', { text: (z.label || '') + (z.floorLabel ? ' \u00b7 ' + z.floorLabel : '') }));
        ppHint.appendChild(document.createTextNode(statusText(z)));
      } else { hideTip(); ppHint.textContent = hintText(); }
    }
    function paintAvailability() {
      var zs = S.property.exterior.zones, n = 0, known = 0;
      zs.forEach(function (z) {
        var st = zoneState(z);
        var poly = zonesSvg.querySelector('[data-zone="' + z.id + '"]');
        var item = ppList.querySelector('[data-zone="' + z.id + '"]');
        if (poly) {
          poly.classList.toggle('is-avail', st === true);
          poly.classList.toggle('is-unavail', st === false);
          poly.setAttribute('tabindex', st === true ? '0' : '-1');
          poly.setAttribute('aria-disabled', st === true ? 'false' : 'true');
        }
        if (item) {
          item.classList.toggle('is-unavail', st === false);
          var span = item.querySelector('.sl-zone-status');
          if (span) span.textContent = statusText(z);
        }
        if (st !== null) known++;
        if (st === true) n++;
      });
      var range = S.dates.in && S.dates.out ? ' for ' + S.dates.in + ' to ' + S.dates.out : '';
      ppSummary.textContent = known < zs.length ? o.labels.checking : (n + ' of ' + zs.length + ' stays available' + range);
    }
    function refreshAvailability() {
      if (!S.property) return;
      var token = ++S.token, zs = S.property.exterior.zones;
      S.avail = {};
      paintAvailability();
      zs.forEach(function (z) {
        var u = resolveUnit(z);
        var r;
        try { r = u ? (o.availability ? o.availability(u, { in: S.dates.in, out: S.dates.out }) : defaultAvailability(u, S.dates)) : false; }
        catch (e) { r = false; }
        Promise.resolve(r).then(function (v) {
          if (token !== S.token) return;
          S.avail[z.id] = !!v;
          paintAvailability();
        }, function () {
          if (token !== S.token) return;
          S.avail[z.id] = false;
          paintAvailability();
        });
      });
    }
    function datesChanged() {
      var a = inIn.value, b = inOut.value;
      if (a) inOut.min = a;
      if (a && b && b <= a) { inOut.value = ''; b = ''; }
      S.dates = { in: a, out: b };
      if (o.onDatesChange) o.onDatesChange({ in: a, out: b });
      refreshAvailability();
    }
    function setDates(a, b) {
      S.dates = { in: a || '', out: b || '' };
      inIn.value = S.dates.in; inOut.value = S.dates.out;
      if (S.property) refreshAvailability();
    }

    function buildProperty(p) {
      S.property = p; S.unit = null; S.room = null; S.zone = null; S.rooms = []; S.hasPlan = false;
      root.setAttribute('data-mode', 'plan');
      root.setAttribute('data-state', 'property');
      root.setAttribute('data-single', 'true');
      root.setAttribute('aria-label', (p.name || 'Property') + ' overview');
      setTitle(p.name, p.island);
      root.style.setProperty('--sl-par', String(p.exterior.aspect || 1.2));
      propImg.src = p.exterior.image;
      propImg.alt = (p.name || '') + ' exterior';

      while (zonesSvg.firstChild) zonesSvg.removeChild(zonesSvg.firstChild);
      ppList.textContent = '';
      p.exterior.zones.forEach(function (z) {
        var pts = zonePoints(z).map(function (q) { return q[0] + ',' + q[1]; }).join(' ');
        var poly = sv('polygon', { points: pts, class: 'sl-zone', 'data-zone': z.id, role: 'button', tabindex: '-1',
          'aria-label': (z.label || '') + (z.floorLabel ? ', ' + z.floorLabel : '') });
        poly.addEventListener('click', function () { enterZone(z); });
        poly.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); enterZone(z); } });
        poly.addEventListener('mouseenter', function () { hoverZone(z, true); });
        poly.addEventListener('mouseleave', function () { hoverZone(z, false); });
        poly.addEventListener('focus', function () { hoverZone(z, true); });
        poly.addEventListener('blur', function () { hoverZone(z, false); });
        zonesSvg.appendChild(poly);

        var item = h('button', { type: 'button', class: 'sl-room-item', 'data-zone': z.id,
          onclick: function () { enterZone(z); },
          onmouseenter: function () { hoverZone(z, true); },
          onmouseleave: function () { hoverZone(z, false); },
          onfocus: function () { hoverZone(z, true); },
          onblur: function () { hoverZone(z, false); } },
          [h('span', { text: (z.label || '') + (z.floorLabel ? ' \u00b7 ' + z.floorLabel : '') }), h('span', { class: 'sl-zone-status' })]);
        ppList.appendChild(h('li', null, [item]));
      });

      ppEyebrow.textContent = p.island || '';
      ppTitle.textContent = p.name || '';
      ppHint.textContent = hintText();
      inIn.value = S.dates.in; inOut.value = S.dates.out;
      var today = new Date().toISOString().slice(0, 10);
      inIn.min = today; inOut.min = S.dates.in || today;
      hideTip();
      refreshAvailability();

      p.exterior.zones.forEach(function (z) {
        var u = resolveUnit(z);
        if (u && hasPlan(u)) u.plan.rooms.forEach(function (r) { if (r.image) { var im = new Image(); im.src = r.image; } });
      });
    }

    function enterZone(z) {
      if (zoneState(z) !== true) return;
      var u = resolveUnit(z);
      if (!u) return;
      if (!hasPlan(u) && !hasGallery(u)) { requestPlan(o, u); return; }
      S.zone = z;
      hideTip();
      setOriginOn(propInner, zoneCenter(z));
      buildFor(u);
      if (!S.hasPlan) enterRoom(S.rooms[0]);
      else upBtn.focus({ preventScroll: true });
    }

    function goProperty() {
      if (S.zone) setOriginOn(propInner, zoneCenter(S.zone));
      root.setAttribute('data-mode', 'plan');
      root.setAttribute('data-state', 'property');
      S.unit = null; S.room = null; S.hasPlan = false;
      setTitle(S.property.name, S.property.island);
      var poly = S.zone && zonesSvg.querySelector('[data-zone="' + S.zone.id + '"]');
      if (poly && poly.getAttribute('tabindex') === '0') poly.focus({ preventScroll: true });
      else closeBtn.focus({ preventScroll: true });
    }

    /* ---- level 2 and 3 ---- */
    function breakdown(rate) {
      pBreak.textContent = '';
      var total = rate;
      pBreak.appendChild(h('div', null, [h('span', { text: o.labels.nightly }), h('span', { text: money2(rate) })]));
      (o.taxes || []).forEach(function (t) {
        var amt = t.amount != null ? t.amount : rate * t.rate;
        total += amt;
        pBreak.appendChild(h('div', null, [h('span', { text: t.amount != null ? t.label : t.label + ' (' + pct(t.rate) + ')' }), h('span', { text: money2(amt) })]));
      });
      pBreak.appendChild(h('div', { class: 'sl-total' }, [h('span', { text: o.labels.total }), h('span', { text: money2(total) })]));
    }

    function swapImage(src) {
      var next = S.front === imgA ? imgB : imgA;
      var prev = S.front;
      function go() {
        next.classList.add('is-on');
        if (prev !== next) prev.classList.remove('is-on');
        S.front = next;
      }
      if (src) {
        next.src = src;
        if (next.decode) next.decode().then(go, go); else go();
      } else {
        next.removeAttribute('src');
        go();
      }
    }

    function showRoomContent(r) {
      S.room = r;
      rEyebrow.textContent = S.unit.floorLabel || S.unit.island || '';
      rTitle.textContent = r.label || '';
      rDesc.textContent = r.description || '';
      crumb.textContent = '';
      crumb.appendChild(document.createTextNode((S.unit.name || '') + ' \u00b7 '));
      crumb.appendChild(h('b', { text: r.label || '' }));
      copy.classList.remove('is-in');
      void copy.offsetWidth;
      copy.classList.add('is-in');
      Array.prototype.forEach.call(switcher.children, function (b) {
        var on = b.getAttribute('data-room') === r.id;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      swapImage(r.image);
    }

    function setPlanOrigin(r) {
      var hs = r && r.hotspot;
      if (hs) setOriginOn(inner, { x: hs.x + hs.w / 2, y: hs.y + hs.h / 2 });
    }

    function enterRoom(r) {
      if (S.hasPlan) setPlanOrigin(r);
      showRoomContent(r);
      root.setAttribute('data-state', 'room');
      backBtn.focus({ preventScroll: true });
    }

    function switchRoom(r) {
      if (S.room === r) return;
      if (S.hasPlan) setPlanOrigin(r);
      showRoomContent(r);
    }

    function back() {
      if (!S.hasPlan) { up(); return; }
      var rid = S.room && S.room.id;
      root.setAttribute('data-state', 'plan');
      var item = rid && pList.querySelector('[data-room="' + rid + '"]');
      if (item) item.focus({ preventScroll: true });
    }

    function up() {
      var st = root.getAttribute('data-state');
      if (st === 'room' && S.hasPlan) { back(); return; }
      if (st === 'property') { close(); return; }
      if (S.property) { goProperty(); return; }
      close();
    }

    function reserve() {
      if (!S.unit) return;
      var detail = { unit: S.unit, room: S.room, property: S.property, dates: { in: S.dates.in, out: S.dates.out } };
      if (o.onReserve) o.onReserve(S.unit, S.room, detail);
      else global.dispatchEvent(new CustomEvent('stay:reserve', { detail: detail }));
    }

    function buildFor(unit) {
      S.unit = unit;
      S.hasPlan = hasPlan(unit);
      S.rooms = S.hasPlan ? unit.plan.rooms : (unit.gallery || []).map(function (g, i) {
        return { id: 'g' + i, label: g.label || ('Photo ' + (i + 1)), description: g.description || '', image: g.image };
      });
      S.room = null;
      root.setAttribute('data-mode', S.hasPlan ? 'plan' : 'gallery');
      root.setAttribute('data-state', 'plan');
      root.setAttribute('data-single', S.rooms.length < 2 ? 'true' : 'false');
      root.setAttribute('aria-label', (unit.name || 'Stay') + ' layout');

      setTitle(unit.name, unit.island || (S.property && S.property.island));
      backBtn.textContent = S.hasPlan ? o.labels.back : (S.property ? o.labels.backToProperty : o.labels.closeGallery);
      upBtn.textContent = S.property ? o.labels.backToProperty : o.labels.backToStays;

      switcher.textContent = '';
      S.rooms.forEach(function (r) {
        switcher.appendChild(h('button', { type: 'button', class: 'sl-pill', 'data-room': r.id, 'aria-pressed': 'false', text: r.label,
          onclick: function () { switchRoom(r); } }));
      });

      if (!S.hasPlan) return;

      root.style.setProperty('--sl-ar', String(unit.plan.aspect || 1.6));
      planImg.src = unit.plan.image;
      planImg.alt = (unit.name || '') + ' cutaway floor plan';
      hotLayer.textContent = '';
      pList.textContent = '';
      S.rooms.forEach(function (r) {
        var hs = r.hotspot || { x: 0, y: 0, w: 0, h: 0 };
        function hover(on) {
          setHot(r.id, on);
          if (on) {
            pHint.textContent = '';
            pHint.appendChild(h('strong', { text: r.label }));
            pHint.appendChild(document.createTextNode(r.description || ''));
          } else pHint.textContent = o.labels.hint;
        }
        var hot = h('button', { type: 'button', class: 'sl-hot', 'data-room': r.id, 'data-label': r.label || '', 'aria-label': 'View ' + (r.label || 'room'),
          onclick: function () { enterRoom(r); },
          onmouseenter: function () { hover(true); }, onmouseleave: function () { hover(false); },
          onfocus: function () { hover(true); }, onblur: function () { hover(false); } });
        hot.style.left = hs.x + '%'; hot.style.top = hs.y + '%';
        hot.style.width = hs.w + '%'; hot.style.height = hs.h + '%';
        hotLayer.appendChild(hot);

        var item = h('button', { type: 'button', class: 'sl-room-item', 'data-room': r.id, text: r.label || '',
          onclick: function () { enterRoom(r); },
          onmouseenter: function () { hover(true); }, onmouseleave: function () { hover(false); },
          onfocus: function () { hover(true); }, onblur: function () { hover(false); } });
        pList.appendChild(h('li', null, [item]));
      });

      pEyebrow.textContent = unit.floorLabel || unit.island || '';
      pTitle.textContent = unit.name || '';
      pStats.textContent = '';
      [['Bedrooms', unit.beds], ['Baths', unit.baths], ['Interior', unit.sqft ? Number(unit.sqft).toLocaleString(o.locale) + ' sq ft' : null]].forEach(function (s) {
        if (s[1] == null) return;
        pStats.appendChild(h('div', { class: 'sl-stat' }, [h('dt', { text: s[0] }), h('dd', { text: String(s[1]) })]));
      });
      pStats.style.gridTemplateColumns = 'repeat(' + Math.max(1, pStats.children.length) + ', 1fr)';
      if (unit.nightlyRate != null) {
        pRate.textContent = '';
        pRate.appendChild(document.createTextNode(money2(unit.nightlyRate) + ' '));
        pRate.appendChild(h('small', { text: o.labels.perNight }));
        pRate.style.display = ''; pBreak.style.display = '';
        breakdown(unit.nightlyRate);
      } else { pRate.style.display = 'none'; pBreak.style.display = 'none'; }
      pHint.textContent = o.labels.hint;

      S.rooms.forEach(function (r) { if (r.image) { var im = new Image(); im.src = r.image; } });
    }

    function focusables() {
      return Array.prototype.filter.call(root.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])'), function (n) {
        var cs = getComputedStyle(n);
        return !n.disabled && cs.visibility !== 'hidden' && cs.pointerEvents !== 'none' && cs.display !== 'none' && n.getClientRects().length > 0;
      });
    }

    function onKey(e) {
      if (!root.classList.contains('is-open')) return;
      if (e.key === 'Escape') { e.preventDefault(); up(); }
      else if (e.key === 'Tab') {
        var f = focusables();
        if (!f.length) { e.preventDefault(); return; }
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === root)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }

    function open(item, trigger) {
      var prop = isProperty(item);
      if (!prop && !hasPlan(item) && !hasGallery(item)) return;
      clearTimeout(S.timer);
      S.lastFocus = trigger || document.activeElement;
      S.property = null; S.zone = null;
      if (prop) buildProperty(item); else buildFor(item);
      root.classList.add('is-open');
      root.setAttribute('aria-hidden', 'false');
      document.documentElement.style.overflow = 'hidden';
      document.addEventListener('keydown', onKey);
      if (prop || S.hasPlan) closeBtn.focus({ preventScroll: true });
      else enterRoom(S.rooms[0]);
    }

    function close() {
      root.classList.remove('is-open');
      root.setAttribute('aria-hidden', 'true');
      document.documentElement.style.overflow = '';
      document.removeEventListener('keydown', onKey);
      S.token++;
      if (S.lastFocus && S.lastFocus.focus) S.lastFocus.focus({ preventScroll: true });
      S.timer = setTimeout(function () { S.property = null; S.zone = null; root.setAttribute('data-state', 'plan'); }, 450);
    }

    return { open: open, close: close, root: root, setDates: setDates };
  }

  /* ---------- public API ---------- */
  function mount(userOpts) {
    var o = merge(DEFAULTS, userOpts || {});
    var host = typeof o.el === 'string' ? document.querySelector(o.el) : o.el;
    if (!host) throw new Error('StayLayout: mount target not found');
    var viewer = createViewer(o);
    var units = o.units || [];
    renderCards(host, units, o, viewer);
    if (o.dates) viewer.setDates(o.dates.in, o.dates.out);
    return {
      open: function (id) {
        for (var i = 0; i < units.length; i++) if (String(units[i].id) === String(id)) { viewer.open(units[i]); return; }
      },
      close: viewer.close,
      setDates: viewer.setDates,
      update: function (newUnits) { units = newUnits || []; renderCards(host, units, o, viewer); }
    };
  }

  global.StayLayout = { mount: mount };
})(window);
