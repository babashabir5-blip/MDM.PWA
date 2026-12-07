/* =========================================================
   Mid Day Meal Manager
   Offline-first school MDM register, reports and stock ledger.
   ========================================================= */
(function () {
  "use strict";

  const SEED = window.MDM_SEED;
  if (!SEED) {
    document.body.innerHTML =
      "<p style='padding:40px;font-family:sans-serif'>Data file missing. Keep js/data.js next to index.html.</p>";
    return;
  }

  const STORAGE_KEY = "mdm-app-state-v1";
  const MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"];
  const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const VIEW_META = {
    dashboard: { title: "Dashboard", eyebrow: "Mid Day Meal · 2026-27" },
    register: { title: "Daily Register", eyebrow: "Consumption register · Primary & upper primary" },
    report: { title: "Monthly Report", eyebrow: "MPR · Office of the Headmaster" },
    ledger: { title: "Rice Ledger", eyebrow: "Food grain stock · Primary & upper primary" },
    expenditure: { title: "Expenditure", eyebrow: "Cooking cost · Vouchers · Honorarium" },
    bills: { title: "MDM Bills", eyebrow: "Statement · Bills · MDCF · Invoices" },
    enrollment: { title: "Enrollment", eyebrow: "School roll · Classes KG to 8" },
    settings: { title: "Settings", eyebrow: "School profile · Data & backup" },
  };

  const BILL_DEFAULTS = { lifting: 100, cooking: 2000, utensils: 0 };
  const BILL_SHEETS = [
    { key: "statement", label: "Statement" },
    { key: "primary", label: "Primary bill" },
    { key: "upper", label: "Upper primary bill" },
    { key: "mdcf", label: "MDCF" },
    { key: "vouchers", label: "Supplier vouchers" },
  ];
  const REPORT_SHEETS = [
    { key: "mpr", label: "MPR" },
    { key: "mdentry", label: "Monthly data entry" },
  ];

  /* Item catalog behind the MDM Bills voucher sheet. The "share" of each item
     inside its cost pool and the default rates come from the school workbooks;
     the cooking-cost pool for the month is split in these proportions. */
  const INVOICE_CATALOG = [
    {
      key: "pulses", label: "Pulses & eggs", supplier: "BARKAT GENERAL STORE", base: 3140,
      items: [
        { name: "Chola Dal", rate: 100, share: 0.2 },
        { name: "Masor Dal", rate: 100, share: 0.15 },
        { name: "Rajma Dal", rate: 300, share: 0.3 },
        { name: "Nutri", rate: 120, share: 0.15 },
        { name: "Mong Dal", rate: 90, share: 0.15 },
        { name: "Eggs", rate: 75, share: 0.4 },
      ],
    },
    {
      key: "vegetables", label: "Vegetables", supplier: "RANO GROCERY STORE", base: 4596,
      items: [
        { name: "Potato", rate: 25, share: 0.3 },
        { name: "Onion", rate: 30, share: 0.2 },
        { name: "Cauliflower", rate: 40, share: 0.2 },
        { name: "Tomato", rate: 55, share: 0.15 },
        { name: "Beans", rate: 60, share: 0.15 },
        { name: "Carrots", rate: 40, share: 0.15 },
        { name: "Capsicum", rate: 35, share: 0.15 },
        { name: "Spinach", rate: 25, share: 0.1 },
      ],
    },
    {
      key: "oil", label: "Oil & fats", supplier: "BARKAT GENERAL STORE", base: 3140,
      items: [{ name: "Vegetable Oil", rate: 190, share: 1 }],
    },
    {
      key: "salt", label: "Salt & spices", supplier: "BARKAT GENERAL STORE", base: 3140,
      items: [
        { name: "Mirchi Powder", rate: 300, share: 0.5 },
        { name: "Haldi Powder", rate: 250, share: 0.4 },
        { name: "Salt", rate: 30, share: 0.1 },
      ],
    },
    {
      key: "fuel", label: "Fuel", supplier: "BABA GAS AGENCY", base: 4652,
      items: [{ name: "LPG", rate: 75, share: 1 }],
    },
  ];

  /* ---------------------------------------------------------
     Utilities
     --------------------------------------------------------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const n = (v) => {
    const x = Number(v);
    return Number.isFinite(x) ? x : 0;
  };
  const sum = (arr, fn = (x) => x) => arr.reduce((a, x) => a + n(fn(x)), 0);
  const round = (v, d = 2) => {
    const f = Math.pow(10, d);
    return Math.round((n(v) + Number.EPSILON) * f) / f;
  };
  const esc = (v) =>
    String(v == null ? "" : v).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[ch]));

  const fmt = (digits) =>
    new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits, minimumFractionDigits: 0 });

  function num(v, digits = 2) {
    return fmt(digits).format(round(v, digits));
  }
  function money(v, digits = 0) {
    const value = round(v, digits);
    return (value < 0 ? "-" : "") + "₹" + fmt(digits).format(Math.abs(value));
  }
  function moneyExact(v) {
    const value = n(v);
    return (value < 0 ? "-" : "") + "₹" +
      new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(value));
  }
  function moneyShort(v) {
    const value = n(v);
    const sign = value < 0 ? "-" : "";
    const abs = Math.abs(value);
    if (abs >= 10000000) return sign + "₹" + num(abs / 10000000, 2) + " Cr";
    if (abs >= 100000) return sign + "₹" + num(abs / 100000, 2) + " L";
    if (abs >= 1000) return sign + "₹" + num(abs / 1000, 1) + "k";
    return sign + "₹" + num(abs, 0);
  }
  function axisMoney(v) {
    const value = n(v);
    const abs = Math.abs(value);
    if (abs >= 100000) return num(value / 100000, 1) + "L";
    if (abs >= 1000) return num(value / 1000, 0) + "k";
    return num(value, 0);
  }
  function kg(v) {
    return num(v, 2) + " kg";
  }
  function toISO(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + d;
  }
  function parseISO(iso) {
    return new Date(String(iso) + "T00:00:00");
  }
  function fmtDate(iso, opts) {
    if (!iso) return "—";
    return new Intl.DateTimeFormat("en-IN", opts || { day: "numeric", month: "short", year: "numeric" }).format(parseISO(iso));
  }
  function fmtTimestamp(iso) {
    if (!iso) return "";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return "";
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
    }).format(dt);
  }
  function daysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  const NOW = new Date();
  const TODAY = toISO(NOW);
  const TODAY_KEY = TODAY.slice(0, 7);

  /* ---------------------------------------------------------
     Icons
     --------------------------------------------------------- */
  const SV = (d, extra) =>
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    d + (extra || "") + "</svg>";
  const ICON = {
    users: SV('<path d="M16 19v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V19"/><circle cx="9.5" cy="6.5" r="3"/><path d="M17 10a3 3 0 1 0-1.5-5.6M21 19v-1.5a4 4 0 0 0-3-3.8"/>'),
    calendar: SV('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>'),
    money: SV('<path d="M3 7h18v12H3z"/><path d="M3 11h18M16 15h2"/>'),
    bowl: SV('<path d="M4 12h16c0 5-3.6 8-8 8s-8-3-8-8Z"/><path d="M2.5 12h19M9 8c0-1.6 1-2.1 1-3.2M14 8c0-1.6 1-2.1 1-3.2"/>'),
    box: SV('<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>'),
    plus: SV('<path d="M12 5v14M5 12h14"/>'),
    print: SV('<path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5h20v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>'),
    download: SV('<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>'),
    upload: SV('<path d="M12 21V9M7 14l5-5 5 5M5 3h14"/>'),
    edit: SV('<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
    trash: SV('<path d="M3 6h18M8 6V4h8v2M19 6l-1 15H6L5 6M10 11v6M14 11v6"/>'),
    alert: SV('<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5M12 17.5v.5"/>'),
    check: SV('<path d="m4 12 5 5L20 6"/>'),
    arrow: SV('<path d="M5 12h14M13 6l6 6-6 6"/>'),
    refresh: SV('<path d="M3 12a9 9 0 0 1 15.3-6.4L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.3 6.4L3 16M3 21v-5h5"/>'),
    book: SV('<path d="M4 4h7a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H4V4Z"/><path d="M20 4h-4a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h5V4Z"/>'),
    camera: SV('<path d="M4 8h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="14" r="3.5"/>'),
    pin: SV('<path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11Z"/><circle cx="12" cy="10" r="2.5"/>'),
  };

  /* ---------------------------------------------------------
     State
     --------------------------------------------------------- */
  function normalizeVoucher(rawVoucher) {
    if (!rawVoucher || typeof rawVoucher !== "object") return null;
    const items = (Array.isArray(rawVoucher.items) ? rawVoucher.items : [])
      .map((item) => {
        const qty = Math.max(0, round(n(item && item.qty), 2));
        const rate = Math.max(0, round(n(item && item.rate), 2));
        const stored = Math.max(0, round(n(item && item.amount), 2));
        const amount = stored || (qty && rate ? round(qty * rate, 2) : 0);
        return {
          particulars: String((item && item.particulars) || "").trim(),
          qty,
          rate,
          amount,
        };
      })
      .filter((item) => item.particulars || item.amount);
    const amount = items.length ? round(sum(items, (item) => item.amount), 2) : Math.max(0, round(n(rawVoucher.amount), 2));
    return {
      supplier: String(rawVoucher.supplier || "").trim(),
      invoice: String(rawVoucher.invoice == null ? "" : rawVoucher.invoice).trim(),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(rawVoucher.date || "")) ? String(rawVoucher.date) : "",
      amount,
      items,
    };
  }

  function normalizePhoto(raw) {
    if (!raw || typeof raw !== "object") return null;
    const data = typeof raw.data === "string" && /^data:image\/[a-z0-9.+-]+;base64,/i.test(raw.data)
      ? raw.data : "";
    const id = typeof raw.id === "string" && /^[a-z0-9-]{6,48}$/i.test(raw.id) ? raw.id : "";
    if (!data && !id) return null;
    const lat = raw.lat == null ? NaN : Number(raw.lat);
    const lng = raw.lng == null ? NaN : Number(raw.lng);
    const photo = {
      id: id || newPhotoId(),
      lat: Number.isFinite(lat) && Math.abs(lat) <= 90 ? round(lat, 6) : null,
      lng: Number.isFinite(lng) && Math.abs(lng) <= 180 ? round(lng, 6) : null,
      accuracy: Math.max(0, Math.round(n(raw.accuracy))),
      takenAt: /^\d{4}-\d{2}-\d{2}T/.test(String(raw.takenAt || "")) ? String(raw.takenAt) : "",
    };
    /* Older backups embedded the image data in the record. Keep it as a
       fallback so those backups still show their photos. */
    if (data) photo.data = data;
    return photo;
  }

  function normalizeMdEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    const text = (v) => String(v == null ? "" : v).trim();
    const numOrNull = (v) => {
      if (v == null || v === "") return null;
      const value = Number(v);
      return Number.isFinite(value) ? round(Math.max(0, value), 2) : null;
    };
    const titleCase = (v) => {
      const value = String(v || "").toLowerCase();
      return value ? value.charAt(0).toUpperCase() + value.slice(1) : "";
    };
    const funds = {};
    ["balvatika", "primary", "upper", "cook", "mme"].forEach((key) => {
      const fund = raw.funds && typeof raw.funds[key] === "object" ? raw.funds[key] : {};
      funds[key] = { opening: numOrNull(fund.opening), received: numOrNull(fund.received) };
      if (key === "mme") funds[key].expenditure = numOrNull(fund.expenditure);
    });
    const cooks = (Array.isArray(raw.cooks) ? raw.cooks : []).map((cook) => {
      const info = cook && typeof cook === "object" ? cook : {};
      const gender = String(info.gender || "").toUpperCase();
      const category = String(info.category || "").toUpperCase();
      const mode = titleCase(info.mode);
      return {
        gender: gender === "M" || gender === "F" ? gender : "",
        category: ["SC", "ST", "OBC", "GEN"].includes(category) ? category : "",
        mode: mode === "Cash" || mode === "Bank" ? mode : "",
        amount: numOrNull(info.amount),
      };
    });
    const wheat = {};
    ["balvatika", "primary", "upper"].forEach((key) => {
      const grain = raw.wheat && typeof raw.wheat[key] === "object" ? raw.wheat[key] : {};
      wheat[key] = {
        opening: numOrNull(grain.opening),
        received: numOrNull(grain.received),
        consumption: numOrNull(grain.consumption),
      };
    });
    const health = raw.health && typeof raw.health === "object" ? raw.health : {};
    const inspection = raw.inspection && typeof raw.inspection === "object" ? raw.inspection : {};
    const bankMatch = titleCase(raw.bankMatch);
    const inspectionDone = titleCase(inspection.done);
    return {
      kitchen: text(raw.kitchen),
      ngo: text(raw.ngo),
      funds,
      bankMatch: bankMatch === "Yes" || bankMatch === "No" ? bankMatch : "",
      cooks,
      wheat,
      health: {
        ifaBoys: numOrNull(health.ifaBoys),
        ifaGirls: numOrNull(health.ifaGirls),
        screened: numOrNull(health.screened),
        referred: numOrNull(health.referred),
      },
      inspection: {
        done: inspectionDone === "Yes" || inspectionDone === "No" ? inspectionDone : "",
        taskForce: numOrNull(inspection.taskForce),
        district: numOrNull(inspection.district),
        block: numOrNull(inspection.block),
        smc: numOrNull(inspection.smc),
        incidents: numOrNull(inspection.incidents),
      },
    };
  }

  function normalizeMonth(rawMonth) {
    if (!rawMonth || typeof rawMonth !== "object") return null;
    let year = Math.round(n(rawMonth.year));
    let month = Math.round(n(rawMonth.month));
    if (!year || month < 1 || month > 12) {
      const keyMatch = String(rawMonth.key || "").match(/^(\d{4})-(\d{2})$/);
      if (keyMatch) {
        year = Number(keyMatch[1]);
        month = Number(keyMatch[2]);
      }
    }
    if (!year || month < 1 || month > 12) return null;
    return {
      key: year + "-" + String(month).padStart(2, "0"),
      name: MONTH_NAMES[month - 1],
      short: MONTH_SHORT[month - 1],
      year,
      month,
      days: (Array.isArray(rawMonth.days) ? rawMonth.days : [])
        .map((d) => ({
          date: String((d && d.date) || ""),
          primary: Math.max(0, Math.round(n(d && d.primary))),
          upper: Math.max(0, Math.round(n(d && d.upper))),
          photo: normalizePhoto(d && d.photo),
        }))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date))
        .sort((a, b) => a.date.localeCompare(b.date)),
      riceLifted: {
        primary: Math.max(0, n(rawMonth.riceLifted && rawMonth.riceLifted.primary)),
        upper: Math.max(0, n(rawMonth.riceLifted && rawMonth.riceLifted.upper)),
      },
      vouchers: (Array.isArray(rawMonth.vouchers) ? rawMonth.vouchers : [])
        .map(normalizeVoucher)
        .filter(Boolean),
      mdEntry: normalizeMdEntry(rawMonth.mdEntry),
    };
  }

  function catalogDefaultPrices() {
    const prices = {};
    INVOICE_CATALOG.forEach((group) => group.items.forEach((item) => {
      prices[item.name] = item.rate;
    }));
    return prices;
  }

  function defaultSupplierNames() {
    const names = {};
    INVOICE_CATALOG.forEach((group) => { names[group.key] = group.supplier; });
    return names;
  }

  /* Store names can be renamed in Settings or on any generated invoice. */
  function supplierNameFor(key) {
    const saved = state && state.suppliers ? String(state.suppliers[key] || "").trim() : "";
    if (saved) return saved;
    const group = INVOICE_CATALOG.find((g) => g.key === key);
    return group ? group.supplier : "";
  }

  function cookNamesFor(school) {
    const s = school || state.school;
    const count = Math.max(0, Math.round(n(s.cooks)));
    const saved = Array.isArray(s.cookNames) ? s.cookNames : [];
    return Array.from({ length: count }, (_, i) => String(saved[i] || "").trim());
  }

  function cookNameAt(index) {
    const names = cookNamesFor();
    return names[index] || "Cook " + (index + 1);
  }

  function cookNameRows(count, names) {
    const list = Array.isArray(names) ? names : [];
    return Array.from({ length: Math.max(0, count) }, (_, i) =>
      '<div class="cook-name-row"><span class="cook-name-index">' + (i + 1) + "</span>" +
        '<input class="input cook-name-input" data-cook="' + i + '" type="text" value="' +
        esc(list[i] || "") + '" placeholder="Cook ' + (i + 1) + '" aria-label="Name of cook ' +
        (i + 1) + '"></div>').join("");
  }

  /* Prices default to the catalog, then to the rates used in the most recent
     month that has itemised invoices, then to anything the user saved. */
  function resolveInvoicePrices(months, saved) {
    const prices = catalogDefaultPrices();
    const latest = (months || [])
      .filter((m) => m && Array.isArray(m.vouchers) && m.vouchers.length)
      .sort((a, b) => String(b.key).localeCompare(String(a.key)))[0];
    if (latest) {
      latest.vouchers.forEach((voucher) => {
        (voucher.items || []).forEach((item) => {
          if (item && item.particulars && n(item.rate) > 0) prices[item.particulars] = n(item.rate);
        });
      });
    }
    Object.keys(saved || {}).forEach((name) => {
      if (n(saved[name]) > 0) prices[name] = n(saved[name]);
    });
    return prices;
  }

  function hydrate(raw) {
    const seed = clone(SEED);
    delete seed.source;
    seed.billCharges = Object.assign({}, BILL_DEFAULTS, seed.billCharges || {});
    seed.suppliers = Object.assign({}, defaultSupplierNames(), seed.suppliers || {});
    seed.school.cookNames = Array.isArray(seed.school.cookNames)
      ? seed.school.cookNames.map((name) => String(name == null ? "" : name))
      : [];
    seed.months = (seed.months || []).map((month) => Object.assign({}, month, {
      vouchers: (Array.isArray(month.vouchers) ? month.vouchers : [])
        .map(normalizeVoucher)
        .filter(Boolean),
    }));
    seed.invoicePrices = resolveInvoicePrices(seed.months, {});
    if (!raw || !Array.isArray(raw.months) || !raw.school || !raw.rates) return seed;
    const byKey = new Map();
    raw.months.forEach((rm) => {
      const month = normalizeMonth(rm);
      if (month) byKey.set(month.key, month);
    });
    const months = byKey.size
      ? Array.from(byKey.values()).sort((a, b) => a.key.localeCompare(b.key))
      : seed.months;
    const seedVoucherItems = new Map();
    const seedVoucherItemsNoDate = new Map();
    const seedVoucherItemsNoInvoice = new Map();
    seed.months.forEach((month) => {
      month.vouchers.forEach((voucher) => {
        if (!voucher.items.length) return;
        seedVoucherItems.set(
          [month.key, voucher.supplier, voucher.invoice, voucher.date].join("|"),
          voucher.items
        );
        seedVoucherItemsNoDate.set(
          [month.key, voucher.supplier, voucher.invoice].join("|"),
          voucher.items
        );
        seedVoucherItemsNoInvoice.set(
          [month.key, voucher.supplier, round(voucher.amount, 2)].join("|"),
          voucher.items
        );
      });
    });
    months.forEach((month) => {
      month.vouchers.forEach((voucher) => {
        if (voucher.items.length) return;
        const items = seedVoucherItems.get(
          [month.key, voucher.supplier, voucher.invoice, voucher.date].join("|")
        ) || seedVoucherItemsNoDate.get(
          [month.key, voucher.supplier, voucher.invoice].join("|")
        ) || seedVoucherItemsNoInvoice.get(
          [month.key, voucher.supplier, round(voucher.amount, 2)].join("|")
        );
        if (!items) return;
        if (Math.abs(n(voucher.amount) - sum(items, (item) => item.amount)) > 0.005) return;
        voucher.items = clone(items);
      });
    });
    /* Correct legacy vouchers whose date was copied from the workbook template
       (July–September carried 30 June) when they match a seeded invoice. */
    months.forEach((month) => {
      const seedMonth = seed.months.find((m) => m.key === month.key);
      if (!seedMonth) return;
      month.vouchers.forEach((voucher) => {
        if (voucher.date.slice(0, 7) === month.key) return;
        const match = seedMonth.vouchers.find((v) =>
          v.supplier === voucher.supplier && v.invoice === voucher.invoice &&
          Math.abs(n(v.amount) - n(voucher.amount)) < 0.005
        );
        if (match && match.date) voucher.date = match.date;
      });
    });
    const school = Object.assign({}, seed.school, raw.school);
    school.cookNames = Array.isArray(school.cookNames)
      ? school.cookNames.map((name) => String(name == null ? "" : name))
      : [];
    return {
      version: seed.version,
      school,
      suppliers: Object.assign({}, defaultSupplierNames(), seed.suppliers || {}, raw.suppliers || {}),
      rates: {
        primary: Object.assign({}, seed.rates.primary, (raw.rates && raw.rates.primary) || {}),
        upper: Object.assign({}, seed.rates.upper, (raw.rates && raw.rates.upper) || {}),
      },
      enrollment: Array.isArray(raw.enrollment) && raw.enrollment.length ? raw.enrollment : seed.enrollment,
      openingRice: Object.assign({}, seed.openingRice, raw.openingRice || {}),
      billCharges: Object.assign({}, BILL_DEFAULTS, raw.billCharges || {}),
      invoicePrices: resolveInvoicePrices(months, raw.invoicePrices || {}),
      months,
    };
  }

  let storageOK = true;
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return hydrate(JSON.parse(raw));
    } catch (err) {
      storageOK = false;
    }
    return hydrate(null);
  }
  let state = loadState();

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      storageOK = true;
      return true;
    } catch (err) {
      storageOK = false;
      toast("This browser could not save. Use Back up to keep your changes.", "error");
      return false;
    }
  }

  const sortedMonths = () =>
    state.months.slice().sort((a, b) => a.key.localeCompare(b.key));
  const monthByKey = (key) => state.months.find((m) => m.key === key);
  const monthLabel = (m) => m.name + " " + m.year;
  const latestDataMonth = () => {
    const months = sortedMonths();
    const withData = months.filter((m) => m.days.length);
    if (withData.length) return withData[withData.length - 1].key;
    /* A fresh install has no records. Open the current month when it belongs
       to this session, otherwise start at the first month of the session. */
    if (months.some((m) => m.key === TODAY_KEY)) return TODAY_KEY;
    return months.length ? months[0].key : TODAY_KEY;
  };
  const monthExists = (key) => Boolean(monthByKey(key));

  const UI = {
    view: "dashboard",
    registerMonth: latestDataMonth(),
    reportMonth: latestDataMonth(),
    expenditureMonth: latestDataMonth(),
    billsMonth: latestDataMonth(),
    billsSheet: "statement",
    reportSheet: "mpr",
  };

  /* ---------------------------------------------------------
     Calculations
     --------------------------------------------------------- */
  function enrollmentSummary() {
    const rows = state.enrollment || [];
    let primary = 0, upper = 0, boys = 0, girls = 0;
    rows.forEach((r) => {
      const b = n(r.boys), g = n(r.girls);
      boys += b; girls += g;
      if (r.stage === "Upper Primary") upper += b + g;
      else primary += b + g;
    });
    return { primary, upper, total: primary + upper, boys, girls };
  }

  function monthStats(month) {
    const presentP = sum(month.days, (d) => d.primary);
    const presentU = sum(month.days, (d) => d.upper);
    const days = month.days.length;
    const rp = state.rates.primary, ru = state.rates.upper;
    const riceP = presentP * n(rp.ricePerChildKg);
    const riceU = presentU * n(ru.ricePerChildKg);
    const costP = presentP * n(rp.cookingCost);
    const costU = presentU * n(ru.cookingCost);
    const ingredientsP = {
      pulses: presentP * n(rp.pulses),
      vegetables: presentP * n(rp.vegetables),
      oil: presentP * n(rp.oil),
      salt: presentP * n(rp.salt),
      fuel: presentP * n(rp.fuel),
    };
    const ingredientsU = {
      pulses: presentU * n(ru.pulses),
      vegetables: presentU * n(ru.vegetables),
      oil: presentU * n(ru.oil),
      salt: presentU * n(ru.salt),
      fuel: presentU * n(ru.fuel),
    };
    const ingredients = {
      pulses: ingredientsP.pulses + ingredientsU.pulses,
      vegetables: ingredientsP.vegetables + ingredientsU.vegetables,
      oil: ingredientsP.oil + ingredientsU.oil,
      salt: ingredientsP.salt + ingredientsU.salt,
      fuel: ingredientsP.fuel + ingredientsU.fuel,
    };
    const ingredientTotalP = sum(Object.values(ingredientsP));
    const ingredientTotalU = sum(Object.values(ingredientsU));
    const ingredientTotal = ingredientTotalP + ingredientTotalU;
    const honorarium = days > 0 ? n(state.school.cooks) * n(state.school.honorariumPerCook) : 0;
    const vouchersTotal = sum(month.vouchers, (v) => v.amount);
    return {
      days, presentP, presentU, present: presentP + presentU,
      riceP, riceU, rice: riceP + riceU,
      costP, costU, cost: costP + costU,
      ingredients, ingredientsP, ingredientsU,
      ingredientTotal, ingredientTotalP, ingredientTotalU,
      honorarium, totalCost: costP + costU + honorarium,
      vouchersTotal,
      avgChildren: days ? (presentP + presentU) / days : 0,
    };
  }

  /* ---------------------------------------------------------
     Automatic supplier invoices
     --------------------------------------------------------- */
  function invoiceDateFor(month) {
    if (month.key === TODAY_KEY) return TODAY;
    return month.key + "-" + String(daysInMonth(month.year, month.month)).padStart(2, "0");
  }

  function nextInvoiceNumber(supplier, taken, skipKey) {
    let max = 0;
    state.months.forEach((month) => {
      if (skipKey && month.key === skipKey) return;
      month.vouchers.forEach((voucher) => {
        if (String(voucher.supplier || "").trim().toUpperCase() !== supplier.toUpperCase()) return;
        const digits = String(voucher.invoice || "").match(/\d+/);
        if (digits) max = Math.max(max, Number(digits[0]));
      });
    });
    const group = INVOICE_CATALOG.find((g) =>
      g.supplier === supplier || supplierNameFor(g.key) === supplier);
    let next = (max || (group ? group.base : 1000)) + 1;
    while (taken.has(next)) next += 1;
    taken.add(next);
    return String(next);
  }

  /* Split each cooking-cost pool (pulses, vegetables, oil, salt, fuel) across
     its catalog items, exactly like the MDM Bills workbook: amount follows the
     item's share, quantity follows the rate for the month. */
  function invoiceDraft(month, prices) {
    const stats = monthStats(month);
    const groups = INVOICE_CATALOG.map((group) => {
      const pool = n(stats.ingredients[group.key]);
      const totalShare = sum(group.items, (item) => item.share) || 1;
      const items = group.items.map((item) => {
        const amount = round((pool * item.share) / totalShare, 2);
        const rate = n(prices[item.name] != null ? prices[item.name] : item.rate);
        const qty = rate ? round(amount / rate, 2) : 0;
        return { key: item.name, particulars: item.name, qty, rate, amount };
      });
      /* Absorb the paise left over by rounding on the largest line so the
         invoice total matches the cooking-cost pool exactly. */
      const residual = round(pool - sum(items, (item) => item.amount), 2);
      if (items.length && Math.abs(residual) >= 0.01) {
        const largest = items.reduce((a, b) => (b.amount > a.amount ? b : a));
        largest.amount = round(largest.amount + residual, 2);
        largest.qty = largest.rate ? round(largest.amount / largest.rate, 2) : 0;
      }
      return { group, supplier: supplierNameFor(group.key), items };
    });
    const suppliers = [];
    groups.forEach(({ group, supplier, items }) => {
      let entry = suppliers.find((s) => s.supplier === supplier);
      if (!entry) {
        entry = { supplier, keys: [], items: [] };
        suppliers.push(entry);
      }
      entry.keys.push(group.key);
      entry.items.push.apply(entry.items, items);
    });
    suppliers.forEach((entry) => {
      entry.total = round(sum(entry.items, (item) => item.amount), 2);
    });
    return { stats, groups, suppliers };
  }

  function computeLedger() {
    let openP = n(state.openingRice.primary);
    let openU = n(state.openingRice.upper);
    return sortedMonths().map((month) => {
      const stats = monthStats(month);
      const liftP = n(month.riceLifted.primary);
      const liftU = n(month.riceLifted.upper);
      const availP = openP + liftP;
      const availU = openU + liftU;
      const closeP = availP - stats.riceP;
      const closeU = availU - stats.riceU;
      const row = {
        month, stats,
        openP, openU, liftP, liftU, availP, availU, closeP, closeU,
        totalOpen: openP + openU, totalAvail: availP + availU,
        totalClose: closeP + closeU,
      };
      openP = closeP;
      openU = closeU;
      return row;
    });
  }

  /* ---------------------------------------------------------
     Charts
     --------------------------------------------------------- */
  function barChart(items, opts) {
    opts = opts || {};
    const width = 720;
    const height = opts.height || 250;
    const pad = { t: 28, r: 14, b: 42, l: 62 };
    const plotW = width - pad.l - pad.r;
    const plotH = height - pad.t - pad.b;
    const values = items.map((i) => n(i.value));
    let max = Math.max(0, ...values);
    let min = Math.min(0, ...values);
    if (max === min) max = min + 1;
    const span = max - min || 1;
    if (max > 0) max += span * 0.14;
    if (min < 0) min -= span * 0.14;
    if (min >= 0) min = 0;
    if (max <= 0) max = 0;
    const y = (v) => pad.t + plotH - ((v - min) / ((max - min) || 1)) * plotH;

    let grid = "";
    for (let i = 0; i <= 4; i++) {
      const v = min + ((max - min) * i) / 4;
      const yy = y(v);
      grid +=
        '<line x1="' + pad.l + '" y1="' + yy.toFixed(1) + '" x2="' + (width - pad.r) + '" y2="' + yy.toFixed(1) +
        '" stroke="#ece8dd" stroke-width="1"/>' +
        '<text x="' + (pad.l - 9) + '" y="' + (yy + 3.5).toFixed(1) +
        '" text-anchor="end" font-size="10" fill="#8a9188">' +
        esc(opts.axisFormat ? opts.axisFormat(v) : num(v, 0)) + "</text>";
    }

    const step = plotW / Math.max(1, items.length);
    const bw = Math.min(opts.maxBarWidth || 42, step * 0.56);
    const zeroY = y(0);
    const bars = items.map((item, i) => {
      const v = n(item.value);
      const cx = pad.l + step * i + step / 2;
      const yy = y(v);
      const top = Math.min(yy, zeroY);
      const h = Math.max(1, Math.abs(zeroY - yy));
      const fill = v < 0 ? "#b74c38" : opts.color || "#2f6d4f";
      const label = opts.valueFormat ? opts.valueFormat(v) : num(v, 0);
      const labelY = v >= 0 ? top - 7 : top + h + 13;
      return (
        '<rect x="' + (cx - bw / 2).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + bw.toFixed(1) +
        '" height="' + h.toFixed(1) + '" rx="5" fill="' + fill + '">' +
        "<title>" + esc(item.label) + ": " + esc(label) + "</title></rect>" +
        '<text x="' + cx.toFixed(1) + '" y="' + labelY.toFixed(1) +
        '" text-anchor="middle" font-size="10" font-weight="600" fill="#435046">' + esc(label) + "</text>" +
        '<text x="' + cx.toFixed(1) + '" y="' + (height - 14) +
        '" text-anchor="middle" font-size="10" fill="#6e786f">' + esc(item.label) + "</text>"
      );
    }).join("");

    const zeroLine =
      min < 0 && max > 0
        ? '<line x1="' + pad.l + '" y1="' + zeroY.toFixed(1) + '" x2="' + (width - pad.r) + '" y2="' +
          zeroY.toFixed(1) + '" stroke="#b9b2a2" stroke-width="1" stroke-dasharray="3 3"/>'
        : "";

    return (
      '<div class="chart-wrap"><svg viewBox="0 0 ' + width + " " + height +
      '" role="img" aria-label="' + esc(opts.ariaLabel || "Bar chart") + '">' +
      grid + zeroLine + bars + "</svg></div>"
    );
  }

  function donutChart(segments, centerValue, centerLabel) {
    const total = sum(segments, (s) => s.value) || 1;
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    const arcs = segments.map((s) => {
      const length = (n(s.value) / total) * circumference;
      const dash = Math.max(0, length - 2) + " " + (circumference - Math.max(0, length - 2));
      const el =
        '<circle cx="80" cy="80" r="' + radius + '" fill="none" stroke="' + s.color +
        '" stroke-width="18" stroke-dasharray="' + dash + '" stroke-dashoffset="' + (-offset) +
        '" transform="rotate(-90 80 80)"><title>' + esc(s.name) + ": " + esc(s.value) + "</title></circle>";
      offset += length;
      return el;
    }).join("");
    return (
      '<div class="donut-wrap"><svg viewBox="0 0 160 160" role="img" aria-label="' +
      esc(centerLabel) + '"><circle cx="80" cy="80" r="' + radius +
      '" fill="none" stroke="#f0ede5" stroke-width="18"/>' + arcs +
      '</svg><div class="donut-center"><strong>' + esc(centerValue) + "</strong><span>" +
      esc(centerLabel) + "</span></div></div>"
    );
  }

  function monthTabs(activeKey, target) {
    return (
      '<div class="month-tabs" role="tablist" aria-label="Select month">' +
      sortedMonths().map((m) =>
        '<button type="button" class="month-tab ' + (m.key === activeKey ? "active" : "") +
        '" data-action="select-month" data-target="' + target + '" data-month="' + m.key +
        '" role="tab" aria-selected="' + (m.key === activeKey) + '">' + esc(m.short) + "</button>"
      ).join("") +
      "</div>"
    );
  }

  function monthsWithInvoices() {
    return sortedMonths().filter((m) => m.vouchers && m.vouchers.length);
  }

  function invoiceMonthButtons(target) {
    const months = monthsWithInvoices();
    if (!months.length) return "";
    return '<div class="chip-row invoice-month-links">' + months.map((m) =>
      '<button type="button" class="btn btn-sm" data-action="open-invoice-month" data-target="' +
      target + '" data-month="' + m.key + '">' + esc(monthLabel(m)) + "</button>"
    ).join("") + "</div>";
  }

  function printHeader(title, subtitle) {
    return '<div class="print-head">' +
      '<div class="print-head-brand"><strong>' + esc(state.school.name) + "</strong>" +
        "<span>" + esc(state.school.block) + " · " + esc(state.school.region) +
        " · Academic year " + esc(state.school.academicYear) + "</span></div>" +
      '<div class="print-head-title"><h2>' + esc(title) + "</h2><span>" + esc(subtitle) + "</span></div>" +
      '<div class="print-head-meta"><span>School code ' + esc(state.school.schoolCode || "—") + "</span>" +
        "<span>Generated " + esc(fmtDate(TODAY)) + "</span></div>" +
    "</div>";
  }

  function printFileTitle() {
    const monthName = (key) => {
      const month = monthByKey(key);
      return month ? month.name + " " + month.year : "";
    };
    if (UI.view === "register") return "Daily Register " + monthName(UI.registerMonth);
    if (UI.view === "report") {
      const label = UI.reportSheet === "mdentry" ? "Monthly Data Entry" : "Monthly Report";
      return label + " " + monthName(UI.reportMonth);
    }
    if (UI.view === "ledger") return "Rice Ledger " + state.school.academicYear;
    if (UI.view === "bills") {
      const sheet = BILL_SHEETS.find((item) => item.key === UI.billsSheet) || BILL_SHEETS[0];
      return "MDM " + sheet.label + " " + monthName(UI.billsMonth);
    }
    return document.title;
  }

  /* ---------------------------------------------------------
     Dashboard
     --------------------------------------------------------- */
  function renderDashboard() {
    const ledger = computeLedger();
    const serving = ledger.filter((r) => r.stats.days > 0);
    const enr = enrollmentSummary();
    const totalDays = sum(serving, (r) => r.stats.days);
    const totalMeals = sum(serving, (r) => r.stats.present);
    const totalCost = sum(serving, (r) => r.stats.cost);
    const totalHonorarium = sum(serving, (r) => r.stats.honorarium);
    const closing = ledger[ledger.length - 1];
    const last = serving[serving.length - 1] || null;
    const current = monthByKey(TODAY_KEY);
    const currentEmpty = current && current.days.length === 0;
    const entryMonth = defaultRecordMonth();
    const todayInSession = monthExists(TODAY_KEY);
    const deficit = closing.totalClose < -0.005;

    const kpis =
      '<div class="grid-4">' +
        '<article class="kpi"><div class="kpi-top"><span class="kpi-label">Enrollment</span><span class="kpi-icon">' +
          ICON.users + '</span></div><div class="kpi-value">' + num(enr.total, 0) +
          ' <small>children</small></div><div class="kpi-foot">Girls ' + num(enr.girls, 0) +
          " · Boys " + num(enr.boys, 0) + "</div></article>" +
        '<article class="kpi amber"><div class="kpi-top"><span class="kpi-label">Meals served</span><span class="kpi-icon">' +
          ICON.bowl + '</span></div><div class="kpi-value">' + num(totalMeals, 0) +
          ' <small>child-days</small></div><div class="kpi-foot">' + num(totalDays, 0) +
          " serving days</div></article>" +
        '<article class="kpi blue"><div class="kpi-top"><span class="kpi-label">Cooking cost</span><span class="kpi-icon">' +
          ICON.money + '</span></div><div class="kpi-value">' + money(totalCost) +
          '</div><div class="kpi-foot">Honorarium ' + money(totalHonorarium) + " extra</div></article>" +
        '<article class="kpi ' + (deficit ? "red" : "") + '"><div class="kpi-top"><span class="kpi-label">Rice balance</span><span class="kpi-icon">' +
          ICON.box + '</span></div><div class="kpi-value">' + num(closing.totalClose, 1) +
          ' <small>kg</small></div><div class="kpi-foot ' + (deficit ? "warn" : "") + '">Primary ' +
          num(closing.closeP, 1) + " · Upper " + num(closing.closeU, 1) + "</div></article>" +
      "</div>";

    const chartItems = serving.map((r) => ({
      label: r.month.short,
      value: r.stats.cost,
    }));

    const donutSegments = [
      { name: "Primary", value: enr.primary, color: "#2f6d4f" },
      { name: "Upper primary", value: enr.upper, color: "#e08a2f" },
    ];

    const recent = last
      ? last.month.days.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6)
      : [];

    const recentRows = recent.map((d) => {
      const cost = n(d.primary) * n(state.rates.primary.cookingCost) + n(d.upper) * n(state.rates.upper.cookingCost);
      return (
        "<tr><td><div class=\"date-cell\"><strong>" +
        esc(fmtDate(d.date, { day: "numeric", month: "short" })) + "</strong><span>" +
        esc(fmtDate(d.date, { weekday: "long" })) + "</span></div></td>" +
        '<td class="num">' + num(d.primary, 0) + "</td>" +
        '<td class="num">' + num(d.upper, 0) + "</td>" +
        '<td class="num strong">' + money(cost, 2) + "</td></tr>"
      );
    }).join("");

    const snapshotRows = serving.map((r) =>
      "<tr><td><div class=\"date-cell\"><strong>" + esc(r.month.name) + "</strong><span>" +
      num(r.stats.days, 0) + " days</span></div></td>" +
      '<td class="num">' + num(r.stats.present, 0) + "</td>" +
      '<td class="num">' + money(r.stats.cost) + "</td>" +
      '<td class="num ' + (r.totalClose < 0 ? "" : "strong") + '">' + num(r.totalClose, 1) + "</td>" +
      '<td class="row-actions"><button type="button" class="btn btn-sm btn-ghost" data-action="open-report" data-month="' +
      r.month.key + '">Report</button></td></tr>'
    ).join("");

    return (
      '<div class="stack">' +
        '<section class="hero">' +
          '<div class="hero-top"><span class="hero-badge"><span class="dot" style="width:5px;height:5px;border-radius:50%;background:#ffce8f"></span>School register · ' +
            esc(state.school.academicYear) + "</span></div>" +
          "<h2>Mid Day Meal register for " + esc(state.school.shortName) + "</h2>" +
          "<p>Daily meal records, rice stock and monthly progress reports for " + num(enr.total, 0) +
            " children from KG to Class 8.</p>" +
          '<div class="hero-stats">' +
            '<div class="hero-stat"><div class="label">Enrolled</div><div class="value">' + num(enr.total, 0) +
              " <small>children</small></div></div>" +
            '<div class="hero-stat"><div class="label">Serving days</div><div class="value">' + num(totalDays, 0) +
              " <small>this year</small></div></div>" +
            '<div class="hero-stat"><div class="label">Cooking cost</div><div class="value">' + moneyShort(totalCost) +
              "</div></div>" +
            '<div class="hero-stat"><div class="label">Rice balance</div><div class="value">' + num(closing.totalClose, 1) +
              " <small>kg</small></div></div>" +
          "</div>" +
          '<div class="hero-actions">' +
            '<button type="button" class="btn btn-amber" data-action="add-entry" data-month="' + entryMonth + '">' +
              ICON.plus + "<span>" + (todayInSession ? "Record today's meal" : "Record a meal") + "</span></button>" +
            '<button type="button" class="btn" data-action="jump" data-view="report">' + ICON.book +
              "<span>View monthly report</span></button>" +
          "</div>" +
        "</section>" +

        (deficit
          ? '<div class="note"><span>' + ICON.alert + "</span><div><strong>Rice stock is in deficit.</strong> " +
            "The ledger closes at " + kg(closing.totalClose) + ". Record lifted stock in the Rice Ledger to bring the balance up to date.</div></div>"
          : "") +
        (currentEmpty
          ? '<div class="note info"><span>' + ICON.calendar + "</span><div><strong>" + esc(current.name) +
            " has no meal records yet.</strong> Use “Record meal” to add the first serving day, or open the Daily Register.</div></div>"
          : "") +

        kpis +

        '<div class="grid-2">' +
          '<section class="card">' +
            '<div class="card-head"><div class="card-head-main"><h2>Cooking cost by month</h2>' +
              '<p class="card-sub">Primary and upper primary food cost, excluding honorarium</p></div>' +
              '<div class="card-head-actions"><span class="badge">' + (serving.length ? esc(serving[0].month.short) + "–" + esc(serving[serving.length - 1].month.short) : "No data") + "</span></div></div>" +
            '<div class="card-body">' + barChart(chartItems, {
              height: 255, axisFormat: axisMoney, valueFormat: (v) => moneyShort(v),
              ariaLabel: "Monthly cooking cost",
            }) +
              '<div class="chart-legend"><span class="legend-item"><span class="legend-swatch" style="background:#2f6d4f"></span>Cooking cost (₹)</span></div>' +
            "</div>" +
          "</section>" +
          '<section class="card">' +
            '<div class="card-head"><div class="card-head-main"><h2>Enrollment mix</h2>' +
              '<p class="card-sub">School roll by stage</p></div></div>' +
            '<div class="card-body">' +
              '<div class="donut-layout">' +
                donutChart(donutSegments, num(enr.total, 0), "children") +
                '<div class="donut-list">' +
                  '<div class="donut-row"><span class="swatch" style="background:#2f6d4f"></span><span class="name">Primary</span><span class="val">' +
                    num(enr.primary, 0) + '</span><span class="pct">' + num(enr.total ? (enr.primary / enr.total) * 100 : 0, 0) + "%</span></div>" +
                  '<div class="donut-row"><span class="swatch" style="background:#e08a2f"></span><span class="name">Upper primary</span><span class="val">' +
                    num(enr.upper, 0) + '</span><span class="pct">' + num(enr.total ? (enr.upper / enr.total) * 100 : 0, 0) + "%</span></div>" +
                  '<div class="donut-row" style="padding-top:8px;border-top:1px solid #efece3"><span class="name">Girls</span><span class="val">' +
                    num(enr.girls, 0) + '</span><span class="pct">' + num(enr.total ? (enr.girls / enr.total) * 100 : 0, 0) + "%</span></div>" +
                  '<div class="donut-row"><span class="name">Boys</span><span class="val">' + num(enr.boys, 0) +
                    '</span><span class="pct">' + num(enr.total ? (enr.boys / enr.total) * 100 : 0, 0) + "%</span></div>" +
                "</div>" +
              "</div>" +
            "</div>" +
          "</section>" +
        "</div>" +

        '<div class="grid-2">' +
          '<section class="card">' +
            '<div class="card-head"><div class="card-head-main"><h2>Monthly snapshot</h2>' +
              '<p class="card-sub">Serving days, child-days and rice closing balance</p></div></div>' +
            '<div class="card-body flush"><div class="table-wrap"><table class="data compact"><thead><tr>' +
              "<th>Month</th><th class=\"num\">Child-days</th><th class=\"num\">Cooking cost</th><th class=\"num\">Rice close (kg)</th><th></th>" +
            "</tr></thead><tbody>" + (snapshotRows || '<tr><td colspan="5" class="muted">No serving days recorded yet.</td></tr>') +
            "</tbody></table></div></div>" +
          "</section>" +
          '<section class="card">' +
            '<div class="card-head"><div class="card-head-main"><h2>Latest meals</h2>' +
              '<p class="card-sub">' + (last ? esc(monthLabel(last.month)) : "No records") + "</p></div>" +
              '<div class="card-head-actions"><button type="button" class="btn btn-sm" data-action="jump" data-view="register">Open register</button></div></div>' +
            '<div class="card-body flush"><div class="table-wrap"><table class="data compact"><thead><tr>' +
              "<th>Date</th><th class=\"num\">Pry</th><th class=\"num\">Upper</th><th class=\"num\">Cost</th>" +
            "</tr></thead><tbody>" + (recentRows || '<tr><td colspan="4" class="muted">No meals recorded.</td></tr>') +
            "</tbody></table></div></div>" +
          "</section>" +
        "</div>" +
      "</div>"
    );
  }

  /* ---------------------------------------------------------
     Daily register
     --------------------------------------------------------- */
  function renderRegister() {
    const month = monthByKey(UI.registerMonth) || sortedMonths()[0];
    const stats = monthStats(month);
    const rows = month.days.slice().sort((a, b) => a.date.localeCompare(b.date));
    const enr = enrollmentSummary();
    const ledgerRow = computeLedger().find((r) => r.month.key === month.key) || null;
    const rp = state.rates.primary, ru = state.rates.upper;
    const photoCount = rows.filter((d) => d.photo).length;
    const geoCount = rows.filter((d) => d.photo && d.photo.lat != null && d.photo.lng != null).length;

    const tableRows = rows.map((d, index) => {
      const p = n(d.primary), u = n(d.upper);
      const riceP = p * n(rp.ricePerChildKg), riceU = u * n(ru.ricePerChildKg);
      const costP = p * n(rp.cookingCost), costU = u * n(ru.cookingCost);
      const cells = (pv, uv) => '<td class="num">' + num(pv, 2) + '</td><td class="num">' + num(uv, 2) + "</td>";
      const liftCells = index === 0 && ledgerRow
        ? cells(ledgerRow.liftP, ledgerRow.liftU)
        : '<td class="num"></td><td class="num"></td>';
      return (
        "<tr>" +
          '<td class="num">' + (index + 1) + "</td>" +
          '<td><div class="date-cell"><strong>' + esc(fmtDate(d.date, { day: "numeric", month: "short" })) +
            "</strong><span>" + esc(fmtDate(d.date, { weekday: "short" })) + "</span>" +
            (d.photo
              ? '<button type="button" class="photo-chip no-print" data-action="view-photo" data-month="' + month.key +
                '" data-date="' + d.date + '" title="View geo-tagged meal photo">' + ICON.camera + "<span>Photo</span></button>" +
                '<span class="photo-print print-only">' + (d.photo.lat != null ? "Geo-photo ✓" : "Photo ✓") + "</span>"
              : "") +
            "</div></td>" +
          cells(enr.primary, enr.upper) +
          cells(p, u) +
          liftCells +
          cells(riceP, riceU) +
          cells(p * n(rp.pulses), u * n(ru.pulses)) +
          cells(p * n(rp.vegetables), u * n(ru.vegetables)) +
          cells(p * n(rp.oil), u * n(ru.oil)) +
          cells(p * n(rp.salt), u * n(ru.salt)) +
          cells(p * n(rp.fuel), u * n(ru.fuel)) +
          cells(costP, costU) +
          '<td class="num strong">' + num(costP + costU, 2) + "</td>" +
          '<td class="row-actions no-print">' +
            '<button type="button" class="btn btn-icon" title="Edit ' + esc(d.date) +
              '" aria-label="Edit meal on ' + esc(d.date) + '" data-action="edit-entry" data-month="' + month.key +
              '" data-date="' + d.date + '">' + ICON.edit + "</button> " +
            '<button type="button" class="btn btn-icon" title="Delete ' + esc(d.date) +
              '" aria-label="Delete meal on ' + esc(d.date) + '" data-action="delete-entry" data-month="' + month.key +
              '" data-date="' + d.date + '">' + ICON.trash + "</button>" +
          "</td>" +
        "</tr>"
      );
    }).join("");

    const groupHeads = ["Students on roll", "Students present", "Rice lifted (kg)", "Rice consumed (kg)",
      "Pulses (₹)", "Vegetables (₹)", "Oil &amp; fats (₹)", "Salt &amp; condiments (₹)", "Fuel (₹)", "Total (₹)"];
    const groupHeadRow = groupHeads.map((label) =>
      '<th class="num" colspan="2">' + label + "</th>").join("");
    const subHeadRow = groupHeads.map(() => '<th class="num">Pry</th><th class="num">Mid</th>').join("");

    const totalCell = (v, digits = 2) => '<td class="num">' + num(v, digits) + "</td>";
    const wbCols = '<colgroup><col class="wb-sno"><col class="wb-date">' +
      Array(20).fill('<col class="wb-num">').join("") +
      '<col class="wb-grand"><col class="wb-actions"></colgroup>';

    const positionRows = ledgerRow ? [
      ["Opening balance", ledgerRow.openP, ledgerRow.openU],
      ["Lifted during month", ledgerRow.liftP, ledgerRow.liftU],
      ["Total available", ledgerRow.availP, ledgerRow.availU],
      ["Rice utilised during month", ledgerRow.stats.riceP, ledgerRow.stats.riceU],
      ["Closing balance", ledgerRow.closeP, ledgerRow.closeU],
    ].map(([label, pv, uv]) =>
      "<tr><td>" + esc(label) + "</td>" + totalCell(pv) + totalCell(uv) +
      '<td class="num strong">' + num(pv + uv, 2) + "</td></tr>"
    ).join("") : "";

    return (
      '<div class="stack">' +
        printHeader("Daily consumption register", monthLabel(month)) +
        '<div class="section-head no-print"><div><h2>Daily consumption register</h2>' +
          "<p>Workbook layout: roll, presence, rice and ingredient-wise cooking cost for every serving day.</p></div>" +
          '<div class="spacer"></div>' +
          '<button type="button" class="btn no-print" data-action="export-register">' + ICON.download + "Export CSV</button>" +
          '<button type="button" class="btn no-print" data-action="download-pdf">' + ICON.print + "Download PDF</button>" +
          '<button type="button" class="btn btn-primary no-print" data-action="add-entry" data-month="' + month.key + '">' +
            ICON.plus + "Add / update day</button></div>" +

        '<section class="card">' +
          '<div class="card-head no-print" style="align-items:center"><div class="card-head-main">' + monthTabs(month.key, "register") + "</div>" +
            '<div class="card-head-actions"><span class="badge ' + (stats.days ? "" : "grey") + '">' +
              (stats.days ? stats.days + " serving days" : "No records") + "</span></div></div>" +
          '<div class="card-body">' +
            '<div class="chip-row">' +
              '<span class="chip">' + ICON.calendar + "Days <strong>" + num(stats.days, 0) + "</strong></span>" +
              '<span class="chip">' + ICON.users + "Present <strong>" + num(stats.present, 0) + "</strong></span>" +
              '<span class="chip">' + ICON.bowl + "Rice <strong>" + num(stats.rice, 2) + " kg</strong></span>" +
              '<span class="chip">' + ICON.money + "Cooking cost <strong>" + money(stats.cost) + "</strong></span>" +
              '<span class="chip" title="Meal photos attached to this month\'s records">' + ICON.camera +
                "Photos <strong>" + num(photoCount, 0) + "</strong> of " + num(rows.length, 0) + " days" +
                (photoCount ? " · GPS <strong>" + num(geoCount, 0) + "</strong>" : "") + "</span>" +
            "</div>" +
          "</div>" +
          (stats.days
            ? '<div class="card-body flush"><div class="table-wrap"><table class="data compact workbook-table">' + wbCols + '<thead><tr>' +
                '<th rowspan="2">S.No</th><th rowspan="2">Working date</th>' + groupHeadRow +
                '<th class="num" rowspan="2">Grand total (₹)</th><th class="no-print" rowspan="2"></th>' +
              "</tr><tr>" + subHeadRow + "</tr></thead><tbody>" + tableRows + "</tbody><tfoot><tr>" +
                '<td colspan="2">Month total</td>' +
                totalCell(enr.primary, 0) + totalCell(enr.upper, 0) +
                totalCell(stats.presentP, 0) + totalCell(stats.presentU, 0) +
                totalCell(ledgerRow ? ledgerRow.liftP : 0) + totalCell(ledgerRow ? ledgerRow.liftU : 0) +
                totalCell(stats.riceP) + totalCell(stats.riceU) +
                totalCell(stats.ingredientsP.pulses) + totalCell(stats.ingredientsU.pulses) +
                totalCell(stats.ingredientsP.vegetables) + totalCell(stats.ingredientsU.vegetables) +
                totalCell(stats.ingredientsP.oil) + totalCell(stats.ingredientsU.oil) +
                totalCell(stats.ingredientsP.salt) + totalCell(stats.ingredientsU.salt) +
                totalCell(stats.ingredientsP.fuel) + totalCell(stats.ingredientsU.fuel) +
                totalCell(stats.costP) + totalCell(stats.costU) +
                '<td class="num">' + num(stats.cost, 2) + '</td><td class="no-print"></td>' +
              "</tr></tfoot></table></div>" +
              '<p class="table-hint">Ingredient and fuel columns are the rupee share of the cooking cost; rice is in kilograms. All 23 workbook columns are shown.</p></div>' +
              (ledgerRow
                ? '<div class="card-body"><h3 class="subhead">Rice position for ' + esc(monthLabel(month)) + "</h3>" +
                  '<div class="table-wrap"><table class="data compact rice-position-table"><thead><tr>' +
                    "<th>Rice position</th><th class=\"num\">Primary (kg)</th><th class=\"num\">Upper primary (kg)</th><th class=\"num\">Total (kg)</th>" +
                  "</tr></thead><tbody>" + positionRows + "</tbody></table></div></div>"
                : "")
            : '<div class="empty"><div class="empty-icon">' + ICON.bowl + "</div><h3>No meals recorded for " +
              esc(month.name) + "</h3><p>Add the serving days for this month. Presence defaults to the full school roll of " +
              num(enr.total, 0) + " children.</p><button type=\"button\" class=\"btn btn-primary\" data-action=\"add-entry\" data-month=\"" +
              month.key + '">' + ICON.plus + "Record the first day</button></div>") +
        "</section>" +
      "</div>"
    );
  }

  /* ---------------------------------------------------------
     Monthly progress report (MPR)
     --------------------------------------------------------- */
  function buildMprRows(monthKey) {
    const ledger = computeLedger();
    const index = Math.max(0, ledger.findIndex((r) => r.month.key === monthKey));
    const row = ledger[index] || ledger[ledger.length - 1];
    const enr = enrollmentSummary();
    const pre = Math.min(n(state.school.prePrimaryEnrollment), enr.primary);
    const primaryOnly = Math.max(0, enr.primary - pre);
    const sharePre = enr.primary ? pre / enr.primary : 0;
    const sharePri = enr.primary ? primaryOnly / enr.primary : 0;
    const progress = ledger.slice(0, index + 1);
    const progDays = sum(progress, (r) => r.stats.days);
    const progCostP = sum(progress, (r) => r.stats.costP);
    const progCostU = sum(progress, (r) => r.stats.costU);
    const days = row.stats.days;

    const stage = (sno, label, enrolment, opening, lifted, utilized, beneficiaries, avgChildren, amount, progAmount, className, isTotal) => ({
      sno, label, enrolment, schoolsTotal: isTotal ? "" : "1", schoolsCovered: isTotal ? "" : "1",
      opening, lifted,
      available: opening + lifted,
      utilized,
      balance: opening + lifted - utilized,
      beneficiaries,
      days, avgChildren,
      progDays,
      amount, progAmount, className,
    });

    const preRow = stage("1", "Pre-Primary", pre, row.openP * sharePre, row.liftP * sharePre,
      row.stats.riceP * sharePre, pre, days ? (row.stats.presentP * sharePre) / days : 0,
      row.stats.costP * sharePre, progCostP * sharePre, "", false);
    const priRow = stage("2", "Primary", primaryOnly, row.openP * sharePri, row.liftP * sharePri,
      row.stats.riceP * sharePri, primaryOnly, days ? (row.stats.presentP * sharePri) / days : 0,
      row.stats.costP * sharePri, progCostP * sharePri, "", false);
    const totalPri = stage("", "TOTAL (Pre-Primary+Primary)", enr.primary, row.openP, row.liftP,
      row.stats.riceP, enr.primary, days ? row.stats.presentP / days : 0,
      row.stats.costP, progCostP, "total-row", true);
    const upper = stage("3", "Upper Primary", enr.upper, row.openU, row.liftU,
      row.stats.riceU, enr.upper, days ? row.stats.presentU / days : 0,
      row.stats.costU, progCostU, "", false);
    const grand = stage("", "Grand Total (Pre-Primary+Primary) + Upper Primary", enr.total,
      row.openP + row.openU, row.liftP + row.liftU, row.stats.rice,
      enr.total, row.stats.avgChildren, row.stats.cost, progCostP + progCostU, "grand-row", true);

    return { month: row.month, row, rows: [preRow, priRow, totalPri, upper, grand], progDays, stats: row.stats };
  }

  function renderMprSheet(month) {
    const data = buildMprRows(month.key);
    const m = data.month;
    const bodyRows = data.rows.map((r) =>
      "<tr class=\"" + r.className + "\">" +
        "<td>" + esc(r.sno) + "</td>" +
        "<td class=\"strong\">" + esc(r.label) + "</td>" +
        '<td class="num">' + num(r.enrolment, 0) + "</td>" +
        '<td class="num">' + esc(r.schoolsTotal) + "</td>" +
        '<td class="num">' + esc(r.schoolsCovered) + "</td>" +
        '<td class="num">' + num(r.opening, 2) + "</td>" +
        '<td class="num">' + num(r.lifted, 2) + "</td>" +
        '<td class="num">' + num(r.available, 2) + "</td>" +
        '<td class="num">' + num(r.utilized, 2) + "</td>" +
        '<td class="num">' + num(r.balance, 2) + "</td>" +
        '<td class="num">' + num(r.beneficiaries, 0) + "</td>" +
        '<td class="num">' + num(r.days, 0) + "</td>" +
        '<td class="num">' + num(r.avgChildren, 1) + "</td>" +
        '<td class="num">' + num(r.progDays, 0) + "</td>" +
        '<td class="num">' + money(r.amount) + "</td>" +
        '<td class="num">' + money(r.progAmount) + "</td>" +
      "</tr>"
    ).join("");
    const colNo = (value) => value ? '<span class="col-no">' + value + "</span>" : "";

    return '<section class="card mpr-card mpr" id="mpr-report">' +
      '<div class="mpr-head">' +
        '<div class="office">Office of the Headmaster</div>' +
        "<h2>" + esc(state.school.name) + "</h2>" +
        "<p>Monthly Progress Report for the month of " + esc(m.name) + "-" + esc(m.year) + "</p>" +
      "</div>" +
      '<div class="mpr-meta"><span>Academic year: ' + esc(state.school.academicYear) +
        "</span><span>Block: " + esc(state.school.block) + "</span><span>Schools: 1 (1 covered)</span><span>Generated: " +
        esc(fmtDate(TODAY)) + "</span></div>" +
      (data.stats.days === 0
        ? '<div class="note info" style="margin-bottom:14px">No meals were served in this month. Opening and closing rice balances are carried forward.</div>'
        : "") +
      '<div class="table-wrap"><table class="data mpr-table"><colgroup>' +
        '<col class="c-sno"><col class="c-stage"><col class="c-enrol"><col class="c-schools"><col class="c-covered">' +
        '<col class="c-rice"><col class="c-rice"><col class="c-rice"><col class="c-rice"><col class="c-rice">' +
        '<col class="c-ben"><col class="c-days"><col class="c-avg">' +
        '<col class="c-prog"><col class="c-amt"><col class="c-pamt"></colgroup><thead><tr>' +
        '<th rowspan="2">' + colNo(1) + 'S.No</th><th rowspan="2">' + colNo(2) + 'Stage</th>' +
        '<th class="num" rowspan="2">' + colNo(3) + 'Enrolment</th>' +
        '<th class="num" rowspan="2">' + colNo(4) + 'Total no. of schools</th>' +
        '<th class="num" rowspan="2">' + colNo(5) + 'Schools covered</th>' +
        '<th class="num" rowspan="2">' + colNo(6) + 'Opening balance (OB)<span class="th-unit">kg</span></th>' +
        '<th class="num" rowspan="2">' + colNo(7) + 'Lifted during the month<span class="th-unit">kg</span></th>' +
        '<th class="num" rowspan="2">' + colNo(8) + 'Available<span class="th-unit">kg</span></th>' +
        '<th class="num" rowspan="2">' + colNo(9) + 'Utilized during the month<span class="th-unit">kg</span></th>' +
        '<th class="num" rowspan="2">' + colNo(10) + 'Balance at the end of month<span class="th-unit">kg</span></th>' +
        '<th class="num" rowspan="2">' + colNo(11) + 'No. of beneficiaries covered</th>' +
        '<th class="num" rowspan="2">' + colNo(12) + 'Avg. no. of days MDM served</th>' +
        '<th class="num" rowspan="2">' + colNo(13) + 'Avg. no. of children covered</th>' +
        '<th class="num" rowspan="2">Progressive total days</th>' +
        '<th class="num" rowspan="2">Total amount for the month<span class="th-unit">₹</span></th>' +
        '<th class="num" rowspan="2">Progressive total amount<span class="th-unit">₹</span></th>' +
      "</tr></thead><tbody>" + bodyRows + "</tbody></table></div>" +
      '<div class="mpr-sign">' +
        '<div><div class="line"></div>Checked / verified by dealing assistant</div>' +
        '<div><div class="line"></div>Signature in-charge MDM</div>' +
        '<div><div class="line"></div>Headmaster with seal</div>' +
      "</div>" +
      '<p class="mpr-foot">Columns 1–13 follow the MDM MPR workbook. Rice figures are kilograms; amounts are cooking cost for the month, with honorarium shown in the bills. ' +
        "Available stock equals opening plus lifted; pre-primary children are reported within the primary enrolment.</p>" +
    "</section>";
  }

  function renderReport() {
    const sheet = REPORT_SHEETS.some((item) => item.key === UI.reportSheet) ? UI.reportSheet : "mpr";
    const month = monthByKey(UI.reportMonth) || sortedMonths()[0];
    const isEntry = sheet === "mdentry";
    const tabs = REPORT_SHEETS.map((item) =>
      '<button type="button" class="sheet-tab ' + (item.key === sheet ? "active" : "") +
      '" data-action="report-sheet" data-sheet="' + item.key + '" role="tab" aria-selected="' +
      (item.key === sheet) + '">' + esc(item.label) + "</button>").join("");
    const body = isEntry ? renderMonthlyDataEntry(month) : renderMprSheet(month);
    return (
      '<div class="stack">' +
        '<div class="toolbar no-print"><div class="section-head" style="margin:0"><div><h2>' +
          (isEntry ? "Monthly data entry" : "Monthly progress report") + "</h2><p>" +
          (isEntry
            ? "PM POSHAN School Monthly Data Capture Format, with Bal Vatika shown as pre-primary."
            : "Official MPR layout with the workbook's numbered columns, rice position and progressive totals.") +
          "</p></div></div>" +
          '<div class="spacer"></div>' +
          (!isEntry ? '<button type="button" class="btn" data-action="export-mpr">' + ICON.download + "Export CSV</button>" : "") +
          '<button type="button" class="btn" data-action="download-pdf">' + ICON.print + "Download PDF</button>" +
          '<button type="button" class="btn btn-primary" data-action="print">' + ICON.print +
            (isEntry ? "Print form" : "Print report") + "</button></div>" +
        '<div class="no-print">' + monthTabs(month.key, "report") + "</div>" +
        '<div class="sheet-tabs no-print" role="tablist" aria-label="Monthly report sheet">' + tabs + "</div>" +
        body +
      "</div>"
    );
  }

  function renderMonthlyDataEntry(month) {
    const s = state.school;
    const stats = monthStats(month);
    const ledger = ledgerFor(month);
    const enr = enrollmentSummary();
    const md = month.mdEntry || {};
    const funds = md.funds || {};
    const wheat = md.wheat || {};
    const health = md.health || {};
    const inspection = md.inspection || {};
    const cooks = Math.max(0, Math.round(n(s.cooks)));
    const pre = Math.min(n(s.prePrimaryEnrollment), enr.primary);
    const primaryOnly = Math.max(0, enr.primary - pre);
    const sharePre = enr.primary ? pre / enr.primary : 0;
    const sharePri = enr.primary ? primaryOnly / enr.primary : 0;
    const split = (total) => {
      const bal = round(n(total) * sharePre, 2);
      return { bal, primary: round(n(total) - bal, 2) };
    };
    const splitMeals = (total) => {
      const bal = Math.round(n(total) * sharePre);
      return { bal, primary: Math.max(0, Math.round(n(total)) - bal) };
    };
    const meals = splitMeals(stats.presentP);
    const cost = split(stats.costP);
    const rice = split(stats.riceP);
    const openRice = split(ledger ? ledger.openP : 0);
    const liftRice = split(ledger ? ledger.liftP : 0);
    const closeRice = split(ledger ? ledger.closeP : 0);

    const options = (values, selected) => values.map((value) =>
      '<option value="' + esc(value) + '"' + (String(selected || "") === value ? " selected" : "") + ">" +
      (value ? esc(value) : "—") + "</option>").join("");
    const moneyCell = (value) => value == null ? "—" : moneyExact(value);
    const qtyCell = (value) => value == null ? "—" : num(value, 2);
    const checkRow = (labels, isChecked) => '<div class="md-options">' + labels.map((label) =>
      '<span class="md-option">' + (isChecked(label) ? "☑" : "☐") + " " + esc(label) + "</span>").join("") + "</div>";
    const typeText = String(s.schoolType || "Government").toLowerCase();
    const typeChecks = checkRow(["Government", "Local Body", "EGS/AIE Centers", "NCLP", "Madras / Maqtab"], (label) => {
      if (label === "Madras / Maqtab") return /madras|maqtab/.test(typeText);
      return typeText.includes(label.toLowerCase());
    });
    const categoryText = String(s.category || "Primary with Upper Primary");
    const categoryChecks = checkRow(["Primary", "Upper Primary", "Primary with Upper Primary"],
      (label) => label === categoryText);

    const fundRows = [
      { key: "balvatika", label: "Cooking Cost - Bal Vatika (Pre-primary)", expenditure: cost.bal },
      { key: "primary", label: "Cooking Cost - Primary", expenditure: cost.primary },
      { key: "upper", label: "Cooking Cost - Upper Primary", expenditure: stats.costU },
      { key: "cook", label: "Cook Cum Helper", expenditure: stats.honorarium },
      { key: "mme", label: "School Expenses - MME Expenses", expenditure: null },
    ];
    const moneyInput = (name, value) =>
      '<input class="md-input num" name="' + name + '" type="number" min="0" step="0.01" value="' +
      (value == null ? "" : value) + '">';
    const fundHtml = fundRows.map((row) => {
      const saved = funds[row.key] || {};
      const opening = saved.opening == null ? null : n(saved.opening);
      const received = saved.received == null ? null : n(saved.received);
      const expenditure = row.key === "mme"
        ? (saved.expenditure == null ? null : n(saved.expenditure))
        : row.expenditure;
      const closing = (opening == null && received == null)
        ? null
        : round((opening || 0) + (received || 0) - (expenditure || 0), 2);
      return "<tr><td>" + esc(row.label) + "</td>" +
        '<td class="num">' + moneyInput("fund-" + row.key + "-opening", opening) + "</td>" +
        '<td class="num">' + moneyInput("fund-" + row.key + "-received", received) + "</td>" +
        '<td class="num">' + (row.key === "mme"
          ? moneyInput("fund-mme-expenditure", expenditure)
          : moneyCell(expenditure)) + "</td>" +
        '<td class="num">' + moneyCell(closing) + "</td></tr>";
    }).join("");

    const cookHtml = Array.from({ length: Math.max(4, cooks) }, (_, i) => {
      const saved = (Array.isArray(md.cooks) ? md.cooks[i] : null) || {};
      const name = i < cooks ? cookNameAt(i) : "";
      const amount = saved.amount != null ? n(saved.amount) : (i < cooks ? n(s.honorariumPerCook) : null);
      return '<tr data-cook-row="' + i + '"><td class="num">' + (i + 1) + "</td>" +
        "<td>" + (name ? esc(name) : "—") + "</td>" +
        '<td><select class="md-select" name="cook-' + i + '-gender">' + options(["", "M", "F"], saved.gender) + "</select></td>" +
        '<td><select class="md-select" name="cook-' + i + '-category">' + options(["", "SC", "ST", "OBC", "GEN"], saved.category) + "</select></td>" +
        '<td><select class="md-select" name="cook-' + i + '-mode">' + options(["", "Cash", "Bank"], saved.mode) + "</select></td>" +
        '<td class="num"><input class="md-input num" name="cook-' + i + '-amount" type="number" min="0" step="0.01" value="' +
          (amount == null ? "" : amount) + '"></td></tr>';
    }).join("");

    const grainStages = [
      { key: "balvatika", label: "Bal Vatika", rice: { opening: openRice.bal, received: liftRice.bal, consumption: rice.bal } },
      { key: "primary", label: "Primary", rice: { opening: openRice.primary, received: liftRice.primary, consumption: rice.primary } },
      { key: "upper", label: "Upper Primary", rice: {
        opening: ledger ? n(ledger.openU) : 0,
        received: ledger ? n(ledger.liftU) : 0,
        consumption: stats.riceU,
      } },
    ];
    const grainHtml = grainStages.map((stage) => {
      const saved = wheat[stage.key] || {};
      const wOpen = saved.opening == null ? null : n(saved.opening);
      const wRecv = saved.received == null ? null : n(saved.received);
      const wUse = saved.consumption == null ? null : n(saved.consumption);
      const wClose = (wOpen == null && wRecv == null && wUse == null)
        ? null : round((wOpen || 0) + (wRecv || 0) - (wUse || 0), 2);
      const rClose = round(stage.rice.opening + stage.rice.received - stage.rice.consumption, 2);
      return '<tr><td rowspan="2" class="strong">' + esc(stage.label) + '</td><td>Wheat</td>' +
          '<td class="num">' + moneyInput("wheat-" + stage.key + "-opening", wOpen) + "</td>" +
          '<td class="num">' + moneyInput("wheat-" + stage.key + "-received", wRecv) + "</td>" +
          '<td class="num">' + moneyInput("wheat-" + stage.key + "-consumption", wUse) + "</td>" +
          '<td class="num">' + qtyCell(wClose) + "</td></tr>" +
        '<tr><td>Rice</td><td class="num">' + num(stage.rice.opening, 2) + "</td>" +
          '<td class="num">' + num(stage.rice.received, 2) + "</td>" +
          '<td class="num">' + num(stage.rice.consumption, 2) + "</td>" +
          '<td class="num">' + num(rClose, 2) + "</td></tr>";
    }).join("");

    const healthRows = [
      ["No. of children from class 1 to 8 who had received 4 IFA tablets (Boys)", "health-ifa-boys", health.ifaBoys],
      ["No. of children from class 1 to 8 who had received 4 IFA tablets (Girls)", "health-ifa-girls", health.ifaGirls],
      ["No. of children screened by mobile health (RBSK) team", "health-screened", health.screened],
      ["No. of children referred by mobile health (RBSK) team", "health-referred", health.referred],
    ];
    const healthHtml = healthRows.map(([label, name, value]) =>
      "<tr><td>" + esc(label) + '</td><td class="num"><input class="md-input num" name="' + name +
      '" type="number" min="0" step="1" value="' + (value == null ? "" : value) + '"></td></tr>').join("");

    const inspectionRows = [
      ["By Members of Task Force", "inspection-task-force", inspection.taskForce],
      ["By District Officials", "inspection-district", inspection.district],
      ["By Block/Taluka Level Officials", "inspection-block", inspection.block],
      ["By SMC Members", "inspection-smc", inspection.smc],
    ];
    const inspectionHtml = inspectionRows.map(([label, name, value]) =>
      "<tr><td>" + esc(label) + '</td><td class="num"><input class="md-input num" name="' + name +
      '" type="number" min="0" step="1" value="' + (value == null ? "" : value) + '"></td></tr>').join("");

    return '<form id="mdentry-form">' +
      '<section class="card bill-card mdentry-card" id="mdentry-sheet">' +
        '<div class="bill-head"><div class="bill-org">Pradhan Mantri Poshan Shakti Nirman (PM POSHAN)</div>' +
          '<h2>School Monthly Data Capture Format (MDCF)</h2>' +
          '<p>Monthly data entry for <strong>' + esc(month.name + " " + month.year) + "</strong></p></div>" +
        '<p class="mdentry-note"><strong>Instructions:</strong> Keep the following registers while filling this form — ' +
          '1) Enrollment Register, 2) Account / Bank Passbook, 3) Cook details, 4) Food grain stock register.</p>' +

        '<h3 class="bill-sub">1. School details</h3>' +
        '<div class="table-wrap"><table class="data compact mdentry-table md-school-table"><tbody>' +
          '<tr><th>Month-Year</th><td>' + esc(month.name + " " + month.year) + '</td>' +
            '<th>UDISE Code</th><td>' + esc(s.schoolCode || "—") + '</td>' +
            '<th>School Name</th><td>' + esc(s.name) + '</td></tr>' +
          '<tr><th>Type</th><td colspan="5">' + typeChecks + '</td></tr>' +
          '<tr><th>Category</th><td colspan="5">' + categoryChecks + '</td></tr>' +
          '<tr><th>State / UT</th><td>' + esc(s.region || "—") + '</td><th>District</th><td>' + esc(s.district || "—") +
            '</td><th>Block / NP</th><td>' + esc(s.block) + '</td></tr>' +
          '<tr><th>Village / Ward</th><td>' + esc(s.village || "—") + '</td>' +
            '<th>Kitchen Type</th><td><input class="md-input" name="md-kitchen" value="' + esc(md.kitchen || "") + '" placeholder="—"></td>' +
            '<th>NGO / SHG</th><td><input class="md-input" name="md-ngo" value="' + esc(md.ngo || "") + '" placeholder="—"></td></tr>' +
          '<tr><th>Enrolment</th><td colspan="5">' + num(enr.total, 0) + ' children <span class="muted">(' +
            num(enr.primary, 0) + ' primary including ' + num(pre, 0) + ' Bal Vatika; ' + num(enr.upper, 0) +
            ' upper primary)</span></td></tr>' +
        '</tbody></table></div>' +

        '<h3 class="bill-sub">2. Meals availed status</h3>' +
        '<table class="data compact bill-table mdentry-table"><thead><tr><th>Particulars</th>' +
          '<th class="num">Bal Vatika<span class="th-unit">pre-primary</span></th><th class="num">Primary</th>' +
          '<th class="num">Upper Primary</th></tr></thead><tbody>' +
          '<tr><td>Number of school days during the month</td><td class="num">' + num(stats.days, 0) +
            '</td><td class="num">' + num(stats.days, 0) + '</td><td class="num">' + num(stats.days, 0) + '</td></tr>' +
          '<tr><td>Actual number of days MDM served</td><td class="num">' + num(stats.days, 0) +
            '</td><td class="num">' + num(stats.days, 0) + '</td><td class="num">' + num(stats.days, 0) + '</td></tr>' +
          '<tr class="total-row"><td>Total meals served during the month</td><td class="num">' + num(meals.bal, 0) +
            '</td><td class="num">' + num(meals.primary, 0) + '</td><td class="num">' + num(stats.presentU, 0) + '</td></tr>' +
        '</tbody></table>' +
        '<p class="bill-foot">Bal Vatika is the pre-primary share of the primary attendance (' + num(pre, 0) +
          ' of ' + num(enr.primary, 0) + ' primary children).</p>' +

        '<h3 class="bill-sub">3. Fund details (₹)</h3>' +
        '<div class="table-wrap"><table class="data compact bill-table mdentry-table"><thead><tr>' +
          '<th>Component</th><th class="num">Opening Balance</th><th class="num">Received during the Month</th>' +
          '<th class="num">Expenditure during the Month</th><th class="num">Closing Balance</th></tr></thead><tbody>' +
          fundHtml +
          '<tr><td colspan="4" class="strong">Whether the sum of above closing balances matches with Bank Account Closing Balance</td>' +
            '<td><select class="md-select" name="md-bank-match">' + options(["", "Yes", "No"], md.bankMatch) + '</select></td></tr>' +
        '</tbody></table></div>' +
        '<p class="bill-foot">Cooking cost and cook-cum-helper expenditure are calculated from the register. Enter opening and received amounts from the bank passbook; closing balances are calculated.</p>' +

        '<h3 class="bill-sub">4. Cook cum helper payment details</h3>' +
        '<div class="table-wrap"><table class="data compact bill-table mdentry-table"><thead><tr>' +
          '<th>S.No.</th><th>Cook Name</th><th>Gender (M/F)</th><th>Category (SC/ST/OBC/GEN)</th>' +
          '<th>Payment Mode (Cash/Bank)</th><th class="num">Amount Received during Month (₹)</th></tr></thead><tbody>' +
          cookHtml +
        '</tbody></table></div>' +

        '<h3 class="bill-sub">5. Food grains details (kg)</h3>' +
        '<div class="table-wrap"><table class="data compact bill-table mdentry-table foodgrain-table"><thead><tr>' +
          '<th>Category</th><th>Food Item</th><th class="num">Opening Balance</th>' +
          '<th class="num">Received during the Month</th><th class="num">Consumption during the Month</th>' +
          '<th class="num">Closing Balance</th></tr></thead><tbody>' +
          grainHtml +
        '</tbody></table></div>' +
        '<p class="bill-foot">Rice balances come from the Rice Ledger. Enter wheat stock from the food grain register; closing balances are calculated.</p>' +

        '<h3 class="bill-sub">6. Children health status</h3>' +
        '<table class="data compact mdentry-table"><tbody>' + healthHtml + '</tbody></table>' +

        '<h3 class="bill-sub">7. School inspection</h3>' +
        '<table class="data compact mdentry-table"><tbody>' +
          '<tr><td>School inspection done during the month</td><td><select class="md-select" name="inspection-done">' +
            options(["", "Yes", "No"], inspection.done) + '</select></td></tr>' +
          inspectionHtml +
          '<tr><td>Number of Untoward Incidents Occurred</td><td class="num"><input class="md-input num" name="inspection-incidents" type="number" min="0" step="1" value="' +
            (inspection.incidents == null ? "" : inspection.incidents) + '"></td></tr>' +
        '</tbody></table>' +

        '<div class="bill-sign mdcf-sign">' +
          '<div><span class="bill-line"></span>Signature of the SMC Chairperson / Gram Pradhan</div>' +
          '<div><span class="bill-line"></span>Signature of Head Teacher</div>' +
        '</div>' +
        '<div class="mdentry-actions no-print"><button type="submit" class="btn btn-primary">' + ICON.check +
          "Save monthly data</button></div>" +
      "</section></form>";
  }

  /* ---------------------------------------------------------
     Rice ledger
     --------------------------------------------------------- */
  function renderLedger() {
    const ledger = computeLedger();
    const first = ledger[0];
    const last = ledger[ledger.length - 1];
    const totalLifted = sum(ledger, (r) => r.liftP + r.liftU);
    const totalUsed = sum(ledger, (r) => r.stats.rice);
    const opening = first.totalOpen;
    const deficit = last.totalClose < -0.005;

    const summary =
      '<div class="grid-4">' +
        '<article class="kpi"><div class="kpi-top"><span class="kpi-label">Year opening</span><span class="kpi-icon">' +
          ICON.calendar + '</span></div><div class="kpi-value">' + num(opening, 1) + ' <small>kg</small></div><div class="kpi-foot">As on ' +
          esc(fmtDate(first.month.key + "-01", { day: "numeric", month: "short" })) + "</div></article>" +
        '<article class="kpi amber"><div class="kpi-top"><span class="kpi-label">Rice lifted</span><span class="kpi-icon">' +
          ICON.upload + '</span></div><div class="kpi-value">' + num(totalLifted, 1) + ' <small>kg</small></div><div class="kpi-foot">Across ' +
          num(ledger.length, 0) + " months</div></article>" +
        '<article class="kpi blue"><div class="kpi-top"><span class="kpi-label">Rice utilised</span><span class="kpi-icon">' +
          ICON.bowl + '</span></div><div class="kpi-value">' + num(totalUsed, 1) + ' <small>kg</small></div><div class="kpi-foot">' +
          num(sum(ledger, (r) => r.stats.present), 0) + " child-days</div></article>" +
        '<article class="kpi ' + (deficit ? "red" : "") + '"><div class="kpi-top"><span class="kpi-label">Closing balance</span><span class="kpi-icon">' +
          ICON.box + '</span></div><div class="kpi-value">' + num(last.totalClose, 1) + ' <small>kg</small></div><div class="kpi-foot ' +
          (deficit ? "warn" : "") + '">' + esc(last.month.name) + " · Primary " + num(last.closeP, 1) + " / Upper " + num(last.closeU, 1) +
          "</div></article>" +
      "</div>";

    const chart = barChart(ledger.map((r) => ({ label: r.month.short, value: r.totalClose })), {
      height: 240, color: "#2f6d4f", axisFormat: (v) => num(v, 0),
      valueFormat: (v) => num(v, 1), ariaLabel: "Closing rice balance by month",
    });

    const rows = ledger.map((r) => {
      const badge = !r.stats.days && !r.liftP && !r.liftU
        ? '<span class="badge grey">No activity</span>'
        : r.totalClose < -0.005
          ? '<span class="badge red">Deficit</span>'
          : '<span class="badge">In hand</span>';
      return (
        "<tr>" +
          '<td><div class="date-cell"><strong>' + esc(r.month.name) + "</strong><span>" + esc(r.month.year) + "</span></div></td>" +
          '<td class="num">' + num(r.openP, 2) + "</td>" +
          '<td class="num">' + num(r.liftP, 2) + "</td>" +
          '<td class="num">' + num(r.stats.riceP, 2) + "</td>" +
          '<td class="num ' + (r.closeP < 0 ? "" : "strong") + '">' + num(r.closeP, 2) + "</td>" +
          '<td class="num">' + num(r.openU, 2) + "</td>" +
          '<td class="num">' + num(r.liftU, 2) + "</td>" +
          '<td class="num">' + num(r.stats.riceU, 2) + "</td>" +
          '<td class="num ' + (r.closeU < 0 ? "" : "strong") + '">' + num(r.closeU, 2) + "</td>" +
          '<td class="num strong">' + num(r.totalClose, 2) + "</td>" +
          "<td>" + badge + "</td>" +
          '<td class="row-actions no-print"><button type="button" class="btn btn-sm" data-action="edit-lifting" data-month="' + r.month.key +
            '">' + ICON.edit + "Lifted</button></td>" +
        "</tr>"
      );
    }).join("");

    return (
      '<div class="stack">' +
        printHeader("Rice stock ledger", "Academic year " + state.school.academicYear + " · All figures in kilograms") +
        '<div class="section-head no-print"><div><h2>Rice stock ledger</h2>' +
          "<p>Opening balance, stock lifted, utilisation and closing balance carried month to month.</p></div>" +
          '<div class="spacer"></div>' +
          '<button type="button" class="btn no-print" data-action="export-ledger">' + ICON.download + "Export CSV</button>" +
          '<button type="button" class="btn no-print" data-action="download-pdf">' + ICON.print + "Download PDF</button></div>" +
        summary +
        '<div class="grid-2">' +
          '<section class="card"><div class="card-head"><div class="card-head-main"><h2>Closing balance by month</h2>' +
            '<p class="card-sub">Negative bars are deficits carried into the next month</p></div></div>' +
            '<div class="card-body">' + chart + "</div></section>" +
          '<section class="card"><div class="card-head"><div class="card-head-main"><h2>How the balance works</h2>' +
            '<p class="card-sub">Food grain held for the mid day meal</p></div></div><div class="card-body">' +
            '<div class="bars">' +
              '<div class="bar-row"><span class="bar-name">Opening balance</span><div class="bar-track"><div class="bar-fill" style="width:100%;background:#8b9a8e"></div></div><span class="bar-value">' + num(opening, 1) + "</span></div>" +
              '<div class="bar-row"><span class="bar-name">+ Lifted</span><div class="bar-track"><div class="bar-fill" style="width:100%;background:#e08a2f"></div></div><span class="bar-value">' + num(totalLifted, 1) + "</span></div>" +
              '<div class="bar-row"><span class="bar-name">− Utilised</span><div class="bar-track"><div class="bar-fill" style="width:100%;background:#3e6b8a"></div></div><span class="bar-value">' + num(totalUsed, 1) + "</span></div>" +
              '<div class="bar-row"><span class="bar-name">= Closing</span><div class="bar-track"><div class="bar-fill" style="width:100%;background:' + (deficit ? "#b74c38" : "#2f6d4f") + '"></div></div><span class="bar-value">' + num(last.totalClose, 1) + "</span></div>" +
            "</div>" +
            '<div class="note ' + (deficit ? "" : "green") + '" style="margin-top:18px"><span>' + (deficit ? ICON.alert : ICON.check) +
              "</span><div>" + (deficit
                ? "<strong>Stock is short by " + kg(Math.abs(last.totalClose)) + ".</strong> Add the rice lifted during the month to update the ledger."
                : "<strong>The ledger is balanced.</strong> Closing stock is " + kg(last.totalClose) + " as on " + esc(fmtDate(last.month.key + "-01", { month: "long", year: "numeric" })) + ".")
              + "</div></div>" +
            '<p class="form-note" style="margin-top:12px">Rice norms: 100 g per primary child and 150 g per upper primary child per meal. A negative closing balance is carried forward as a deficit.</p>' +
          "</div></section>" +
        "</div>" +
        '<section class="card"><div class="card-head"><div class="card-head-main"><h2>Month-wise stock</h2>' +
          '<p class="card-sub">All figures in kilograms</p></div></div>' +
          '<div class="card-body flush"><div class="table-wrap"><table class="data"><thead>' +
            '<tr><th rowspan="2">Month</th><th class="num" colspan="4">Primary</th><th class="num" colspan="4">Upper primary</th>' +
            '<th class="num" rowspan="2">Total close</th><th rowspan="2">Status</th><th rowspan="2" class="no-print"></th></tr>' +
            '<tr><th class="num">Opening</th><th class="num">Lifted</th><th class="num">Used</th><th class="num">Closing</th>' +
            '<th class="num">Opening</th><th class="num">Lifted</th><th class="num">Used</th><th class="num">Closing</th></tr>' +
          "</thead><tbody>" + rows + "</tbody><tfoot><tr>" +
            '<td>Year to date</td><td class="num">—</td><td class="num">' + num(sum(ledger, (r) => r.liftP), 2) +
            '</td><td class="num">' + num(sum(ledger, (r) => r.stats.riceP), 2) + '</td><td class="num">—</td>' +
            '<td class="num">—</td><td class="num">' + num(sum(ledger, (r) => r.liftU), 2) + '</td><td class="num">' +
            num(sum(ledger, (r) => r.stats.riceU), 2) + '</td><td class="num">—</td><td class="num">' +
            num(last.totalClose, 2) + "</td><td></td><td class=\"no-print\"></td></tr></tfoot></table></div>" +
          '<p class="table-scroll-hint">Swipe the table sideways to see all columns.</p></div></section>' +
      "</div>"
    );
  }

  /* ---------------------------------------------------------
     Expenditure
     --------------------------------------------------------- */
  function renderExpenditure() {
    const month = monthByKey(UI.expenditureMonth) || sortedMonths()[0];
    const stats = monthStats(month);
    const ledger = computeLedger().filter((r) => r.stats.days > 0);
    const variance = stats.vouchersTotal - stats.cost;
    const reconciled = month.vouchers.length > 0 && Math.abs(variance) < 1;
    const ingredientRows = [
      ["Pulses", stats.ingredients.pulses],
      ["Vegetables", stats.ingredients.vegetables],
      ["Oil & fats", stats.ingredients.oil],
      ["Salt & condiments", stats.ingredients.salt],
      ["Fuel", stats.ingredients.fuel],
    ];
    const maxIng = Math.max(1, ...ingredientRows.map((r) => r[1]));
    const bars = ingredientRows.map(([label, value]) =>
      '<div class="bar-row"><span class="bar-name">' + esc(label) + '</span><div class="bar-track"><div class="bar-fill" style="width:' +
      ((value / maxIng) * 100).toFixed(1) + '%"></div></div><span class="bar-value">' + money(value) + "</span></div>"
    ).join("");

    const voucherRows = month.vouchers.map((v, index) => {
      const items = Array.isArray(v.items) ? v.items : [];
      const itemLines = items.length
        ? items.map((item) =>
            '<span class="voucher-item-line">' + esc(item.particulars || "Item") +
            (item.qty ? ' <em>' + num(item.qty, 2) + " × " + moneyExact(item.rate) + "</em>" : "") + "</span>"
          ).join("")
        : '<span class="voucher-item-line muted">As per supplier invoice</span>';
      return "<tr>" +
        '<td><div class="date-cell"><strong>' + esc(v.supplier || "Supplier") + "</strong><span>Invoice " +
          esc(v.invoice || "—") + "</span></div></td>" +
        '<td class="nowrap">' + (v.date ? esc(fmtDate(v.date, { day: "numeric", month: "short", year: "numeric" })) : "—") + "</td>" +
        '<td class="voucher-items-cell">' + itemLines + "</td>" +
        '<td class="num strong">' + moneyExact(v.amount) + "</td>" +
        '<td class="row-actions no-print">' +
          '<button type="button" class="btn btn-icon" title="Edit invoice ' + esc(v.invoice || "") +
            '" aria-label="Edit invoice" data-action="edit-invoice" data-month="' + month.key +
            '" data-index="' + index + '">' + ICON.edit + "</button> " +
          '<button type="button" class="btn btn-icon" title="Delete invoice ' + esc(v.invoice || "") +
            '" aria-label="Delete invoice" data-action="delete-invoice" data-month="' + month.key +
            '" data-index="' + index + '">' + ICON.trash + "</button>" +
        "</td></tr>";
    }).join("");

    const trend = ledger.map((r) => ({ label: r.month.short, value: r.stats.totalCost }));

    return (
      '<div class="stack">' +
        '<div class="section-head"><div><h2>Expenditure &amp; vouchers</h2>' +
          "<p>Cooking cost, honourarium and supplier invoices for the selected month.</p></div>" +
          '<div class="spacer"></div>' +
          '<button type="button" class="btn" data-action="export-all-invoices">' + ICON.download + "All invoices</button>" +
          '<div class="select-wrap"><select class="select" data-target="expenditure" aria-label="Select month">' +
          sortedMonths().map((m) => '<option value="' + m.key + '"' + (m.key === month.key ? " selected" : "") + ">" +
            esc(monthLabel(m)) + "</option>").join("") + "</select></div></div>" +

        '<div class="grid-4">' +
          '<article class="kpi"><div class="kpi-top"><span class="kpi-label">Cooking cost</span><span class="kpi-icon">' +
            ICON.money + '</span></div><div class="kpi-value">' + money(stats.cost) + '</div><div class="kpi-foot">' +
            num(stats.days, 0) + " days · " + num(stats.present, 0) + " child-days</div></article>" +
          '<article class="kpi amber"><div class="kpi-top"><span class="kpi-label">Honorarium</span><span class="kpi-icon">' +
            ICON.users + '</span></div><div class="kpi-value">' + money(stats.honorarium) + '</div><div class="kpi-foot">' +
            num(state.school.cooks, 0) + " cooks × " + money(state.school.honorariumPerCook) + "</div></article>" +
          '<article class="kpi blue"><div class="kpi-top"><span class="kpi-label">Total outlay</span><span class="kpi-icon">' +
            ICON.book + '</span></div><div class="kpi-value">' + money(stats.totalCost) + '</div><div class="kpi-foot">Cooking + honourarium</div></article>' +
          '<article class="kpi"><div class="kpi-top"><span class="kpi-label">Invoices</span><span class="kpi-icon">' +
            ICON.download + '</span></div><div class="kpi-value">' + money(stats.vouchersTotal) + '</div><div class="kpi-foot">' +
            (reconciled ? "Reconciled with cooking cost" : (month.vouchers.length ? "Variance " + money(variance) : "No invoices recorded")) +
            "</div></article>" +
        "</div>" +

        '<section class="card"><div class="card-head"><div class="card-head-main"><h2>Supplier invoices</h2>' +
          '<p class="card-sub">' + (month.vouchers.length ? month.vouchers.length + " invoice(s) for " + esc(month.name) : "No invoices recorded for " + esc(month.name)) + "</p></div>" +
          '<div class="card-head-actions">' +
            (month.vouchers.length ? '<span class="badge ' + (reconciled ? "" : "amber") + '">' +
              (reconciled ? "Reconciled" : "Variance " + money(variance)) + "</span>" +
              '<button type="button" class="btn btn-sm" data-action="export-invoices" data-month="' + month.key + '">' +
              ICON.download + "CSV</button>" : "") +
            '<button type="button" class="btn btn-sm btn-primary" data-action="add-invoice" data-month="' + month.key + '">' +
              ICON.plus + "Add invoice</button>" +
            '<button type="button" class="btn btn-sm" data-action="generate-invoices" data-month="' + month.key + '" title="Build the three supplier invoices from this month\'s register">' +
              ICON.refresh + "Generate</button></div></div>" +
          '<div class="card-body flush">' +
            (month.vouchers.length
              ? '<div class="table-wrap"><table class="data compact"><thead><tr><th>Supplier</th><th>Date</th><th>Particulars</th><th class="num">Amount</th><th class="no-print"></th></tr></thead><tbody>' +
                voucherRows + '</tbody><tfoot><tr><td colspan="3">Total</td><td class="num">' + moneyExact(stats.vouchersTotal) + '</td><td class="no-print"></td></tr></tfoot></table></div>'
              : '<div class="empty" style="padding:28px 20px"><div class="empty-icon">' + ICON.book +
                "</div><h3>No invoices yet</h3><p>" +
                (monthsWithInvoices().length
                  ? "No supplier invoices are recorded for " + esc(monthLabel(month)) +
                    ". Itemised invoices are available for other months:"
                  : "No supplier invoices are recorded for " + esc(monthLabel(month)) +
                    ". Add the first invoice to itemise purchases.") +
                "</p>" + invoiceMonthButtons("expenditure") +
                '<div style="margin-top:16px"><button type="button" class="btn btn-primary" data-action="add-invoice" data-month="' +
                month.key + '">' + ICON.plus + "Add invoice</button> " +
                '<button type="button" class="btn" data-action="generate-invoices" data-month="' + month.key + '">' +
                ICON.refresh + "Generate from register</button></div></div>") +
          "</div></section>" +

        '<div class="grid-2 expenditure-lower">' +
          '<section class="card"><div class="card-head"><div class="card-head-main"><h2>Where the cooking cost goes</h2>' +
            '<p class="card-sub">Ingredient value for ' + esc(monthLabel(month)) + "</p></div>" +
            '<div class="card-head-actions"><span class="badge">' + money(stats.cost) + "</span></div></div>" +
            '<div class="card-body"><div class="bars">' + bars + "</div>" +
            '<div class="note green" style="margin-top:18px"><span>' + ICON.book + "</span><div>Primary cooking cost is " +
              moneyExact(state.rates.primary.cookingCost) + " per child per day; upper primary is " +
              moneyExact(state.rates.upper.cookingCost) + ". Rice is supplied as food grain and shown in the Rice Ledger.</div></div>" +
            "</div></section>" +
          '<section class="card"><div class="card-head"><div class="card-head-main"><h2>Monthly outlay</h2>' +
            '<p class="card-sub">Cooking cost plus honourarium, months with serving days</p></div></div>' +
            '<div class="card-body">' + barChart(trend, {
              height: 240, axisFormat: axisMoney, valueFormat: (v) => moneyShort(v), ariaLabel: "Monthly total expenditure",
            }) + "</div></section>" +
        "</div>" +
      "</div>"
    );
  }

  /* ---------------------------------------------------------
     MDM Bills — statement, conversion bills, MDCF and invoices
     --------------------------------------------------------- */
  function amountInWords(value) {
    const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
      "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
    const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
    const under100 = (x) => x < 20 ? ones[x] : tens[Math.floor(x / 10)] + (x % 10 ? " " + ones[x % 10] : "");
    const under1000 = (x) => {
      let out = "";
      if (x >= 100) {
        out += ones[Math.floor(x / 100)] + " Hundred";
        x %= 100;
        if (x) out += " ";
      }
      if (x) out += under100(x);
      return out;
    };
    const integerWords = (x) => {
      if (!x) return "Zero";
      const parts = [];
      const crore = Math.floor(x / 10000000);
      const lakh = Math.floor((x % 10000000) / 100000);
      const thousand = Math.floor((x % 100000) / 1000);
      const rest = x % 1000;
      if (crore) parts.push(integerWords(crore) + " Crore");
      if (lakh) parts.push(under100(lakh) + " Lakh");
      if (thousand) parts.push(under100(thousand) + " Thousand");
      if (rest) parts.push(under1000(rest));
      return parts.join(" ");
    };
    const abs = Math.abs(n(value));
    let rupees = Math.floor(abs);
    let paise = Math.round((abs - rupees) * 100);
    if (paise === 100) {
      rupees += 1;
      paise = 0;
    }
    let out = "Rupees " + integerWords(rupees);
    if (paise) out += " and " + under100(paise) + " Paise";
    return out + " Only";
  }

  function ledgerFor(month) {
    return computeLedger().find((r) => r.month.key === month.key) || null;
  }

  function billHead(subtitle) {
    return '<div class="bill-head"><div class="bill-org">Office of the Headmaster</div>' +
      "<h2>" + esc(state.school.name) + "</h2><p>" + subtitle + "</p></div>";
  }

  function billSign() {
    return '<div class="bill-sign">' +
      '<div><span class="bill-line"></span>Checked / verified by dealing assistant</div>' +
      '<div><span class="bill-line"></span>Signature in-charge MDM</div>' +
      '<div><span class="bill-line"></span>Headmaster with seal</div>' +
    "</div>";
  }

  function billCharges() {
    const b = state.billCharges || BILL_DEFAULTS;
    return { lifting: n(b.lifting), cooking: n(b.cooking), utensils: n(b.utensils) };
  }

  function renderBillStatement(month) {
    const stats = monthStats(month);
    const ledger = ledgerFor(month);
    const enr = enrollmentSummary();
    const rows = month.days.slice().sort((a, b) => a.date.localeCompare(b.date));

    const dailyRows = rows.map((d) => {
      const p = n(d.primary), u = n(d.upper);
      return "<tr><td>" + esc(fmtDate(d.date, { day: "2-digit", month: "short" })) + "</td>" +
        '<td class="num">' + num(p, 0) + '</td><td class="num">' + num(u, 0) + '</td>' +
        '<td class="num">' + num(p * n(state.rates.primary.ricePerChildKg), 2) + '</td>' +
        '<td class="num">' + num(u * n(state.rates.upper.ricePerChildKg), 2) + "</td></tr>";
    }).join("");

    const expenseRows = [
      ["Cooking cost @ " + moneyExact(state.rates.primary.cookingCost) + " per child (Primary)", stats.costP],
      ["Cooking cost @ " + moneyExact(state.rates.upper.cookingCost) + " per child (Upper primary)", stats.costU],
    ];
    const cooks = Math.max(0, Math.round(n(state.school.cooks)));
    for (let i = 1; i <= cooks; i++) {
      expenseRows.push(["Honorarium to " + cookNameAt(i - 1) + " @ " + moneyExact(state.school.honorariumPerCook) + " per month",
        n(state.school.honorariumPerCook)]);
    }
    const expenseMarkup = expenseRows.map((r) =>
      "<tr><td>" + esc(r[0]) + '</td><td class="num">' + moneyExact(r[1]) + "</td></tr>").join("");

    const riceBlock = (title, open, lift, used, close) =>
      '<h3 class="bill-sub">' + title + "</h3>" +
      '<table class="bill-lines">' +
        "<tr><td>1. Opening balance as on 1 " + esc(month.name) + "</td><td>" + num(open, 2) + " kg</td></tr>" +
        "<tr><td>2. Rice lifted during the month</td><td>" + num(lift, 2) + " kg</td></tr>" +
        "<tr><td>3. Total rice available (1 + 2)</td><td>" + num(open + lift, 2) + " kg</td></tr>" +
        "<tr><td>4. Total rice consumed during the month</td><td>" + num(used, 2) + " kg</td></tr>" +
        '<tr class="strong"><td>5. Closing balance (3 − 4)</td><td>' + num(close, 2) + " kg</td></tr>" +
      "</table>";

    const primaryRows = state.enrollment.filter((r) => r.stage !== "Upper Primary");
    const upperRows = state.enrollment.filter((r) => r.stage === "Upper Primary");
    const classRow = (r) => "<tr><td>" + esc(r.class) + '</td><td class="num">' + num(r.boys, 0) +
      '</td><td class="num">' + num(r.girls, 0) + '</td><td class="num">' + num(n(r.boys) + n(r.girls), 0) + "</td></tr>";
    const totalRow = (label, list, cls) => "<tr class=\"" + cls + "\"><td>" + label + '</td><td class="num">' +
      num(sum(list, (r) => r.boys), 0) + '</td><td class="num">' + num(sum(list, (r) => r.girls), 0) +
      '</td><td class="num">' + num(sum(list, (r) => n(r.boys) + n(r.girls)), 0) + "</td></tr>";

    return '<section class="card bill-card" id="bill-sheet">' +
      billHead("MID DAY MEALS STATEMENT — For the month of <strong>" + esc(month.name) + " " + esc(month.year) + "</strong>") +
      '<div class="bill-statement">' +
        '<div class="bill-pane">' +
          '<h3 class="bill-sub">Achievement — meals served</h3>' +
          '<table class="data compact bill-table achievement"><thead><tr>' +
            '<th rowspan="2">Date</th><th class="num" colspan="2">No. of students covered</th>' +
            '<th class="num" colspan="2">Rice consumed (kg)</th>' +
          "</tr><tr><th class=\"num\">Primary</th><th class=\"num\">Upper primary</th>" +
            '<th class="num">Primary</th><th class="num">Upper primary</th></tr></thead><tbody>' +
            dailyRows +
          "</tbody><tfoot><tr><td>" + num(stats.days, 0) + " days</td>" +
            '<td class="num">' + num(stats.presentP, 0) + '</td><td class="num">' + num(stats.presentU, 0) + '</td>' +
            '<td class="num">' + num(stats.riceP, 2) + '</td><td class="num">' + num(stats.riceU, 2) + "</td>" +
          "</tr></tfoot></table>" +
        "</div>" +
        '<div class="bill-pane">' +
          '<h3 class="bill-sub">Expenditure details</h3>' +
          '<table class="bill-lines">' + expenseMarkup + "</table>" +
          riceBlock("(A) Food grains — rice position, primary stage", ledger ? ledger.openP : 0,
            ledger ? ledger.liftP : 0, stats.riceP, ledger ? ledger.closeP : 0) +
          riceBlock("(B) Food grains — rice position, upper primary stage", ledger ? ledger.openU : 0,
            ledger ? ledger.liftU : 0, stats.riceU, ledger ? ledger.closeU : 0) +
          '<h3 class="bill-sub">Roll statement</h3>' +
          '<table class="data compact bill-table roll-table"><thead><tr>' +
            "<th>Class</th><th class=\"num\">Boys</th><th class=\"num\">Girls</th><th class=\"num\">Total</th>" +
          "</tr></thead><tbody>" +
            primaryRows.map(classRow).join("") +
            totalRow("Total Primary", primaryRows, "total-row") +
            upperRows.map(classRow).join("") +
            totalRow("Total Upper Primary", upperRows, "total-row") +
            "<tr class=\"grand-row\"><td>Grand Total (Primary &amp; Upper Primary)</td>" +
              '<td class="num">' + num(enr.boys, 0) + '</td><td class="num">' + num(enr.girls, 0) +
              '</td><td class="num strong">' + num(enr.total, 0) + "</td></tr>" +
          "</tbody></table>" +
        "</div>" +
      "</div>" +
      billSign() +
    "</section>";
  }

  function renderConversionBill(month, stage) {
    const upper = stage === "upper";
    const stats = monthStats(month);
    const ledger = ledgerFor(month);
    const enr = enrollmentSummary();
    const rate = upper ? state.rates.upper : state.rates.primary;
    const ing = upper ? stats.ingredientsU : stats.ingredientsP;
    const total = upper ? stats.costU : stats.costP;
    const beneficiaries = upper ? enr.upper : enr.primary;
    const charges = billCharges();
    const grand = total + charges.utensils + charges.lifting + charges.cooking;
    const open = ledger ? (upper ? ledger.openU : ledger.openP) : 0;
    const lifted = ledger ? (upper ? ledger.liftU : ledger.liftP) : 0;
    const used = upper ? stats.riceU : stats.riceP;
    const close = ledger ? (upper ? ledger.closeU : ledger.closeP) : open + lifted - used;
    const stageLabel = upper ? "Upper Primary" : "Primary";
    const riceLine = (label, value, cls) =>
      "<tr" + (cls ? ' class="' + cls + '"' : "") + "><td>" + label + "</td>" +
      '<td class="num"></td><td class="num">' + num(value, 2) + '</td><td class="num"></td></tr>';
    const colNo = (value) => '<span class="col-no">' + value + "</span>";

    return '<section class="card bill-card" id="bill-sheet">' +
      billHead("Statement showing cost incurred on conversion / cooking charges on a/c of MDM for the month of <strong>" +
        esc(month.name) + " " + esc(month.year) + "</strong> — " + stageLabel) +
      '<div class="table-wrap"><table class="data compact bill-table conversion-table"><colgroup>' +
        '<col class="cc-days"><col class="cc-ben"><col class="cc-ing"><col class="cc-ing"><col class="cc-ing">' +
        '<col class="cc-salt"><col class="cc-fuel"><col class="cc-blank"><col class="cc-blank">' +
        '<col class="cc-total"><col class="cc-util"><col class="cc-lift"><col class="cc-cook"><col class="cc-grand">' +
        "</colgroup><thead><tr>" +
        '<th rowspan="2">' + colNo(1) + "No. of working days</th>" +
        '<th rowspan="2">' + colNo(2) + "No. of beneficiaries for the month</th>" +
        '<th class="num" colspan="12">Cooking charges @ ' + moneyExact(rate.cookingCost) + "/- per student per day</th>" +
      "</tr><tr>" +
        '<th class="num">' + colNo(3) + "Pulses</th>" +
        '<th class="num">' + colNo(4) + "Vegetables</th>" +
        '<th class="num">' + colNo(5) + "Oil / fats</th>" +
        '<th class="num">' + colNo(6) + "Salt, spices &amp; other condiments</th>" +
        '<th class="num">' + colNo(7) + "Fuel charges</th>" +
        '<th class="num cc-blank">' + colNo(8) + "&nbsp;</th>" +
        '<th class="num cc-blank">' + colNo(9) + "&nbsp;</th>" +
        '<th class="num">' + colNo(10) + "Total 3+4+5+6+7+8+9</th>" +
        '<th class="num">' + colNo(11) + "Cost of utensils</th>" +
        '<th class="num">' + colNo(12) + "Lifting charges</th>" +
        '<th class="num">' + colNo(13) + "Cooking charges</th>" +
        '<th class="num">' + colNo(14) + "Grand total 10+11+12+13</th>" +
      "</tr></thead><tbody><tr>" +
        '<td class="num">' + num(stats.days, 0) + '</td><td class="num">' + num(beneficiaries, 0) + "</td>" +
        '<td class="num">' + num(ing.pulses, 2) + '</td><td class="num">' + num(ing.vegetables, 2) + "</td>" +
        '<td class="num">' + num(ing.oil, 2) + '</td><td class="num">' + num(ing.salt, 2) + "</td>" +
        '<td class="num">' + num(ing.fuel, 2) + '</td><td class="num"></td><td class="num"></td>' +
        '<td class="num strong">' + num(total, 2) + "</td>" +
        '<td class="num">' + num(charges.utensils, 2) + '</td><td class="num">' + num(charges.lifting, 2) + "</td>" +
        '<td class="num">' + num(charges.cooking, 2) + '</td><td class="num strong">' + num(grand, 2) + "</td>" +
      "</tr></tbody></table></div>" +
      '<h3 class="bill-sub">Statement of rice for the month</h3>' +
      '<div class="table-wrap"><table class="data compact bill-table rice-statement"><thead><tr>' +
        "<th>Particulars</th><th class=\"num\">Quintals</th><th class=\"num\">Kilograms</th><th class=\"num\">Grams</th>" +
      "</tr></thead><tbody>" +
        riceLine("Opening balance as on", open, "") +
        riceLine("Rice lifted during the month", lifted, "") +
        riceLine("Total", open + lifted, "total-row") +
        riceLine("Rice consumed during the month", used, "") +
        riceLine("Balance as on", close, "grand-row") +
      "</tbody></table></div>" +
      '<div class="bill-certify"><h3>Certified that:</h3><ol>' +
        "<li>The expenditure shown above has actually been incurred on account of Mid Day Meals during " + esc(month.name) + " " + esc(month.year) + ".</li>" +
        "<li>The scheme has been executed in the presence of VEC / Halqa Panchayat members whose signatures are given below.</li>" +
        "<li>The stock for cooking purposes was purchased at prevailing market rates and the rates shown in the vouchers are correct.</li>" +
        "<li>MDM was served to the beneficiaries taking care of nutrition values.</li>" +
        "<li>No staff member or student was involved in the process and cooking was performed outside the school premises.</li>" +
        "<li>The daily consumption register was maintained during the month.</li>" +
        "<li>In case of any wrong information, the undersigned shall be personally responsible.</li>" +
      "</ol></div>" +
      '<p class="bill-note no-print">Utensils, lifting and cooking charges are set in Settings → Monthly bill charges. ' +
        "The total cooking cost is recalculated whenever feeding norms change.</p>" +
      '<div class="bill-sign">' +
        '<div><span class="bill-line"></span>Signature of VLC / Halqa Panchayat members</div>' +
        '<div><span class="bill-line"></span>Signature of Headmaster</div>' +
      "</div>" +
    "</section>";
  }

  function renderMcdf(month) {
    const s = state.school;
    const stats = monthStats(month);
    const ledger = ledgerFor(month);
    const enr = enrollmentSummary();
    const cooks = Math.max(0, Math.round(n(s.cooks)));
    const pair = (l1, v1, l2, v2) =>
      "<tr><td class=\"mdcf-label\">" + l1 + "</td><td>" + v1 + "</td>" +
      "<td class=\"mdcf-label\">" + l2 + "</td><td>" + v2 + "</td></tr>";
    const cookAmountRows = Array.from({ length: cooks }, (_, i) =>
      "<tr><td>" + esc(cookNameAt(i)) + '</td><td class="num">0.00</td><td class="num">' +
      num(s.honorariumPerCook, 2) + '</td><td class="num">' + num(s.honorariumPerCook, 2) +
      '</td><td class="num">0.00</td></tr>').join("");
    const cookDetailRows = Array.from({ length: cooks }, (_, i) =>
      "<tr><td>" + esc(cookNameAt(i)) + "</td><td>—</td><td>—</td><td>Bank</td><td class=\"num\">" +
      num(s.honorariumPerCook, 2) + "</td></tr>").join("");

    return '<section class="card bill-card" id="bill-sheet">' +
      billHead("School Monthly Data Capture Format (MDCF) — <strong>" + esc(month.name) + " " + esc(month.year) + "</strong>") +
      '<h3 class="bill-sub">1. School details</h3>' +
      '<table class="data compact mdcf-table"><tbody>' +
        pair("Month", esc(month.name), "Year", esc(month.year)) +
        pair("School code", esc(s.schoolCode || "—"), "School name", esc(s.shortName || s.name)) +
        pair("School type", esc(s.schoolType || "Government"), "Category", esc(s.category || "Primary with Upper Primary")) +
        pair("Village / ward", esc(s.village || "—"), "Block", esc(s.block)) +
        pair("District", esc(s.district || "—"), "Area", esc(s.area || "Rural")) +
        pair("Kitchen type", "—", "Total enrolment", num(enr.total, 0)) +
      "</tbody></table>" +
      '<h3 class="bill-sub">2. Meals availed status</h3>' +
      '<table class="data compact bill-table"><thead><tr><th>Particulars</th>' +
        '<th class="num">Primary</th><th class="num">Upper primary</th></tr></thead><tbody>' +
        "<tr><td>i) Number of school days during the month</td><td class=\"num\">" + num(stats.days, 0) +
          "</td><td class=\"num\">" + num(stats.days, 0) + "</td></tr>" +
        "<tr><td>ii) Actual number of days MDM served</td><td class=\"num\">" + num(stats.days, 0) +
          "</td><td class=\"num\">" + num(stats.days, 0) + "</td></tr>" +
        "<tr class=\"total-row\"><td>iii) Total meals served during the month</td><td class=\"num\">" +
          num(stats.presentP, 0) + "</td><td class=\"num\">" + num(stats.presentU, 0) + "</td></tr>" +
      "</tbody></table>" +
      '<p class="bill-foot">* Total meals served during the month = total attendance minus total children who did not avail Mid Day Meals during the month.</p>' +
      '<h3 class="bill-sub">3. Cook-cum-helper amount details (₹)</h3>' +
      '<table class="data compact bill-table"><thead><tr><th>Cook</th><th class="num">Opening</th>' +
        '<th class="num">Received</th><th class="num">Expenditure</th><th class="num">Closing</th></tr></thead><tbody>' +
        cookAmountRows +
        '<tr class="total-row"><td>Total</td><td class="num">0.00</td><td class="num">' + num(stats.honorarium, 2) +
          '</td><td class="num">' + num(stats.honorarium, 2) + '</td><td class="num">0.00</td></tr>' +
      "</tbody></table>" +
      '<table class="data compact bill-table"><thead><tr><th>Cook-cum-helper</th><th>Gender</th><th>Category</th>' +
        '<th>Mode of payment</th><th class="num">Amount received</th></tr></thead><tbody>' +
        cookDetailRows +
      "</tbody></table>" +
      '<table class="data compact mdcf-table"><tbody>' +
        pair("No. of cook-cum-helpers trained during the month", "Nil", "Remarks", "—") +
      "</tbody></table>" +
      '<h3 class="bill-sub">5. Cooking cost details (₹)</h3>' +
      '<table class="data compact bill-table"><thead><tr><th>Stage</th><th class="num">Opening</th>' +
        '<th class="num">Received</th><th class="num">Expenditure</th><th class="num">Closing</th></tr></thead><tbody>' +
        '<tr><td>Primary</td><td class="num">0.00</td><td class="num">0.00</td><td class="num">' + num(stats.costP, 2) +
          '</td><td class="num">' + num(stats.costP, 2) + "</td></tr>" +
        '<tr><td>Upper primary</td><td class="num">0.00</td><td class="num">0.00</td><td class="num">' + num(stats.costU, 2) +
          '</td><td class="num">' + num(stats.costU, 2) + "</td></tr>" +
        '<tr class="total-row"><td>Total</td><td class="num">0.00</td><td class="num">0.00</td><td class="num">' +
          num(stats.cost, 2) + '</td><td class="num">' + num(stats.cost, 2) + "</td></tr>" +
      "</tbody></table>" +
      '<h3 class="bill-sub">6. School expenses — management, monitoring and evaluation (₹)</h3>' +
      '<table class="data compact bill-table"><thead><tr><th>Opening balance</th><th class="num">Received during the month</th>' +
        '<th class="num">Expenditure during the month</th><th class="num">Closing balance</th></tr></thead><tbody>' +
        '<tr><td>0.00</td><td class="num">0.00</td><td class="num">0.00</td><td class="num">0.00</td></tr>' +
      "</tbody></table>" +
      '<h3 class="bill-sub">7. Details of food grain (kg)</h3>' +
      '<div class="table-wrap"><table class="data compact bill-table foodgrain-table"><thead><tr>' +
        '<th rowspan="2">Item</th><th class="num" colspan="4">Primary</th><th class="num" colspan="4">Upper primary</th>' +
      "</tr><tr><th class=\"num\">Opening</th><th class=\"num\">Received</th><th class=\"num\">Consumption</th>" +
        '<th class="num">Closing</th><th class="num">Opening</th><th class="num">Received</th>' +
        '<th class="num">Consumption</th><th class="num">Closing</th></tr></thead><tbody>' +
        '<tr><td>Wheat</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td>' +
          '<td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td></tr>' +
        "<tr><td>Rice</td><td class=\"num\">" + num(ledger ? ledger.openP : 0, 2) +
          "</td><td class=\"num\">" + num(ledger ? ledger.liftP : 0, 2) +
          "</td><td class=\"num\">" + num(stats.riceP, 2) +
          "</td><td class=\"num\">" + num(ledger ? ledger.closeP : 0, 2) +
          "</td><td class=\"num\">" + num(ledger ? ledger.openU : 0, 2) +
          "</td><td class=\"num\">" + num(ledger ? ledger.liftU : 0, 2) +
          "</td><td class=\"num\">" + num(stats.riceU, 2) +
          "</td><td class=\"num\">" + num(ledger ? ledger.closeU : 0, 2) + "</td></tr>" +
      "</tbody></table></div>" +
      '<h3 class="bill-sub">8. Children health status and 9. school inspection</h3>' +
      '<table class="data compact mdcf-table"><tbody>' +
        pair("Children who received 4 IFA tablets (boys)", "Nil", "Children who received 4 IFA tablets (girls)", "Nil") +
        pair("Children screened by RBSK team", "Nil", "Children referred by RBSK team", "—") +
        pair("School inspection done during the month", "—", "Inspected by (in numbers)", "—") +
        pair("Task force members", "Nil", "District officials", "Nil") +
        pair("Block / taluka officials", "Nil", "SMC members", "—") +
      "</tbody></table>" +
      '<h3 class="bill-sub">10. Untoward incidents during the month</h3>' +
      '<table class="data compact mdcf-table"><tbody>' +
        pair("Number of incidents", "0", "Remarks", "—") +
      "</tbody></table>" +
      '<div class="bill-sign mdcf-sign">' +
        '<div><span class="bill-line"></span>Signature of SMC Chairperson / Gram Pradhan</div>' +
        '<div><span class="bill-line"></span>Signature of Head Teacher</div>' +
      "</div>" +
    "</section>";
  }

  function renderBillVouchers(month) {
    if (!month.vouchers.length) {
      return '<section class="card bill-card" id="bill-sheet">' +
        billHead("Purchase invoices — <strong>" + esc(month.name) + " " + esc(month.year) + "</strong>") +
        '<div class="empty" style="padding:40px 20px"><div class="empty-icon">' + ICON.book +
          "</div><h3>No invoices recorded</h3><p>" +
          (monthsWithInvoices().length
            ? "No supplier invoices are recorded for " + esc(monthLabel(month)) +
              ". Itemised invoices are available for other months:"
            : "No supplier invoices are recorded for " + esc(monthLabel(month)) +
              ". Add invoices from Expenditure to print itemised vouchers.") +
          "</p>" + invoiceMonthButtons("bills") +
          '<div style="margin-top:16px"><button type="button" class="btn btn-primary" data-action="generate-invoices" data-month="' +
            month.key + '">' + ICON.refresh + "Generate from register</button></div></div>" +
      "</section>";
    }
    const cards = month.vouchers.map((v) => {
      const amount = n(v.amount);
      const words = amountInWords(amount);
      const items = Array.isArray(v.items) ? v.items : [];
      const lines = items.length
        ? items.map((item) =>
            "<tr><td>" + esc(item.particulars || "Item") + '</td><td class="num">' + (item.qty ? num(item.qty, 2) : "—") +
            '</td><td class="num">' + (item.rate ? moneyExact(item.rate) : "—") +
            '</td><td class="num">' + moneyExact(item.amount) + "</td></tr>"
          ).join("")
        : '<tr><td>As per supplier invoice</td><td class="num">—</td><td class="num">—</td>' +
          '<td class="num">' + moneyExact(amount) + "</td></tr>";
      return '<article class="voucher">' +
        '<div class="voucher-name">' + esc(v.supplier || "Supplier") + "</div>" +
        '<div class="voucher-place">' + esc(state.school.block) + "</div>" +
        '<div class="voucher-kind">Purchase invoice</div>' +
        '<div class="voucher-meta"><span>Invoice no.: <strong>' + esc(v.invoice || "—") + "</strong></span>" +
          "<span>Date: " + esc(v.date ? fmtDate(v.date, { day: "numeric", month: "short", year: "numeric" }) : "—") + "</span></div>" +
        '<div class="voucher-buyer">Headmaster, ' + esc(state.school.shortName) + "</div>" +
        '<table class="voucher-lines"><thead><tr><th>Particulars</th><th class="num">Qty</th>' +
          '<th class="num">Rate</th><th class="num">Amount</th></tr></thead><tbody>' + lines + "</tbody></table>" +
        '<div class="voucher-total"><span>Grand total</span><strong>' + moneyExact(amount) + "</strong></div>" +
        '<div class="voucher-words">' + esc(words) + "</div>" +
        '<div class="voucher-net"><span>Net payable</span><strong>' + moneyExact(amount) + "</strong></div>" +
        '<div class="voucher-sign">For ' + esc(v.supplier || "Supplier") + "<br>Authorised signature</div>" +
      "</article>";
    }).join("");
    return '<section class="card bill-card" id="bill-sheet">' +
      billHead("Purchase invoices — <strong>" + esc(month.name) + " " + esc(month.year) + "</strong>") +
      '<div class="no-print" style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:10px">' +
        '<button type="button" class="btn btn-sm" data-action="generate-invoices" data-month="' + month.key + '">' +
          ICON.refresh + "Generate from register</button></div>" +
      '<div class="voucher-total-line no-print"><span>' + month.vouchers.length + " invoice(s)</span>" +
        "<strong>" + moneyExact(monthStats(month).vouchersTotal) + "</strong></div>" +
      '<p class="bill-note">Each invoice lists its itemised particulars, quantity, rate and amount. Line totals make up the grand total shown on the voucher.</p>' +
      '<div class="voucher-grid">' + cards + "</div>" +
    "</section>";
  }

  function renderBills() {
    const month = monthByKey(UI.billsMonth) || sortedMonths()[0];
    const valid = BILL_SHEETS.some((s) => s.key === UI.billsSheet);
    const sheet = valid ? UI.billsSheet : "statement";
    const body = sheet === "primary" ? renderConversionBill(month, "primary")
      : sheet === "upper" ? renderConversionBill(month, "upper")
      : sheet === "mdcf" ? renderMcdf(month)
      : sheet === "vouchers" ? renderBillVouchers(month)
      : renderBillStatement(month);
    const tabs = BILL_SHEETS.map((s) =>
      '<button type="button" class="sheet-tab ' + (s.key === sheet ? "active" : "") +
      '" data-action="bill-sheet" data-sheet="' + s.key + '" role="tab" aria-selected="' + (s.key === sheet) + '">' +
      esc(s.label) + "</button>").join("");

    return '<div class="stack bills-view">' +
      '<div class="section-head no-print"><div><h2>MDM Bills &amp; statements</h2>' +
        "<p>Printable sheets following the MDM Bills workbook: statement, conversion bills, MDCF and invoices.</p></div>" +
        '<div class="spacer"></div>' +
        '<button type="button" class="btn" data-action="download-pdf">' + ICON.print + "Download PDF</button>" +
        '<button type="button" class="btn btn-primary" data-action="print">' + ICON.print + "Print sheet</button></div>" +
      '<div class="no-print">' + monthTabs(month.key, "bills") + "</div>" +
      '<div class="sheet-tabs no-print" role="tablist" aria-label="Bill sheet">' + tabs + "</div>" +
      body +
    "</div>";
  }

  /* ---------------------------------------------------------
     Enrollment
     --------------------------------------------------------- */
  function renderEnrollment() {
    const enr = enrollmentSummary();
    const rows = state.enrollment;
    const maxClass = rows.reduce((m, r) => Math.max(m, n(r.boys) + n(r.girls)), 0) || 1;
    const body = rows.map((r) => {
      const total = n(r.boys) + n(r.girls);
      const share = enr.total ? (total / enr.total) * 100 : 0;
      const bar = (total / maxClass) * 100;
      return (
        "<tr><td><strong>" + esc(r.class) + '</strong></td><td><span class="badge ' +
        (r.stage === "Upper Primary" ? "amber" : "") + '">' + esc(r.stage) + "</span></td>" +
        '<td class="num">' + num(r.boys, 0) + '</td><td class="num">' + num(r.girls, 0) +
        '</td><td class="num strong">' + num(total, 0) + '</td><td><div class="share-cell">' +
        '<div class="share-bar' + (r.stage === "Upper Primary" ? " upper" : "") + '"><div class="bar-fill" style="width:' +
        bar.toFixed(1) + '%"></div></div><span class="share-pct">' + share.toFixed(1) + '%</span></div></td></tr>'
      );
    }).join("");

    return (
      '<div class="stack">' +
        '<div class="section-head"><div><h2>School enrollment</h2>' +
          "<p>Class-wise roll used for meal planning and MPR beneficiaries.</p></div>" +
          '<div class="spacer"></div><button type="button" class="btn btn-primary" data-action="edit-enrollment">' +
          ICON.edit + "Update enrollment</button></div>" +

        '<div class="grid-4">' +
          '<article class="kpi"><div class="kpi-top"><span class="kpi-label">Total roll</span><span class="kpi-icon">' + ICON.users +
            '</span></div><div class="kpi-value">' + num(enr.total, 0) + ' <small>children</small></div><div class="kpi-foot">Classes KG to 8</div></article>' +
          '<article class="kpi amber"><div class="kpi-top"><span class="kpi-label">Girls</span><span class="kpi-icon">' + ICON.users +
            '</span></div><div class="kpi-value">' + num(enr.girls, 0) + '</div><div class="kpi-foot">' +
            num(enr.total ? (enr.girls / enr.total) * 100 : 0, 0) + "% of the school</div></article>" +
          '<article class="kpi blue"><div class="kpi-top"><span class="kpi-label">Boys</span><span class="kpi-icon">' + ICON.users +
            '</span></div><div class="kpi-value">' + num(enr.boys, 0) + '</div><div class="kpi-foot">' +
            num(enr.total ? (enr.boys / enr.total) * 100 : 0, 0) + "% of the school</div></article>" +
          '<article class="kpi"><div class="kpi-top"><span class="kpi-label">Stage split</span><span class="kpi-icon">' + ICON.book +
            '</span></div><div class="kpi-value">' + num(enr.primary, 0) + ' <small>/ ' + num(enr.upper, 0) +
            "</small></div><div class=\"kpi-foot\">Primary / upper primary</div></article>" +
        "</div>" +

        '<div class="grid-2">' +
          '<section class="card"><div class="card-head"><div class="card-head-main"><h2>Class-wise roll</h2>' +
            '<p class="card-sub">Boys and girls on the register</p></div></div>' +
            '<div class="card-body flush"><div class="table-wrap"><table class="data"><thead><tr>' +
              "<th>Class</th><th>Stage</th><th class=\"num\">Boys</th><th class=\"num\">Girls</th><th class=\"num\">Total</th><th>Share</th>" +
            "</tr></thead><tbody>" + body + "</tbody><tfoot><tr>" +
              "<td>Grand total</td><td></td><td class=\"num\">" + num(enr.boys, 0) + '</td><td class="num">' +
              num(enr.girls, 0) + '</td><td class="num">' + num(enr.total, 0) + "</td><td></td></tr></tfoot></table></div></div></section>" +

          '<section class="card"><div class="card-head"><div class="card-head-main"><h2>Stage mix</h2>' +
            '<p class="card-sub">Primary includes pre-primary children</p></div></div><div class="card-body">' +
            '<div class="donut-layout">' +
              donutChart([{ name: "Primary", value: enr.primary, color: "#2f6d4f" }, { name: "Upper primary", value: enr.upper, color: "#e08a2f" }], num(enr.total, 0), "children") +
              '<div class="donut-list">' +
                '<div class="donut-row"><span class="swatch" style="background:#2f6d4f"></span><span class="name">Primary (KG–5)</span><span class="val">' + num(enr.primary, 0) + "</span></div>" +
                '<div class="donut-row"><span class="swatch" style="background:#e08a2f"></span><span class="name">Upper primary (6–8)</span><span class="val">' + num(enr.upper, 0) + "</span></div>" +
              "</div>" +
            "</div>" +
            '<div class="note info" style="margin-top:18px"><span>' + ICON.alert + "</span><div>The MPR reports " +
              num(state.school.prePrimaryEnrollment, 0) + " pre-primary children within the primary total. Update the roll here if the school register changes.</div></div>" +
          "</div></section>" +
        "</div>" +
      "</div>"
    );
  }

  /* ---------------------------------------------------------
     Settings
     --------------------------------------------------------- */
  function renderSettings() {
    const s = state.school;
    const rp = state.rates.primary, ru = state.rates.upper;
    const bc = state.billCharges || BILL_DEFAULTS;
    const cooks = Math.max(0, Math.round(n(s.cooks)));
    const cookNames = cookNamesFor(s);

    return (
      '<div class="stack">' +
        '<div class="settings-grid">' +
          '<section class="card"><div class="card-head"><div class="card-head-main"><h2>School profile</h2>' +
            '<p class="card-sub">Printed on monthly reports</p></div></div><div class="card-body">' +
            '<form id="school-form"><div class="form-grid">' +
              '<div class="field full"><label for="school-name">School name</label><input id="school-name" name="name" value="' + esc(s.name) + '" required></div>' +
              '<div class="field"><label for="school-short">Short name</label><input id="school-short" name="shortName" value="' + esc(s.shortName) + '" required></div>' +
              '<div class="field"><label for="school-block">Block / place</label><input id="school-block" name="block" value="' + esc(s.block) + '" required></div>' +
              '<div class="field"><label for="school-year">Academic year</label><input id="school-year" name="academicYear" value="' + esc(s.academicYear) + '" required></div>' +
              '<div class="field"><label for="school-region">Region</label><input id="school-region" name="region" value="' + esc(s.region) + '"></div>' +
              '<div class="field"><label for="school-code">School code</label><input id="school-code" name="schoolCode" value="' + esc(s.schoolCode || "") + '"></div>' +
              '<div class="field"><label for="school-village">Village / ward</label><input id="school-village" name="village" value="' + esc(s.village || "") + '"></div>' +
              '<div class="field"><label for="school-district">District</label><input id="school-district" name="district" value="' + esc(s.district || "") + '"></div>' +
              '<div class="field"><label for="school-type">School type</label><input id="school-type" name="schoolType" value="' + esc(s.schoolType || "Government") + '"></div>' +
              '<div class="field"><label for="school-area">Area</label><select id="school-area" name="area">' +
                '<option' + (s.area === "Urban" ? " selected" : "") + '>Urban</option>' +
                '<option' + (s.area !== "Urban" ? " selected" : "") + '>Rural</option>' +
              "</select></div>" +
              '<div class="field"><label for="school-category">MDCF category</label><select id="school-category" name="category">' +
                '<option' + (s.category === "Primary" ? " selected" : "") + '>Primary</option>' +
                '<option' + (s.category === "Upper Primary" ? " selected" : "") + '>Upper Primary</option>' +
                '<option' + (s.category !== "Primary" && s.category !== "Upper Primary" ? " selected" : "") + ">Primary with Upper Primary</option>" +
              "</select></div>" +
              '<div class="field"><label for="school-cooks">Cooks employed</label><input id="school-cooks" name="cooks" type="number" min="0" max="30" value="' + n(s.cooks) + '"></div>' +
              '<div class="field"><label for="school-honorarium">Honorarium per cook (₹/month)</label><input id="school-honorarium" name="honorariumPerCook" type="number" min="0" step="1" value="' + n(s.honorariumPerCook) + '"></div>' +
              '<div class="field full"><label>Cook names</label>' +
                '<div class="cook-name-list" id="cook-name-list">' +
                  (cooks
                    ? cookNameRows(cooks, cookNames)
                    : '<p class="form-note">Set the number of cooks to add their names.</p>') +
                '</div><span class="hint">Shown on the MDCF bill and honorarium entries. Leave a name blank to use “Cook 1”, “Cook 2”…</span></div>' +
              '<div class="field"><label for="school-pre">Pre-primary reported in MPR</label><input id="school-pre" name="prePrimaryEnrollment" type="number" min="0" max="' + n(enrollmentSummary().primary) + '" value="' + n(s.prePrimaryEnrollment) + '"><span class="hint">Part of the primary enrolment</span></div>' +
              '<div class="field full" style="align-items:flex-start"><button type="submit" class="btn btn-primary">' + ICON.check + "Save profile</button></div>" +
            "</div></form></div></section>" +

          '<section class="card"><div class="card-head"><div class="card-head-main"><h2>Feeding norms</h2>' +
            '<p class="card-sub">Rates used for every calculation</p></div></div>' +
            '<form id="rates-form"><div class="card-body flush">' +
            '<div class="table-wrap"><table class="data compact norms-table"><thead><tr><th>Item</th><th class="num">Primary</th><th class="num">Upper primary</th></tr></thead><tbody>' +
              '<tr><td>Rice per child per day <span class="unit">(g)</span></td>' +
                '<td class="num"><input class="input norm-input" data-rate="rice" data-stage="primary" type="number" min="1" max="1000" step="1" value="' + Math.round(n(rp.ricePerChildKg) * 1000) + '" aria-label="Rice per primary child in grams"></td>' +
                '<td class="num"><input class="input norm-input" data-rate="rice" data-stage="upper" type="number" min="1" max="1000" step="1" value="' + Math.round(n(ru.ricePerChildKg) * 1000) + '" aria-label="Rice per upper primary child in grams"></td></tr>' +
              '<tr><td><strong>Cooking cost</strong> <span class="unit">(₹)</span></td>' +
                '<td class="num"><input class="input norm-input strong" data-rate="cookingCost" data-stage="primary" type="number" min="0.01" max="1000" step="0.01" value="' + round(n(rp.cookingCost), 2) + '" aria-label="Primary cooking cost"></td>' +
                '<td class="num"><input class="input norm-input strong" data-rate="cookingCost" data-stage="upper" type="number" min="0.01" max="1000" step="0.01" value="' + round(n(ru.cookingCost), 2) + '" aria-label="Upper primary cooking cost"></td></tr>' +
              '<tr><td>Pulses <span class="unit">(₹)</span></td>' +
                '<td class="num"><input class="input norm-input" data-rate="pulses" data-stage="primary" type="number" min="0" max="1000" step="0.01" value="' + round(n(rp.pulses), 2) + '" aria-label="Primary pulses rate"></td>' +
                '<td class="num"><input class="input norm-input" data-rate="pulses" data-stage="upper" type="number" min="0" max="1000" step="0.01" value="' + round(n(ru.pulses), 2) + '" aria-label="Upper primary pulses rate"></td></tr>' +
              '<tr><td>Vegetables <span class="unit">(₹)</span></td>' +
                '<td class="num"><input class="input norm-input" data-rate="vegetables" data-stage="primary" type="number" min="0" max="1000" step="0.01" value="' + round(n(rp.vegetables), 2) + '" aria-label="Primary vegetables rate"></td>' +
                '<td class="num"><input class="input norm-input" data-rate="vegetables" data-stage="upper" type="number" min="0" max="1000" step="0.01" value="' + round(n(ru.vegetables), 2) + '" aria-label="Upper primary vegetables rate"></td></tr>' +
              '<tr><td>Oil &amp; fats <span class="unit">(₹)</span></td>' +
                '<td class="num"><input class="input norm-input" data-rate="oil" data-stage="primary" type="number" min="0" max="1000" step="0.01" value="' + round(n(rp.oil), 2) + '" aria-label="Primary oil rate"></td>' +
                '<td class="num"><input class="input norm-input" data-rate="oil" data-stage="upper" type="number" min="0" max="1000" step="0.01" value="' + round(n(ru.oil), 2) + '" aria-label="Upper primary oil rate"></td></tr>' +
              '<tr><td>Salt &amp; condiments <span class="unit">(₹)</span></td>' +
                '<td class="num"><input class="input norm-input" data-rate="salt" data-stage="primary" type="number" min="0" max="1000" step="0.01" value="' + round(n(rp.salt), 2) + '" aria-label="Primary salt rate"></td>' +
                '<td class="num"><input class="input norm-input" data-rate="salt" data-stage="upper" type="number" min="0" max="1000" step="0.01" value="' + round(n(ru.salt), 2) + '" aria-label="Upper primary salt rate"></td></tr>' +
              '<tr><td>Fuel <span class="unit">(₹)</span></td>' +
                '<td class="num"><input class="input norm-input" data-rate="fuel" data-stage="primary" type="number" min="0" max="1000" step="0.01" value="' + round(n(rp.fuel), 2) + '" aria-label="Primary fuel rate"></td>' +
                '<td class="num"><input class="input norm-input" data-rate="fuel" data-stage="upper" type="number" min="0" max="1000" step="0.01" value="' + round(n(ru.fuel), 2) + '" aria-label="Upper primary fuel rate"></td></tr>' +
            "</tbody></table></div></div>" +
            '<div class="card-body" style="padding-top:14px">' +
              '<p class="form-note">Saving recalculates every register, report and ledger, including past months. Ingredient rates are indicative and need not add up to the cooking cost.</p>' +
              '<div class="field" style="margin-top:12px;align-items:flex-start"><button type="submit" class="btn btn-primary">' + ICON.check + "Save feeding norms</button></div>" +
            "</div></form></section>" +

          '<section class="card"><div class="card-head"><div class="card-head-main"><h2>Monthly bill charges</h2>' +
            '<p class="card-sub">Extra lines on the conversion bills</p></div></div>' +
            '<form id="bill-form"><div class="card-body"><div class="form-grid">' +
              '<div class="field"><label for="bill-lifting">Lifting charges (₹/month)</label>' +
                '<input id="bill-lifting" name="lifting" type="number" min="0" step="0.01" value="' + round(n(bc.lifting), 2) + '"></div>' +
              '<div class="field"><label for="bill-cooking">Cooking charges (₹/month)</label>' +
                '<input id="bill-cooking" name="cooking" type="number" min="0" step="0.01" value="' + round(n(bc.cooking), 2) + '"></div>' +
              '<div class="field"><label for="bill-utensils">Cost of utensils (₹/month)</label>' +
                '<input id="bill-utensils" name="utensils" type="number" min="0" step="0.01" value="' + round(n(bc.utensils), 2) + '"></div>' +
              '<div class="field full" style="align-items:flex-start"><button type="submit" class="btn btn-primary">' + ICON.check + "Save bill charges</button></div>" +
            "</div>" +
            '<p class="form-note">Used on the primary and upper primary conversion bills. These charges are added to the cooking cost to give the bill grand total; they do not change the feeding norms or honorarium.</p>' +
            "</div></form></section>" +

          '<section class="card"><div class="card-head"><div class="card-head-main"><h2>Stores &amp; suppliers</h2>' +
            '<p class="card-sub">Names printed on supplier invoices</p></div></div>' +
            '<form id="stores-form"><div class="card-body flush"><div class="table-wrap">' +
            '<table class="data compact stores-table"><thead><tr><th>Bill</th><th>Store / supplier name</th></tr></thead><tbody>' +
              INVOICE_CATALOG.map((group) =>
                '<tr><td><strong>' + esc(group.label) + '</strong></td><td>' +
                  '<input class="input store-input" data-store="' + esc(group.key) + '" type="text" value="' +
                    esc(supplierNameFor(group.key)) + '" placeholder="' + esc(group.supplier) +
                    '" aria-label="Store name for ' + esc(group.label) + '"></td></tr>').join("") +
            "</tbody></table></div></div>" +
            '<div class="card-body" style="padding-top:14px">' +
              '<p class="form-note">These names are used when generating supplier invoices. You can still rename the store on any single invoice or in the generator.</p>' +
              '<div class="field" style="margin-top:12px;align-items:flex-start"><button type="submit" class="btn btn-primary">' +
                ICON.check + "Save store names</button></div>" +
            "</div></form></section>" +

          '<section class="card"><div class="card-head"><div class="card-head-main"><h2>Data &amp; backup</h2>' +
            '<p class="card-sub">Everything is stored in this browser</p></div></div><div class="card-body">' +
            '<div class="setting-row"><div class="meta"><strong>Local save</strong><span>' +
              (storageOK ? "Changes are saved automatically on this device." : "Local saving is unavailable. Export a backup after changes.") +
            '</span></div><span class="badge ' + (storageOK ? "" : "red") + '">' + (storageOK ? "Active" : "Unavailable") + "</span></div>" +
            '<div class="setting-row"><div class="meta"><strong>New academic year</strong><span>Archive this session and open empty months for the next year.</span></div>' +
              '<button type="button" class="btn btn-amber" data-action="new-year">' + ICON.calendar + "Start new year</button></div>" +
            '<div class="setting-row"><div class="meta"><strong>Full backup</strong><span>Download all registers, stock and settings as JSON.</span></div>' +
              '<button type="button" class="btn" data-action="backup">' + ICON.download + "Backup</button></div>" +
            '<div class="setting-row"><div class="meta"><strong>Restore backup</strong><span>Replace this device’s data with a JSON backup.</span></div>' +
              '<button type="button" class="btn" data-action="import">' + ICON.upload + "Restore</button></div>" +
            '<div class="setting-row"><div class="meta"><strong>Daily register CSV</strong><span>Every month, one row per serving day.</span></div>' +
              '<button type="button" class="btn" data-action="export-all">' + ICON.download + "Export</button></div>" +
            '<div class="setting-row"><div class="meta"><strong>Clear all registers</strong><span>Delete every meal record and photo. School profile, enrollment, rates and settings are kept.</span></div>' +
              '<button type="button" class="btn btn-danger" data-action="reset">' + ICON.refresh + "Clear data</button></div>" +
          "</div></section>" +
        "</div>" +
      "</div>"
    );
  }

  /* ---------------------------------------------------------
     Modal infrastructure
     --------------------------------------------------------- */
  let modalCloseHandler = null;
  let modalKeyHandler = null;

  function openModal(opts) {
    closeModal();
    const root = document.getElementById("modal-root");
    root.innerHTML =
      '<div class="modal-backdrop" data-backdrop>' +
        '<div class="modal ' + (opts.wide ? "wide" : "") + '" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
          '<div class="modal-head"><div><h2 id="modal-title">' + esc(opts.title) + "</h2>" +
            (opts.subtitle ? "<p>" + esc(opts.subtitle) + "</p>" : "") + "</div>" +
            '<button type="button" class="modal-close" data-close aria-label="Close">✕</button></div>' +
          '<div class="modal-body">' + (opts.body || "") + "</div>" +
          (opts.footer ? '<div class="modal-foot">' + opts.footer + "</div>" : "") +
        "</div>" +
      "</div>";
    document.body.style.overflow = "hidden";
    modalCloseHandler = opts.onClose || null;

    const backdrop = root.querySelector("[data-backdrop]");
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeModal();
    });
    $$("[data-close]", root).forEach((b) => b.addEventListener("click", closeModal));
    modalKeyHandler = (e) => {
      if (e.key === "Escape") closeModal();
    };
    document.addEventListener("keydown", modalKeyHandler);
    return root;
  }

  function closeModal() {
    const root = document.getElementById("modal-root");
    if (!root) return;
    if (modalKeyHandler) {
      document.removeEventListener("keydown", modalKeyHandler);
      modalKeyHandler = null;
    }
    root.innerHTML = "";
    document.body.style.overflow = "";
    const cb = modalCloseHandler;
    modalCloseHandler = null;
    if (cb) cb();
  }

  function toast(message, type) {
    const root = document.getElementById("toast-root");
    const el = document.createElement("div");
    el.className = "toast" + (type === "error" ? " error" : "");
    el.textContent = message;
    root.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(6px)";
      el.style.transition = "opacity .2s ease, transform .2s ease";
      setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  function confirmDialog(opts) {
    return new Promise((resolve) => {
      let settled = false;
      const root = openModal({
        title: opts.title,
        body: '<p class="form-note" style="font-size:13.5px;line-height:1.6">' + esc(opts.message) + "</p>",
        footer:
          '<button type="button" class="btn" data-close>Cancel</button>' +
          '<button type="button" class="btn ' + (opts.danger ? "btn-danger" : "btn-primary") +
          '" data-confirm>' + esc(opts.confirmLabel || "Confirm") + "</button>",
        onClose: () => {
          if (!settled) {
            settled = true;
            resolve(false);
          }
        },
      });
      root.querySelector("[data-confirm]").addEventListener("click", () => {
        settled = true;
        closeModal();
        resolve(true);
      });
    });
  }

  /* ---------------------------------------------------------
     Meal photographs
     --------------------------------------------------------- */
  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("Could not read the file"));
      reader.readAsDataURL(file);
    });
  }

  /* Downscale and re-encode so a photo fits comfortably in browser storage.
     A caption bar stamps the capture time and GPS coordinates onto the image
     itself, so the evidence survives even if the record is printed or shared. */
  function shrinkPhoto(dataUrl, stamp) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 900 / Math.max(img.width || 1, img.height || 1));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(dataUrl);
        try {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          const lines = stamp && Array.isArray(stamp.lines)
            ? stamp.lines.map((line) => String(line || "").trim()).filter(Boolean)
            : [];
          if (lines.length) {
            const pad = Math.max(10, Math.round(canvas.width * 0.018));
            let fontSize = Math.max(11, Math.round(canvas.width * 0.024));
            const lineHeight = () => Math.round(fontSize * 1.35);
            const maxWidth = canvas.width - pad * 2;
            ctx.textBaseline = "top";
            /* Shrink the caption until the longest line fits. */
            for (let i = 0; i < 8; i++) {
              ctx.font = "600 " + fontSize + "px 'Segoe UI', system-ui, sans-serif";
              const widest = Math.max.apply(null, lines.map((line) => ctx.measureText(line).width));
              if (widest <= maxWidth || fontSize <= 9) break;
              fontSize -= 1;
            }
            const barHeight = pad * 2 + lineHeight() * lines.length;
            ctx.fillStyle = "rgba(8, 22, 14, 0.72)";
            ctx.fillRect(0, canvas.height - barHeight, canvas.width, barHeight);
            ctx.fillStyle = "#ffffff";
            lines.forEach((line, index) => {
              ctx.fillText(line, pad, canvas.height - barHeight + pad + index * lineHeight(), maxWidth);
            });
          }

          let quality = 0.72;
          let out = canvas.toDataURL("image/jpeg", quality);
          while (out.length > 60000 && quality > 0.34) {
            quality -= 0.08;
            out = canvas.toDataURL("image/jpeg", quality);
          }
          resolve(out);
        } catch (err) {
          resolve("");
        }
      };
      img.onerror = () => resolve("");
      img.src = dataUrl;
    });
  }

  function getPosition() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve({ error: "unsupported" });
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({
          lat: round(pos.coords.latitude, 6),
          lng: round(pos.coords.longitude, 6),
          accuracy: Math.max(0, Math.round(n(pos.coords.accuracy))),
        }),
        (err) => resolve({ error: err && err.code === 1 ? "denied" : "unavailable" }),
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
      );
    });
  }

  function photoMapUrl(photo) {
    if (!photo || photo.lat == null || photo.lng == null) return "";
    return "https://www.openstreetmap.org/?mlat=" + photo.lat + "&mlon=" + photo.lng +
      "#map=17/" + photo.lat + "/" + photo.lng;
  }

  function photoLocationText(photo) {
    if (!photo || photo.lat == null || photo.lng == null) return "Location not captured";
    return photo.lat.toFixed(5) + ", " + photo.lng.toFixed(5) +
      (photo.accuracy ? " · ±" + photo.accuracy + " m" : "");
  }

  /* Meal photos live in IndexedDB, not localStorage: a photo a day would
     quickly fill the 5 MB localStorage quota and block saving the register.
     Only a small {id, lat, lng, accuracy, takenAt} record stays in the state. */
  const PHOTO_DB_NAME = "mdm-photos";
  const PHOTO_STORE = "photos";
  let photoDBPromise = null;

  function newPhotoId() {
    return "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function openPhotoDB() {
    if (photoDBPromise) return photoDBPromise;
    photoDBPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("unsupported"));
      let request;
      try {
        request = indexedDB.open(PHOTO_DB_NAME, 1);
      } catch (err) {
        return reject(err);
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(PHOTO_STORE)) db.createObjectStore(PHOTO_STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("indexeddb"));
      request.onblocked = () => reject(new Error("blocked"));
    }).catch((err) => {
      photoDBPromise = null;
      throw err;
    });
    return photoDBPromise;
  }

  function photoPut(id, data) {
    return openPhotoDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, "readwrite");
      tx.objectStore(PHOTO_STORE).put(data, id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error("indexeddb"));
      tx.onabort = () => reject(tx.error || new Error("indexeddb"));
    }));
  }

  function photoGet(id) {
    if (!id) return Promise.resolve("");
    return openPhotoDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, "readonly");
      const request = tx.objectStore(PHOTO_STORE).get(id);
      request.onsuccess = () => resolve(typeof request.result === "string" ? request.result : "");
      request.onerror = () => reject(request.error || new Error("indexeddb"));
    }));
  }

  function photoDelete(id) {
    if (!id) return Promise.resolve(false);
    return openPhotoDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, "readwrite");
      tx.objectStore(PHOTO_STORE).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error("indexeddb"));
      tx.onabort = () => reject(tx.error || new Error("indexeddb"));
    }));
  }

  function photoAll() {
    return openPhotoDB().then((db) => new Promise((resolve, reject) => {
      const out = {};
      const tx = db.transaction(PHOTO_STORE, "readonly");
      const request = tx.objectStore(PHOTO_STORE).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (typeof cursor.value === "string") out[String(cursor.key)] = cursor.value;
        cursor.continue();
      };
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => reject(tx.error || new Error("indexeddb"));
    }));
  }

  function photoClear() {
    return openPhotoDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, "readwrite");
      tx.objectStore(PHOTO_STORE).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error("indexeddb"));
      tx.onabort = () => reject(tx.error || new Error("indexeddb"));
    }));
  }

  async function photoData(photo) {
    if (!photo) return "";
    if (photo.data) return photo.data;
    try {
      return await photoGet(photo.id);
    } catch (err) {
      return "";
    }
  }

  function photoExtension(data) {
    const match = /^data:image\/([a-z0-9.+-]+)/i.exec(String(data || ""));
    const type = match ? match[1].toLowerCase() : "jpeg";
    if (type === "jpeg") return "jpg";
    return type.replace("svg+xml", "svg");
  }

  async function openPhotoViewer(monthKey, date) {
    const month = monthByKey(monthKey);
    const day = month && month.days.find((d) => d.date === date);
    if (!day || !day.photo) return;
    const photo = day.photo;
    const data = await photoData(photo);
    const map = photoMapUrl(photo);
    const coords = photo.lat != null && photo.lng != null
      ? photo.lat.toFixed(6) + ", " + photo.lng.toFixed(6)
      : "Not recorded";
    const body =
      '<div class="photo-viewer">' +
        (data
          ? '<img src="' + esc(data) + '" alt="Meal photo for ' + esc(fmtDate(date)) + '">'
          : '<div class="photo-missing"><strong>Photo data is not available.</strong>' +
            "<p>It may have been cleared from this browser. Restore a backup that includes photos.</p></div>") +
        '<dl class="photo-facts">' +
          "<div><dt>Meal date</dt><dd>" + esc(fmtDate(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })) + "</dd></div>" +
          "<div><dt>Captured</dt><dd>" + esc(photo.takenAt ? fmtTimestamp(photo.takenAt) : "Time not recorded") + "</dd></div>" +
          "<div><dt>Coordinates</dt><dd>" + esc(coords) + "</dd></div>" +
          "<div><dt>Accuracy</dt><dd>" + esc(photo.accuracy ? "±" + photo.accuracy + " m" : "Not recorded") + "</dd></div>" +
        "</dl>" +
        (map
          ? '<p class="photo-map-link"><a class="btn btn-sm" href="' + esc(map) +
            '" target="_blank" rel="noopener">Open location map</a></p>'
          : '<p class="form-note">No GPS coordinates were recorded for this photo.</p>') +
      "</div>";
    openModal({
      title: "Meal photo",
      subtitle: monthLabel(month) + " · authentication evidence",
      body,
      wide: true,
      footer:
        (data ? '<a class="btn" href="' + esc(data) + '" download="meal-' + esc(date) + "." + photoExtension(data) + '">Download photo</a>' : "") +
        '<button type="button" class="btn btn-primary" data-close>Close</button>',
    });
  }


  /* ---------------------------------------------------------
     Entry, lifting and enrollment modals
     --------------------------------------------------------- */
  function defaultRecordMonth() {
    if (monthExists(TODAY_KEY)) return TODAY_KEY;
    const months = sortedMonths();
    const upcoming = months.find((m) => m.key > TODAY_KEY);
    const fallback = upcoming || months[months.length - 1] || months[0];
    return fallback ? fallback.key : TODAY_KEY;
  }

  function defaultDateForMonth(month) {
    if (month.key === TODAY_KEY) return TODAY;
    const taken = new Set(month.days.map((d) => d.date));
    const total = daysInMonth(month.year, month.month);
    const last = month.days.length ? parseISO(month.days[month.days.length - 1].date) : null;
    const start = last ? last.getDate() + 1 : 1;
    for (let day = start; day <= total; day++) {
      const dt = new Date(month.year, month.month - 1, day);
      if (dt.getDay() === 0) continue;
      const iso = toISO(dt);
      if (!taken.has(iso)) return iso;
    }
    for (let day = 1; day <= total; day++) {
      const dt = new Date(month.year, month.month - 1, day);
      if (dt.getDay() === 0) continue;
      const iso = toISO(dt);
      if (!taken.has(iso)) return iso;
    }
    return month.key + "-" + String(total).padStart(2, "0");
  }

  function openEntryModal(monthKey, date) {
    const month = monthByKey(monthKey) || monthByKey(defaultRecordMonth()) || sortedMonths()[0];
    const existing = date ? month.days.find((d) => d.date === date) : null;
    const enr = enrollmentSummary();
    const chosenDate = existing ? existing.date : date || defaultDateForMonth(month);
    const p0 = existing ? n(existing.primary) : enr.primary;
    const u0 = existing ? n(existing.upper) : enr.upper;
    const maxDate = month.key + "-" + String(daysInMonth(month.year, month.month)).padStart(2, "0");

    const initialPhoto = existing && existing.photo ? existing.photo : null;
    const body =
      '<form id="entry-form"><div class="form-grid">' +
        '<div class="field"><label for="entry-date">Date</label><input id="entry-date" name="date" type="date" min="' +
          month.key + '-01" max="' + maxDate + '" value="' + chosenDate + '" required></div>' +
        '<div class="field"><label>Month</label><input value="' + esc(monthLabel(month)) + '" disabled></div>' +
        '<div class="field"><label for="entry-primary">Primary present</label><input id="entry-primary" name="primary" type="number" min="0" max="' +
          enr.primary + '" value="' + p0 + '" required><span class="hint">of ' + num(enr.primary, 0) + " enrolled</span></div>" +
        '<div class="field"><label for="entry-upper">Upper primary present</label><input id="entry-upper" name="upper" type="number" min="0" max="' +
          enr.upper + '" value="' + u0 + '" required><span class="hint">of ' + num(enr.upper, 0) + " enrolled</span></div>" +
        '<div class="full"><div class="photo-field">' +
          '<div class="photo-field-head"><div><h3>' + ICON.camera + " Meal photo for authentication</h3>" +
            "<p>Take a photo at the kitchen or serving point. The capture time and GPS coordinates are saved with this meal record.</p></div>" +
            '<div class="photo-field-actions">' +
              '<input id="entry-photo-input" type="file" accept="image/*" capture="environment" hidden>' +
              '<button type="button" class="btn btn-sm" id="entry-photo-take">' + ICON.camera + " Take photo</button>" +
              '<button type="button" class="btn btn-sm btn-danger" id="entry-photo-remove"' +
                (initialPhoto ? "" : " hidden") + ">" + ICON.trash + " Remove</button>" +
            "</div></div>" +
          '<div class="photo-preview" id="entry-photo-preview"' + (initialPhoto ? "" : " hidden") + ">" +
            '<img id="entry-photo-img" alt="Meal photo preview"' +
              (initialPhoto && initialPhoto.data ? ' src="' + esc(initialPhoto.data) + '"' : "") + ">" +
            '<div class="photo-meta"><strong id="entry-photo-location"></strong>' +
              '<span id="entry-photo-time"></span><span id="entry-photo-note"></span></div>' +
          "</div>" +
          '<p class="form-note" id="entry-photo-status"></p>' +
        "</div></div>" +
        '<div class="full"><div class="calc-preview" id="entry-preview"></div></div>' +
        '<div class="full"><p class="form-note" id="entry-error" style="color:var(--red-600);display:none"></p></div>' +
      "</div></form>";

    const root = openModal({
      title: existing ? "Edit meal record" : "Record meal",
      subtitle: monthLabel(month) + " · " + state.school.shortName,
      body,
      footer:
        '<button type="button" class="btn" data-close>Cancel</button>' +
        '<button type="submit" class="btn btn-primary" form="entry-form">' +
        (existing ? "Save changes" : "Save meal") + "</button>",
    });

    const form = root.querySelector("#entry-form");
    const errEl = root.querySelector("#entry-error");
    const preview = root.querySelector("#entry-preview");
    const updatePreview = () => {
      const p = Math.max(0, n(root.querySelector("#entry-primary").value));
      const u = Math.max(0, n(root.querySelector("#entry-upper").value));
      const rice = p * n(state.rates.primary.ricePerChildKg) + u * n(state.rates.upper.ricePerChildKg);
      const cost = p * n(state.rates.primary.cookingCost) + u * n(state.rates.upper.cookingCost);
      preview.innerHTML =
        "<div><span>Children</span><strong>" + num(p + u, 0) + "</strong></div>" +
        "<div><span>Rice</span><strong>" + num(rice, 2) + " kg</strong></div>" +
        "<div><span>Cooking cost</span><strong>" + money(cost, 2) + "</strong></div>";
    };
    const showError = (msg) => {
      errEl.textContent = msg;
      errEl.style.display = "block";
    };
    form.addEventListener("input", updatePreview);
    updatePreview();

    let pendingPhoto = initialPhoto ? clone(initialPhoto) : null;
    let pendingData = initialPhoto && initialPhoto.data ? initialPhoto.data : "";
    let photoBusy = false;
    const originalPhoto = initialPhoto ? clone(initialPhoto) : null;
    const photoInput = root.querySelector("#entry-photo-input");
    const photoTake = root.querySelector("#entry-photo-take");
    const photoRemove = root.querySelector("#entry-photo-remove");
    const photoBox = root.querySelector("#entry-photo-preview");
    const photoImg = root.querySelector("#entry-photo-img");
    const photoLocation = root.querySelector("#entry-photo-location");
    const photoTime = root.querySelector("#entry-photo-time");
    const photoNote = root.querySelector("#entry-photo-note");
    const photoStatus = root.querySelector("#entry-photo-status");
    const renderPhoto = (notice) => {
      const hasPhoto = Boolean(pendingPhoto);
      photoBox.hidden = !hasPhoto;
      photoRemove.hidden = !hasPhoto;
      photoTake.innerHTML = ICON.camera + (hasPhoto ? " Replace photo" : " Take photo");
      if (hasPhoto) {
        if (pendingData) photoImg.src = pendingData;
        photoLocation.textContent = photoLocationText(pendingPhoto);
        photoTime.textContent = pendingPhoto.takenAt
          ? "Captured " + fmtTimestamp(pendingPhoto.takenAt) : "Capture time not recorded";
        const map = photoMapUrl(pendingPhoto);
        photoNote.innerHTML = map
          ? '<a href="' + esc(map) + '" target="_blank" rel="noopener">Open location map</a>'
          : "No GPS coordinates recorded.";
      }
      photoStatus.textContent = notice || (hasPhoto
        ? "Photo attached. It will be saved with this meal record."
        : !navigator.geolocation
          ? "This browser cannot read GPS. You can still attach a photo without coordinates."
          : "No photo attached. A photo is optional but recommended for authentication.");
    };
    renderPhoto();
    if (initialPhoto && !pendingData && initialPhoto.id) {
      photoGet(initialPhoto.id).then((data) => {
        if (data && pendingPhoto && pendingPhoto.id === initialPhoto.id) {
          pendingData = data;
          renderPhoto();
        }
      }).catch(() => {});
    }
    photoTake.addEventListener("click", () => photoInput.click());
    photoRemove.addEventListener("click", () => {
      pendingPhoto = null;
      pendingData = "";
      photoImg.removeAttribute("src");
      renderPhoto();
    });
    photoInput.addEventListener("change", async () => {
      const file = photoInput.files && photoInput.files[0];
      if (!file) return;
      if (!/^image\//i.test(file.type || "")) {
        showError("Choose an image file for the meal photo.");
        photoInput.value = "";
        return;
      }
      photoBusy = true;
      photoTake.disabled = true;
      photoRemove.disabled = true;
      photoStatus.textContent = "Reading GPS location…";
      try {
        const pos = await getPosition();
        const takenAt = new Date().toISOString();
        const gpsLine = pos && pos.lat != null
          ? pos.lat.toFixed(5) + ", " + pos.lng.toFixed(5) +
            (pos.accuracy ? " · ±" + pos.accuracy + " m" : "")
          : "GPS not recorded";
        photoStatus.textContent = "Saving photo…";
        const data = await fileToDataUrl(file)
          .then((url) => shrinkPhoto(url, {
            lines: [
              state.school.name || state.school.shortName || "Mid Day Meal",
              fmtTimestamp(takenAt),
              gpsLine,
            ],
          }))
          .catch(() => "");
        if (!data || data.length > 1500000) {
          photoStatus.textContent = "Could not prepare that photo. Choose a JPEG or PNG image and try again.";
          photoInput.value = "";
          return;
        }
        pendingData = data;
        pendingPhoto = normalizePhoto({
          id: newPhotoId(),
          lat: pos && pos.lat != null ? pos.lat : null,
          lng: pos && pos.lng != null ? pos.lng : null,
          accuracy: pos && pos.accuracy ? pos.accuracy : 0,
          takenAt,
        });
        const notice = pos && pos.error === "denied"
          ? "Photo attached, but location permission was denied. Coordinates are not recorded."
          : pos && pos.error
            ? "Photo attached, but location is unavailable on this device."
            : "";
        renderPhoto(notice);
      } finally {
        photoBusy = false;
        photoTake.disabled = false;
        photoRemove.disabled = false;
        photoInput.value = "";
      }
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      errEl.style.display = "none";
      const inputDate = form.querySelector("#entry-date").value;
      const p = Math.round(n(form.querySelector("#entry-primary").value));
      const u = Math.round(n(form.querySelector("#entry-upper").value));
      if (!inputDate) return showError("Choose a date for the meal.");
      if (inputDate.slice(0, 7) !== month.key) return showError("The date must fall within " + monthLabel(month) + ".");
      if (p < 0 || u < 0) return showError("Present counts cannot be negative.");
      if (p > enr.primary) return showError("Primary present cannot exceed the roll of " + num(enr.primary, 0) + ".");
      if (u > enr.upper) return showError("Upper primary present cannot exceed the roll of " + num(enr.upper, 0) + ".");
      const duplicate = month.days.find((d) => d.date === inputDate && d !== existing);
      if (duplicate) return showError("A meal is already recorded for this date. Edit that row instead.");
      if (photoBusy) return showError("Wait for the photo to finish processing, then save again.");

      const previous = existing ? clone(existing) : null;
      const photoMeta = pendingPhoto
        ? {
            id: pendingPhoto.id,
            lat: pendingPhoto.lat,
            lng: pendingPhoto.lng,
            accuracy: pendingPhoto.accuracy,
            takenAt: pendingPhoto.takenAt,
          }
        : null;

      if (photoMeta && pendingData) {
        try {
          await photoPut(photoMeta.id, pendingData);
        } catch (err) {
          /* Browsers without IndexedDB keep the image in the state instead. */
          photoMeta.data = pendingData;
        }
      }

      let added = null;
      if (existing) {
        existing.date = inputDate;
        existing.primary = p;
        existing.upper = u;
        existing.photo = photoMeta;
      } else {
        added = { date: inputDate, primary: p, upper: u, photo: photoMeta };
        month.days.push(added);
      }
      month.days.sort((a, b) => a.date.localeCompare(b.date));
      UI.registerMonth = month.key;
      if (!saveState()) {
        if (previous) Object.assign(existing, previous);
        else if (added) month.days = month.days.filter((d) => d !== added);
        if (photoMeta && photoMeta.id && !photoMeta.data) photoDelete(photoMeta.id).catch(() => {});
        return showError("The browser could not save this record. Remove older photos or download a backup, then try again.");
      }
      if (originalPhoto && originalPhoto.id && (!photoMeta || photoMeta.id !== originalPhoto.id)) {
        photoDelete(originalPhoto.id).catch(() => {});
      }
      closeModal();
      toast(existing ? "Meal record updated" : "Meal recorded for " + fmtDate(inputDate, { day: "numeric", month: "short" }));
      render();
    });
  }

  function openLiftingModal(monthKey) {
    const ledger = computeLedger();
    const row = ledger.find((r) => r.month.key === monthKey);
    if (!row) return;
    const month = row.month;
    const body =
      '<form id="lifting-form"><div class="form-grid">' +
        '<div class="field"><label for="lift-primary">Primary rice lifted (kg)</label><input id="lift-primary" name="primary" type="number" min="0" step="0.01" value="' +
          n(row.liftP) + '"></div>' +
        '<div class="field"><label for="lift-upper">Upper primary rice lifted (kg)</label><input id="lift-upper" name="upper" type="number" min="0" step="0.01" value="' +
          n(row.liftU) + '"></div>' +
        '<div class="full"><div class="calc-preview" id="lift-preview"></div></div>' +
        '<div class="full"><p class="form-note">Opening stock: ' + kg(row.totalOpen) + " · Utilised this month: " + kg(row.stats.rice) +
          ". Lifted stock changes the closing balance but not the amount consumed.</p></div>" +
      "</div></form>";

    const root = openModal({
      title: "Rice lifted · " + monthLabel(month),
      subtitle: "Update the stock received from the depot",
      body,
      footer:
        '<button type="button" class="btn" data-close>Cancel</button>' +
        '<button type="submit" class="btn btn-primary" form="lifting-form">Save lifting</button>',
    });

    const form = root.querySelector("#lifting-form");
    const preview = root.querySelector("#lift-preview");
    const update = () => {
      const p = Math.max(0, n(root.querySelector("#lift-primary").value));
      const u = Math.max(0, n(root.querySelector("#lift-upper").value));
      const closeP = row.openP + p - row.stats.riceP;
      const closeU = row.openU + u - row.stats.riceU;
      preview.innerHTML =
        "<div><span>Lifted</span><strong>" + num(p + u, 2) + " kg</strong></div>" +
        "<div><span>Closing primary</span><strong>" + num(closeP, 2) + " kg</strong></div>" +
        "<div><span>Closing upper</span><strong>" + num(closeU, 2) + " kg</strong></div>";
    };
    form.addEventListener("input", update);
    update();

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const p = Math.max(0, n(form.querySelector("#lift-primary").value));
      const u = Math.max(0, n(form.querySelector("#lift-upper").value));
      month.riceLifted = { primary: round(p, 2), upper: round(u, 2) };
      saveState();
      closeModal();
      toast("Rice lifting updated for " + monthLabel(month));
      render();
    });
  }

  function invoiceItemRow(item) {
    const it = item || {};
    const qty = n(it.qty);
    const rate = n(it.rate);
    return '<tr class="voucher-item-row" data-amount="' + round(n(it.amount), 2) + '">' +
      '<td><input class="input inv-item" data-field="particulars" type="text" value="' + esc(it.particulars || "") +
        '" placeholder="e.g. Rice, pulses, gas refill"></td>' +
      '<td class="num"><input class="input inv-item" data-field="qty" type="number" min="0" step="0.01" value="' +
        (qty ? qty : "") + '"></td>' +
      '<td class="num"><input class="input inv-item" data-field="rate" type="number" min="0" step="0.01" value="' +
        (rate ? rate : "") + '"></td>' +
      '<td class="num item-amount">' + moneyExact(n(it.amount)) + "</td>" +
      '<td class="no-print"><button type="button" class="btn btn-icon" data-remove-item aria-label="Remove invoice line">' +
        ICON.trash + "</button></td>" +
    "</tr>";
  }

  function openInvoiceModal(monthKey, index) {
    const month = monthByKey(monthKey) || monthByKey(UI.expenditureMonth) || sortedMonths()[0];
    if (!month) return;
    const editing = Number.isInteger(index) && !!month.vouchers[index];
    const voucher = editing ? month.vouchers[index] : null;
    const initial = voucher
      ? (voucher.items.length
          ? voucher.items.slice()
          : (voucher.amount ? [{ particulars: "As per supplier invoice", qty: 1, rate: voucher.amount, amount: voucher.amount }] : []))
      : [];
    if (!initial.length) initial.push({ particulars: "", qty: 0, rate: 0, amount: 0 });
    const defaultDate = voucher && voucher.date
      ? voucher.date
      : (month.key === TODAY_KEY ? TODAY
        : month.key + "-" + String(new Date(month.year, month.month, 0).getDate()).padStart(2, "0"));

    const body =
      '<form id="invoice-form"><div class="form-grid">' +
        '<div class="field"><label for="invoice-date">Invoice date</label>' +
          '<input id="invoice-date" type="date" value="' + esc(defaultDate) + '" required></div>' +
        '<div class="field"><label for="invoice-supplier">Supplier</label>' +
          '<input id="invoice-supplier" type="text" value="' + esc(voucher ? voucher.supplier : "") +
          '" placeholder="e.g. BARKAT GENERAL STORE" required></div>' +
        '<div class="field"><label for="invoice-no">Invoice / bill number</label>' +
          '<input id="invoice-no" type="text" value="' + esc(voucher ? voucher.invoice : "") + '" placeholder="e.g. 3140"></div>' +
        '<div class="field"><label>Net payable</label><div class="invoice-total" id="invoice-total">' +
          moneyExact(voucher ? voucher.amount : 0) + "</div></div>" +
        '<div class="full"><div class="invoice-items-head"><div><h3>Invoice lines</h3>' +
          "<p>Enter each purchase with its quantity and rate. Amounts and the invoice total are calculated automatically.</p></div>" +
          '<button type="button" class="btn btn-sm" id="invoice-add-item">' + ICON.plus + "Add line</button></div>" +
          '<div class="table-wrap"><table class="data compact invoice-items-table"><thead><tr>' +
            '<th>Particulars</th><th class="num">Qty</th><th class="num">Rate (₹)</th><th class="num">Amount (₹)</th><th class="no-print"></th>' +
          '</tr></thead><tbody id="invoice-items-body">' + initial.map(invoiceItemRow).join("") + "</tbody></table></div></div>" +
        '<div class="full"><p class="form-note">Line amount = quantity × rate. The invoice total is the sum of the lines and updates the monthly cooking-cost reconciliation.</p></div>' +
        '<div class="full"><p class="form-note" id="invoice-error" style="color:var(--red-600);display:none"></p></div>' +
      "</div></form>";

    const root = openModal({
      title: editing ? "Edit supplier invoice" : "Add supplier invoice",
      subtitle: monthLabel(month) + " · itemised purchase voucher",
      wide: true,
      body,
      footer:
        (editing ? '<button type="button" class="btn btn-danger" id="invoice-delete" style="margin-right:auto">' +
          ICON.trash + "Delete</button>" : "") +
        '<button type="button" class="btn" data-close>Cancel</button>' +
        '<button type="submit" class="btn btn-primary" form="invoice-form">' +
          (editing ? "Save invoice" : "Add invoice") + "</button>",
    });

    const form = root.querySelector("#invoice-form");
    const tbody = root.querySelector("#invoice-items-body");
    const totalEl = root.querySelector("#invoice-total");
    const errEl = root.querySelector("#invoice-error");
    const showError = (message) => {
      errEl.textContent = message;
      errEl.style.display = "block";
    };
    const updateTotal = () => {
      let total = 0;
      $$(".voucher-item-row", tbody).forEach((row) => {
        total += n(row.dataset.amount);
      });
      totalEl.textContent = moneyExact(total);
      return total;
    };
    const recalcRow = (row) => {
      const qty = Math.max(0, n(row.querySelector('[data-field="qty"]').value));
      const rate = Math.max(0, n(row.querySelector('[data-field="rate"]').value));
      const amount = round(qty * rate, 2);
      row.dataset.amount = amount;
      row.querySelector(".item-amount").textContent = moneyExact(amount);
    };
    tbody.addEventListener("input", (e) => {
      const row = e.target.closest(".voucher-item-row");
      if (!row) return;
      recalcRow(row);
      updateTotal();
    });
    tbody.addEventListener("click", (e) => {
      const button = e.target.closest("[data-remove-item]");
      if (!button) return;
      const row = button.closest(".voucher-item-row");
      if (row) row.remove();
      if (!tbody.querySelector(".voucher-item-row")) tbody.insertAdjacentHTML("beforeend", invoiceItemRow());
      updateTotal();
    });
    root.querySelector("#invoice-add-item").addEventListener("click", () => {
      tbody.insertAdjacentHTML("beforeend", invoiceItemRow());
      const first = tbody.querySelector(".voucher-item-row:last-child [data-field='particulars']");
      if (first) first.focus();
      updateTotal();
    });
    updateTotal();

    const deleteButton = root.querySelector("#invoice-delete");
    if (deleteButton) {
      deleteButton.addEventListener("click", () => {
        closeModal();
        deleteVoucher(month.key, index);
      });
    }

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      errEl.style.display = "none";
      const date = form.querySelector("#invoice-date").value;
      const supplier = form.querySelector("#invoice-supplier").value.trim();
      const invoice = form.querySelector("#invoice-no").value.trim();
      if (!date) return showError("Choose the invoice date.");
      if (!supplier) return showError("Enter the supplier's name.");
      const items = [];
      $$(".voucher-item-row", tbody).forEach((row) => {
        const particulars = row.querySelector('[data-field="particulars"]').value.trim();
        const qty = Math.max(0, round(n(row.querySelector('[data-field="qty"]').value), 2));
        const rate = Math.max(0, round(n(row.querySelector('[data-field="rate"]').value), 2));
        const amount = Math.max(0, round(n(row.dataset.amount), 2));
        if (particulars || amount) items.push({ particulars, qty, rate, amount });
      });
      if (!items.length) return showError("Add at least one invoice line with particulars and an amount.");
      if (items.some((item) => !item.particulars)) return showError("Enter particulars for every invoice line.");
      if (items.some((item) => item.amount <= 0)) return showError("Each invoice line needs a quantity and rate greater than zero.");
      const amount = round(sum(items, (item) => item.amount), 2);
      const next = normalizeVoucher({ supplier, invoice, date, amount, items });
      if (editing) month.vouchers[index] = next;
      else month.vouchers.push(next);
      UI.expenditureMonth = month.key;
      UI.billsMonth = month.key;
      saveState();
      closeModal();
      toast(editing ? "Invoice updated" : "Invoice added for " + monthLabel(month));
      render();
    });
  }

  function openGenerateInvoicesModal(monthKey) {
    const month = monthByKey(monthKey) || monthByKey(UI.billsMonth) || sortedMonths()[0];
    if (!month) return;
    const stats = monthStats(month);
    if (!stats.present) {
      toast("Add meal records for " + monthLabel(month) + " before generating invoices.", "error");
      return;
    }
    const prices = Object.assign({}, catalogDefaultPrices(), state.invoicePrices || {});
    month.vouchers.forEach((voucher) => {
      (voucher.items || []).forEach((item) => {
        if (item.particulars && n(item.rate) > 0) prices[item.particulars] = n(item.rate);
      });
    });
    const draft = invoiceDraft(month, prices);

    const catalogRow = (item) =>
      '<tr class="gen-row" data-kind="catalog" data-item="' + esc(item.key) + '" data-amount="' + item.amount + '">' +
        '<td><input class="input gen-name" type="text" value="' + esc(item.particulars) +
          '" aria-label="Particulars"></td>' +
        '<td class="num gen-qty">' + num(item.qty, 2) + "</td>" +
        '<td class="num"><input class="input gen-rate" type="number" min="0" step="0.01" value="' +
          n(prices[item.key]) + '" aria-label="Rate for ' + esc(item.particulars) + '"></td>' +
        '<td class="num gen-amount">' + moneyExact(item.amount) + "</td>" +
        '<td class="no-print"><button type="button" class="btn btn-icon" data-remove-line aria-label="Remove line">' +
          ICON.trash + "</button></td>" +
      "</tr>";

    const customRow = () =>
      '<tr class="gen-row" data-kind="custom" data-amount="0">' +
        '<td><input class="input gen-name" type="text" placeholder="New particular"></td>' +
        '<td class="num"><input class="input gen-qty" type="number" min="0" step="0.01" aria-label="Quantity"></td>' +
        '<td class="num"><input class="input gen-rate" type="number" min="0" step="0.01" aria-label="Rate"></td>' +
        '<td class="num gen-amount">' + moneyExact(0) + "</td>" +
        '<td class="no-print"><button type="button" class="btn btn-icon" data-remove-line aria-label="Remove line">' +
          ICON.trash + "</button></td>" +
      "</tr>";

    const supplierBlock = (entry) =>
      '<section class="gen-supplier" data-supplier="' + esc(entry.supplier) +
        '" data-keys="' + esc((entry.keys || []).join(",")) + '">' +
        '<div class="gen-supplier-head">' +
          '<input class="input gen-supplier-name" type="text" value="' + esc(entry.supplier) +
            '" aria-label="Store name" required>' +
          '<span class="gen-supplier-total">' + moneyExact(entry.total) + "</span></div>" +
        '<table class="data compact invoice-items-table"><thead><tr>' +
          '<th>Particulars</th><th class="num">Qty</th><th class="num">Rate (₹)</th>' +
          '<th class="num">Amount (₹)</th><th class="no-print"></th>' +
        "</tr></thead><tbody>" +
          entry.items.map(catalogRow).join("") +
        "</tbody></table>" +
        '<button type="button" class="btn btn-sm gen-add" data-add-line>' + ICON.plus +
          "Add particular</button>" +
      "</section>";

    const body =
      '<form id="gen-invoice-form">' +
        '<div class="note info" style="margin-bottom:14px"><span>' + ICON.alert + "</span><div>" +
          "Each particular can be renamed, rates can be changed (the quantity follows), and extra " +
          "particulars can be added to any supplier's bill. Amounts start from the month's cooking-cost " +
          "pools (pulses, vegetables, oil, salt and fuel)." +
        "</div></div>" +
        '<div class="gen-summary">' +
          "<span><strong>" + num(stats.present, 0) + "</strong> child-days</span>" +
          "<span>Cooking cost <strong>" + moneyExact(stats.cost) + "</strong></span>" +
          '<span>Invoice total <strong id="gen-grand-total">' +
            moneyExact(sum(draft.suppliers, (s) => s.total)) + "</strong></span>" +
          '<span>Difference <strong id="gen-variance">' + moneyExact(0) + "</strong></span>" +
          '<span>Invoices <strong id="gen-count">' + draft.suppliers.length + "</strong></span>" +
        "</div>" +
        draft.suppliers.map(supplierBlock).join("") +
        '<p class="form-note">Invoices are dated ' +
          esc(fmtDate(invoiceDateFor(month), { day: "numeric", month: "short", year: "numeric" })) +
          " and numbered on from the last invoice recorded for each supplier.</p>" +
      "</form>";

    const root = openModal({
      title: "Generate supplier invoices",
      subtitle: monthLabel(month) + " · from the daily register and feeding norms",
      wide: true,
      body,
      footer:
        '<button type="button" class="btn" data-close>Cancel</button>' +
        '<button type="submit" class="btn btn-primary" id="gen-submit" form="gen-invoice-form">Generate ' +
          draft.suppliers.length + " invoices</button>",
    });
    root.querySelector(".modal").classList.add("scroll-body");

    const form = root.querySelector("#gen-invoice-form");
    const grandEl = root.querySelector("#gen-grand-total");
    const varianceEl = root.querySelector("#gen-variance");
    const countEl = root.querySelector("#gen-count");
    const submitBtn = root.querySelector("#gen-submit");
    const updateTotals = () => {
      let grand = 0;
      let count = 0;
      $$(".gen-supplier", root).forEach((section) => {
        let total = 0;
        const rows = $$(".gen-row", section);
        rows.forEach((row) => { total += n(row.dataset.amount); });
        if (rows.length) count += 1;
        section.querySelector(".gen-supplier-total").textContent = moneyExact(total);
        grand += total;
      });
      grandEl.textContent = moneyExact(grand);
      varianceEl.textContent = moneyExact(grand - stats.cost);
      countEl.textContent = String(count);
      if (submitBtn) submitBtn.textContent = "Generate " + count + (count === 1 ? " invoice" : " invoices");
      return grand;
    };

    form.addEventListener("input", (e) => {
      const row = e.target.closest(".gen-row");
      if (!row) return;
      if (row.dataset.kind === "custom") {
        const qty = Math.max(0, n(row.querySelector(".gen-qty").value));
        const rate = Math.max(0, n(row.querySelector(".gen-rate").value));
        const amount = round(qty * rate, 2);
        row.dataset.amount = amount;
        row.querySelector(".gen-amount").textContent = moneyExact(amount);
        updateTotals();
      } else if (e.target.classList.contains("gen-rate")) {
        const rate = Math.max(0, n(e.target.value));
        prices[row.dataset.item] = rate;
        const amount = n(row.dataset.amount);
        row.querySelector(".gen-qty").textContent = num(rate ? round(amount / rate, 2) : 0, 2);
      }
    });

    form.addEventListener("click", (e) => {
      const add = e.target.closest("[data-add-line]");
      if (add) {
        const section = add.closest(".gen-supplier");
        section.querySelector("tbody").insertAdjacentHTML("beforeend", customRow());
        const input = section.querySelector("tbody tr:last-child .gen-name");
        if (input) input.focus();
        return;
      }
      const remove = e.target.closest("[data-remove-line]");
      if (remove) {
        const row = remove.closest(".gen-row");
        if (row) row.remove();
        updateTotals();
      }
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const taken = new Set();
      const existing = new Map();
      const supplierNames = Object.assign({}, defaultSupplierNames(), state.suppliers || {});
      month.vouchers.forEach((voucher) => {
        if (voucher.supplier && voucher.invoice) {
          existing.set(String(voucher.supplier).trim().toUpperCase(), voucher.invoice);
        }
      });
      const vouchers = [];
      $$(".gen-supplier", root).forEach((section) => {
        const nameInput = section.querySelector(".gen-supplier-name");
        const supplier = String(nameInput ? nameInput.value : section.dataset.supplier || "").trim();
        if (!supplier) return;
        (section.dataset.keys || "").split(",").filter(Boolean).forEach((key) => {
          supplierNames[key] = supplier;
        });
        const items = [];
        $$(".gen-row", section).forEach((row) => {
          const particulars = row.querySelector(".gen-name").value.trim();
          const rate = Math.max(0, round(n(row.querySelector(".gen-rate").value), 2));
          const amount = Math.max(0, round(n(row.dataset.amount), 2));
          if (!particulars || amount <= 0) return;
          const qty = row.dataset.kind === "custom"
            ? Math.max(0, round(n(row.querySelector(".gen-qty").value), 2))
            : (rate ? round(amount / rate, 2) : 0);
          items.push({ particulars, qty, rate, amount });
        });
        if (!items.length) return;
        const voucher = normalizeVoucher({
          supplier,
          invoice: existing.get(supplier.toUpperCase()) || nextInvoiceNumber(supplier, taken, month.key),
          date: invoiceDateFor(month),
          amount: round(sum(items, (item) => item.amount), 2),
          items,
        });
        if (voucher) vouchers.push(voucher);
      });
      if (!vouchers.length) {
        toast("Add at least one invoice line with particulars and an amount.", "error");
        return;
      }
      month.vouchers = vouchers;
      state.invoicePrices = Object.assign({}, state.invoicePrices, prices);
      state.suppliers = supplierNames;
      UI.billsMonth = month.key;
      UI.billsSheet = "vouchers";
      UI.expenditureMonth = month.key;
      saveState();
      closeModal();
      toast(vouchers.length + " invoices generated for " + monthLabel(month));
      navigate("bills");
    });
  }

  async function deleteVoucher(monthKey, index) {
    const month = monthByKey(monthKey);
    if (!month || !month.vouchers[index]) return;
    const voucher = month.vouchers[index];
    const ok = await confirmDialog({
      title: "Delete supplier invoice",
      message: "Delete the invoice " + (voucher.invoice ? "no. " + voucher.invoice + " " : "") + "from " +
        (voucher.supplier || "this supplier") + " for " + moneyExact(voucher.amount) +
        "? The monthly expenditure and invoice total will be recalculated.",
      confirmLabel: "Delete invoice",
      danger: true,
    });
    if (!ok) return;
    month.vouchers.splice(index, 1);
    saveState();
    toast("Invoice deleted");
    render();
  }

  function openEnrollmentModal() {
    const rows = state.enrollment.map((r, i) =>
      "<tr><td><strong>" + esc(r.class) + "</strong></td><td>" + esc(r.stage) + "</td>" +
      '<td class="num"><input class="input enr-input" data-index="' + i + '" data-field="boys" type="number" min="0" max="200" value="' +
        num(r.boys, 0) + '" style="width:76px;text-align:center;padding:6px"></td>' +
      '<td class="num"><input class="input enr-input" data-index="' + i + '" data-field="girls" type="number" min="0" max="200" value="' +
        num(r.girls, 0) + '" style="width:76px;text-align:center;padding:6px"></td>' +
      '<td class="num strong" id="enr-total-' + i + '">' + num(n(r.boys) + n(r.girls), 0) + "</td></tr>"
    ).join("");

    const body =
      '<form id="enrollment-form"><div class="table-wrap"><table class="data compact">' +
        '<thead><tr><th>Class</th><th>Stage</th><th class="num">Boys</th><th class="num">Girls</th><th class="num">Total</th></tr></thead>' +
        "<tbody>" + rows + "</tbody></table></div>" +
        '<p class="form-note" style="margin-top:12px">The roll is used as the default present count for new meal records and for MPR beneficiaries.</p>' +
      "</form>";

    const root = openModal({
      title: "Update enrollment", subtitle: "Class-wise school roll", wide: true, body,
      footer:
        '<button type="button" class="btn" data-close>Cancel</button>' +
        '<button type="submit" class="btn btn-primary" form="enrollment-form">Save enrollment</button>',
    });

    const form = root.querySelector("#enrollment-form");
    form.addEventListener("input", (e) => {
      const input = e.target.closest(".enr-input");
      if (!input) return;
      const index = n(input.dataset.index);
      const b = n(form.querySelector('[data-index="' + index + '"][data-field="boys"]').value);
      const g = n(form.querySelector('[data-index="' + index + '"][data-field="girls"]').value);
      const totalEl = root.querySelector("#enr-total-" + index);
      if (totalEl) totalEl.textContent = num(b + g, 0);
    });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      state.enrollment = state.enrollment.map((row, i) => {
        const b = Math.max(0, Math.round(n(form.querySelector('[data-index="' + i + '"][data-field="boys"]').value)));
        const g = Math.max(0, Math.round(n(form.querySelector('[data-index="' + i + '"][data-field="girls"]').value)));
        return Object.assign({}, row, { boys: b, girls: g });
      });
      saveState();
      closeModal();
      toast("Enrollment updated");
      render();
    });
  }

  /* A session starts in March and opens twelve monthly registers through
     February, covering a March-to-March academic year. */
  function sessionStartOptions(startYear) {
    return [
      { key: startYear + "-03", month: 3, year: startYear },
    ];
  }

  function nextAcademicYear() {
    const hit = String(state.school.academicYear || "").match(/^(\d{4})-(\d{2})$/);
    if (!hit) return "";
    const start = Number(hit[1]) + 1;
    return start + "-" + String((start + 1) % 100).padStart(2, "0");
  }

  function openNewYearModal() {
    const ledger = computeLedger();
    const last = ledger[ledger.length - 1];
    const nowYear = new Date().getFullYear();
    const label = nextAcademicYear() || (nowYear + "-" + String((nowYear + 1) % 100).padStart(2, "0"));
    const startYear = Number(label.slice(0, 4)) || nowYear;
    const defaultStartMonth = 3;
    const monthOptions = (year, selectedMonth) => sessionStartOptions(year).map((item) =>
      '<option value="' + item.key + '"' + (item.month === selectedMonth ? " selected" : "") + ">" +
      MONTH_NAMES[item.month - 1] + " " + item.year + "</option>").join("");
    const openP = Math.max(0, round(last.closeP, 2));
    const openU = Math.max(0, round(last.closeU, 2));

    const body =
      '<form id="year-form"><div class="form-grid">' +
        '<div class="field"><label for="year-label">New academic year</label>' +
          '<input id="year-label" name="year" value="' + esc(label) + '" placeholder="2027-28" required>' +
          '<span class="hint">Use the format 2027-28</span></div>' +
        '<div class="field"><label for="year-start">Session starts</label>' +
          '<select id="year-start" name="start">' + monthOptions(startYear, defaultStartMonth) + "</select>" +
          '<span class="hint">Twelve months, March to February</span></div>' +
        '<div class="field"><label for="year-rice-p">Opening rice — primary (kg)</label>' +
          '<input id="year-rice-p" type="number" min="0" step="0.01" value="' + openP + '">' +
          '<span class="hint">Current closing ' + num(last.closeP, 2) + " kg</span></div>" +
        '<div class="field"><label for="year-rice-u">Opening rice — upper primary (kg)</label>' +
          '<input id="year-rice-u" type="number" min="0" step="0.01" value="' + openU + '">' +
          '<span class="hint">Current closing ' + num(last.closeU, 2) + " kg</span></div>" +
        '<div class="full"><div class="note info"><span>' + ICON.alert + "</span><div>" +
          "A full backup of <strong>" + esc(state.school.academicYear) + "</strong> will download first. " +
          "The registers then start empty for <strong id=\"year-target\">" + esc(label) + "</strong>; enrollment, feeding rates, cooks and the school profile are copied forward.</div></div></div>" +
        '<div class="full"><label style="display:flex;align-items:flex-start;gap:9px;font-size:12.5px;color:var(--ink-soft);line-height:1.5">' +
          '<input type="checkbox" id="year-confirm" style="margin-top:3px">' +
          "<span>I understand the current session will be removed from the app and kept only in the downloaded backup.</span></label></div>" +
        '<div class="full"><p class="form-note" id="year-error" style="color:var(--red-600);display:none"></p></div>' +
      "</div></form>";

    const root = openModal({
      title: "Start new academic year",
      subtitle: "Archive the current session and open fresh registers",
      body,
      footer:
        '<button type="button" class="btn" data-close>Cancel</button>' +
        '<button type="submit" class="btn btn-primary" form="year-form">Start new year</button>',
    });

    const form = root.querySelector("#year-form");
    const errEl = root.querySelector("#year-error");
    const labelInput = root.querySelector("#year-label");
    const startSelect = root.querySelector("#year-start");
    const showError = (msg) => {
      errEl.textContent = msg;
      errEl.style.display = "block";
    };

    labelInput.addEventListener("input", () => {
      const hit = labelInput.value.trim().match(/^(\d{4})-(\d{2})$/);
      const year = hit ? Number(hit[1]) : startYear;
      const selectedMonth = Number(String(startSelect.value).slice(5)) || defaultStartMonth;
      startSelect.innerHTML = monthOptions(year, selectedMonth);
      const target = root.querySelector("#year-target");
      if (target) target.textContent = labelInput.value.trim() || label;
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      errEl.style.display = "none";
      const nextLabel = labelInput.value.trim();
      const hit = nextLabel.match(/^(\d{4})-(\d{2})$/);
      if (!hit) return showError("Use the format 2027-28.");
      const y1 = Number(hit[1]);
      const y2 = Number(hit[2]);
      if (y2 !== (y1 + 1) % 100) return showError("The second year must follow the first, for example 2027-28.");
      if (!root.querySelector("#year-confirm").checked) return showError("Tick the confirmation box to continue.");
      const startKey = startSelect.value;
      if (!/^\d{4}-03$/.test(startKey)) {
        return showError("The session must start in March.");
      }
      const riceP = Math.max(0, n(root.querySelector("#year-rice-p").value));
      const riceU = Math.max(0, n(root.querySelector("#year-rice-u").value));
      startNewYear(nextLabel, startKey, riceP, riceU);
    });
  }

  async function startNewYear(label, startKey, openP, openU) {
    const previous = state.school.academicYear;
    const startYear = Number(label.slice(0, 4));
    const startHit = String(startKey || "").match(/^(\d{4})-(\d{2})$/);
    let year = startHit ? Number(startHit[1]) : startYear;
    let month = startHit ? Number(startHit[2]) : 11;
    const months = [];
    /* Open twelve consecutive monthly registers from March. A March 2026
       start therefore runs through February 2027. */
    for (let i = 0; i < 12; i++) {
      months.push({
        key: year + "-" + String(month).padStart(2, "0"),
        name: MONTH_NAMES[month - 1],
        short: MONTH_SHORT[month - 1],
        year, month,
        days: [],
        riceLifted: { primary: 0, upper: 0 },
        vouchers: [],
      });
      month += 1;
      if (month > 12) { month = 1; year += 1; }
    }
    const archiveYear = String(previous || "session").replace(/[^0-9A-Za-z-]+/g, "-");
    const photos = await collectPhotos();
    downloadFile("mdm-" + archiveYear + "-final-" + TODAY + ".json",
      JSON.stringify(Object.assign({}, state, { photos }), null, 2), "application/json");
    state.months = months;
    state.openingRice = { primary: openP, upper: openU };
    state.school.academicYear = label;
    if (saveState()) await photoClear().catch(() => {});
    UI.registerMonth = months[0].key;
    UI.reportMonth = months[0].key;
    UI.expenditureMonth = months[0].key;
    UI.billsMonth = months[0].key;
    closeModal();
    toast("Academic year " + label + " started");
    render(true);
  }

  /* ---------------------------------------------------------
     Export helpers
     --------------------------------------------------------- */
  function csvCell(value) {
    const s = String(value == null ? "" : value);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function downloadFile(name, content, mime) {
    /* Inside the Android wrapper, hand the file to the system document picker
       instead of relying on a blob download, which Android WebView blocks. */
    if (window.MdmAndroid && typeof window.MdmAndroid.saveTextFile === "function") {
      try {
        window.MdmAndroid.saveTextFile(name, String(content), mime || "text/plain;charset=utf-8");
        return;
      } catch (err) { /* fall back to a browser download */ }
    }
    const blob = new Blob([content], { type: mime || "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function exportRegisterCsv(monthKey) {
    const month = monthByKey(monthKey);
    if (!month) return;
    const header = ["Date", "Day", "Primary present", "Upper primary present", "Total present", "Rice (kg)", "Cooking cost (INR)"];
    const rows = month.days.slice().sort((a, b) => a.date.localeCompare(b.date)).map((d) => {
      const rice = n(d.primary) * n(state.rates.primary.ricePerChildKg) + n(d.upper) * n(state.rates.upper.ricePerChildKg);
      const cost = n(d.primary) * n(state.rates.primary.cookingCost) + n(d.upper) * n(state.rates.upper.cookingCost);
      return [d.date, fmtDate(d.date, { weekday: "long" }), n(d.primary), n(d.upper), n(d.primary) + n(d.upper), round(rice, 2), round(cost, 2)];
    });
    const stats = monthStats(month);
    const content = [header].concat(rows).concat([
      ["TOTAL", "", stats.presentP, stats.presentU, stats.present, round(stats.rice, 2), round(stats.cost, 2)],
    ]).map((r) => r.map(csvCell).join(",")).join("\r\n");
    downloadFile("mdm-register-" + month.key + ".csv", "\ufeff" + content, "text/csv;charset=utf-8");
    toast("Register CSV downloaded");
  }

  function exportAllCsv() {
    const header = ["Month", "Date", "Day", "Primary present", "Upper primary present", "Total present", "Rice (kg)", "Cooking cost (INR)"];
    const rows = [];
    sortedMonths().forEach((month) => {
      month.days.slice().sort((a, b) => a.date.localeCompare(b.date)).forEach((d) => {
        const rice = n(d.primary) * n(state.rates.primary.ricePerChildKg) + n(d.upper) * n(state.rates.upper.ricePerChildKg);
        const cost = n(d.primary) * n(state.rates.primary.cookingCost) + n(d.upper) * n(state.rates.upper.cookingCost);
        rows.push([monthLabel(month), d.date, fmtDate(d.date, { weekday: "long" }), n(d.primary), n(d.upper),
          n(d.primary) + n(d.upper), round(rice, 2), round(cost, 2)]);
      });
    });
    const content = [header].concat(rows).map((r) => r.map(csvCell).join(",")).join("\r\n");
    downloadFile("mdm-register-all-months.csv", "\ufeff" + content, "text/csv;charset=utf-8");
    toast("All months exported");
  }

  function exportMprCsv(monthKey) {
    const data = buildMprRows(monthKey);
    const header = ["S.No", "Stage", "Enrolment", "Schools (total/covered)", "Opening (kg)", "Lifted (kg)",
      "Available (kg)", "Utilised (kg)", "Balance (kg)", "Beneficiaries", "Avg days", "Avg children",
      "Progressive days", "Amount (INR)", "Progressive amount (INR)"];
    const rows = data.rows.map((r) => [r.sno, r.label, r.enrolment, r.schools, round(r.opening, 2), round(r.lifted, 2),
      round(r.available, 2), round(r.utilized, 2), round(r.balance, 2), r.beneficiaries, r.days,
      round(r.avgChildren, 1), r.progDays, round(r.amount, 0), round(r.progAmount, 0)]);
    const content = [header].concat(rows).map((r) => r.map(csvCell).join(",")).join("\r\n");
    downloadFile("mdm-mpr-" + monthKey + ".csv", "\ufeff" + content, "text/csv;charset=utf-8");
    toast("MPR CSV downloaded");
  }

  function exportLedgerCsv() {
    const header = ["Month", "Primary opening", "Primary lifted", "Primary utilised", "Primary closing",
      "Upper opening", "Upper lifted", "Upper utilised", "Upper closing", "Total closing"];
    const rows = computeLedger().map((r) => [monthLabel(r.month), round(r.openP, 2), round(r.liftP, 2),
      round(r.stats.riceP, 2), round(r.closeP, 2), round(r.openU, 2), round(r.liftU, 2),
      round(r.stats.riceU, 2), round(r.closeU, 2), round(r.totalClose, 2)]);
    const content = [header].concat(rows).map((r) => r.map(csvCell).join(",")).join("\r\n");
    downloadFile("mdm-rice-ledger-2026.csv", "\ufeff" + content, "text/csv;charset=utf-8");
    toast("Rice ledger CSV downloaded");
  }

  function exportVouchersCsv(monthKey) {
    const month = monthByKey(monthKey);
    if (!month || !month.vouchers.length) {
      toast("No invoices to export for this month.", "error");
      return;
    }
    const header = ["Month", "Invoice date", "Supplier", "Invoice no.", "Amount (INR)"];
    const rows = month.vouchers
      .slice()
      .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")))
      .map((v) => [monthLabel(month), v.date || "", v.supplier || "", v.invoice || "", round(v.amount, 2)]);
    rows.push(["", "", "", "TOTAL", round(sum(month.vouchers, (v) => v.amount), 2)]);
    const content = [header].concat(rows).map((r) => r.map(csvCell).join(",")).join("\r\n");
    downloadFile("mdm-invoices-" + month.key + ".csv", "\ufeff" + content, "text/csv;charset=utf-8");
    toast("Invoice CSV downloaded");
  }

  function exportAllVouchersCsv() {
    const header = ["Month", "Invoice date", "Supplier", "Invoice no.", "Amount (INR)"];
    const rows = [];
    let total = 0;
    sortedMonths().forEach((month) => {
      month.vouchers
        .slice()
        .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")))
        .forEach((v) => {
          total += n(v.amount);
          rows.push([monthLabel(month), v.date || "", v.supplier || "", v.invoice || "", round(v.amount, 2)]);
        });
    });
    if (!rows.length) {
      toast("No invoices to export.", "error");
      return;
    }
    rows.push(["", "", "", "TOTAL", round(total, 2)]);
    const content = [header].concat(rows).map((r) => r.map(csvCell).join(",")).join("\r\n");
    downloadFile("mdm-invoices-all.csv", "\ufeff" + content, "text/csv;charset=utf-8");
    toast("All invoices downloaded");
  }

  async function collectPhotos() {
    const referenced = new Set();
    state.months.forEach((month) => month.days.forEach((day) => {
      if (day.photo && day.photo.id) referenced.add(day.photo.id);
    }));
    let stored = {};
    try {
      stored = await photoAll();
    } catch (err) {
      stored = {};
    }
    const photos = {};
    Object.keys(stored).forEach((id) => {
      if (referenced.has(id)) photos[id] = stored[id];
    });
    /* Photos embedded by browsers without IndexedDB also belong in the backup. */
    state.months.forEach((month) => month.days.forEach((day) => {
      if (day.photo && day.photo.data) photos[day.photo.id] = day.photo.data;
    }));
    return photos;
  }

  async function exportBackup() {
    const photos = await collectPhotos();
    const payload = Object.assign({}, state, { photos });
    const count = Object.keys(photos).length;
    downloadFile("mdm-backup-" + TODAY + ".json", JSON.stringify(payload, null, 2), "application/json");
    toast(count ? "Backup downloaded with " + count + " meal photo(s)" : "Backup downloaded");
  }

  /* ---------------------------------------------------------
     Navigation & rendering
     --------------------------------------------------------- */
  const RENDERERS = {
    dashboard: renderDashboard,
    register: renderRegister,
    report: renderReport,
    ledger: renderLedger,
    expenditure: renderExpenditure,
    bills: renderBills,
    enrollment: renderEnrollment,
    settings: renderSettings,
  };

  function hashView() {
    const key = location.hash.replace(/^#\/?/, "");
    return VIEW_META[key] ? key : "dashboard";
  }

  function updateChrome() {
    const meta = VIEW_META[UI.view] || VIEW_META.dashboard;
    document.getElementById("page-title").textContent = meta.title;
    document.getElementById("page-eyebrow").textContent = UI.view === "dashboard"
      ? "Mid Day Meal · " + state.school.academicYear
      : meta.eyebrow;
    document.getElementById("today-label").textContent = fmtDate(TODAY, {
      weekday: "short", day: "numeric", month: "short", year: "numeric",
    });
    $$(".nav-item").forEach((btn) => {
      const active = btn.dataset.view === UI.view;
      btn.classList.toggle("active", active);
      if (active) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
  }

  function render(scrollToTop) {
    if (!VIEW_META[UI.view]) UI.view = "dashboard";
    updateChrome();
    const host = document.getElementById("view");
    host.innerHTML = (RENDERERS[UI.view] || renderDashboard)();
    if (UI.view === "settings") {
      const form = document.getElementById("school-form");
      if (form) {
        form.addEventListener("submit", onSchoolSubmit);
        const cooksInput = form.querySelector('[name="cooks"]');
        const nameList = form.querySelector("#cook-name-list");
        if (cooksInput && nameList) {
          cooksInput.addEventListener("input", () => {
            const count = Math.max(0, Math.min(30, Math.round(n(cooksInput.value))));
            const names = $$(".cook-name-input", nameList).map((input) => input.value);
            nameList.innerHTML = count
              ? cookNameRows(count, names)
              : '<p class="form-note">Set the number of cooks to add their names.</p>';
          });
        }
      }
      const ratesForm = document.getElementById("rates-form");
      if (ratesForm) ratesForm.addEventListener("submit", onRatesSubmit);
      const billForm = document.getElementById("bill-form");
      if (billForm) billForm.addEventListener("submit", onBillChargesSubmit);
      const storesForm = document.getElementById("stores-form");
      if (storesForm) storesForm.addEventListener("submit", onStoresSubmit);
    }
    if (UI.view === "report") {
      const mdForm = document.getElementById("mdentry-form");
      if (mdForm) mdForm.addEventListener("submit", onMdEntrySubmit);
    }
    if (scrollToTop) window.scrollTo(0, 0);
  }

  function navigate(view) {
    if (!VIEW_META[view]) view = "dashboard";
    if (location.hash !== "#" + view) history.pushState(null, "", "#" + view);
    UI.view = view;
    closeSidebar();
    render(true);
  }

  /* ---------------------------------------------------------
     Actions
     --------------------------------------------------------- */
  async function deleteEntry(monthKey, date) {
    const month = monthByKey(monthKey);
    if (!month) return;
    const ok = await confirmDialog({
      title: "Delete meal record",
      message: "Delete the meal recorded on " + fmtDate(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) +
        "? The monthly totals and rice ledger will be recalculated.",
      confirmLabel: "Delete record",
      danger: true,
    });
    if (!ok) return;
    const removed = month.days.find((d) => d.date === date);
    month.days = month.days.filter((d) => d.date !== date);
    if (saveState() && removed && removed.photo && removed.photo.id) {
      photoDelete(removed.photo.id).catch(() => {});
    }
    toast("Meal record deleted");
    render();
  }

  async function resetData() {
    const ok = await confirmDialog({
      title: "Clear all registers",
      message: "This deletes every meal record, rice lift, supplier voucher and meal photo on this device. School profile, enrollment, feeding norms and bill settings are kept. Export a backup first if you need the old records.",
      confirmLabel: "Clear all records",
      danger: true,
    });
    if (!ok) return;
    state = hydrate({
      school: state.school,
      rates: state.rates,
      enrollment: state.enrollment,
      billCharges: state.billCharges,
      suppliers: state.suppliers,
      invoicePrices: state.invoicePrices,
      openingRice: { primary: 0, upper: 0 },
      months: [],
    });
    if (saveState()) await photoClear().catch(() => {});
    UI.registerMonth = latestDataMonth();
    UI.reportMonth = latestDataMonth();
    UI.expenditureMonth = latestDataMonth();
    UI.billsMonth = latestDataMonth();
    render(true);
    toast("All registers cleared");
  }

  async function importBackup(file) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || !Array.isArray(parsed.months) || !parsed.school || !parsed.rates) {
        throw new Error("Invalid backup");
      }
      const ok = await confirmDialog({
        title: "Restore backup",
        message: "Replace all data on this device with “" + file.name + "”? Any edits made since that backup will be lost.",
        confirmLabel: "Restore backup",
      });
      if (!ok) return;
      state = hydrate(parsed);
      const importedPhotos = parsed.photos && typeof parsed.photos === "object" ? parsed.photos : {};
      try {
        await photoClear();
        for (const id of Object.keys(importedPhotos)) {
          const data = importedPhotos[id];
          if (/^[a-z0-9-]{6,48}$/i.test(id) && typeof data === "string" && /^data:image\/[a-z0-9.+-]+;base64,/i.test(data)) {
            await photoPut(id, data);
          }
        }
      } catch (err) {
        /* Embedded photo data in the state still renders if IndexedDB is unavailable. */
      }
      saveState();
      UI.registerMonth = latestDataMonth();
      UI.reportMonth = latestDataMonth();
      UI.expenditureMonth = latestDataMonth();
      render();
      toast("Backup restored");
    } catch (err) {
      toast("Could not restore that file. Choose an MDM backup JSON.", "error");
    }
  }

  function onSchoolSubmit(e) {
    e.preventDefault();
    const form = e.target;
    const get = (name) => {
      const el = form.querySelector('[name="' + name + '"]');
      return el ? el.value.trim() : "";
    };
    const name = get("name");
    const shortName = get("shortName");
    const block = get("block");
    const year = get("academicYear");
    if (!name || !shortName || !block || !year) {
      toast("School name, short name, block and academic year are required.", "error");
      return;
    }
    const cooks = Math.max(0, Math.min(30, Math.round(n(get("cooks")))));
    const honorarium = Math.max(0, Math.round(n(get("honorariumPerCook"))));
    const pre = Math.max(0, Math.round(n(get("prePrimaryEnrollment"))));
    const cookNames = Array.from(form.querySelectorAll(".cook-name-input"))
      .map((input) => input.value.trim())
      .slice(0, cooks);
    if (pre > enrollmentSummary().primary) {
      toast("Pre-primary children cannot exceed the primary enrollment.", "error");
      return;
    }
    state.school = Object.assign({}, state.school, {
      name,
      shortName,
      block,
      academicYear: year,
      region: get("region"),
      cooks,
      cookNames,
      honorariumPerCook: honorarium,
      prePrimaryEnrollment: pre,
      schoolCode: get("schoolCode"),
      village: get("village"),
      district: get("district"),
      schoolType: get("schoolType"),
      area: get("area"),
      category: get("category"),
    });
    saveState();
    toast("School profile saved");
    render();
  }

  function onStoresSubmit(e) {
    e.preventDefault();
    const form = e.target;
    const suppliers = Object.assign({}, defaultSupplierNames(), state.suppliers || {});
    INVOICE_CATALOG.forEach((group) => {
      const input = form.querySelector('[data-store="' + group.key + '"]');
      const name = input ? input.value.trim() : "";
      suppliers[group.key] = name || group.supplier;
    });
    state.suppliers = suppliers;
    saveState();
    toast("Store names saved");
    render();
  }

  function onMdEntrySubmit(e) {
    e.preventDefault();
    const month = monthByKey(UI.reportMonth);
    if (!month) return;
    const form = e.target;
    const readText = (name) => {
      const input = form.querySelector('[name="' + name + '"]');
      return input ? String(input.value || "").trim() : "";
    };
    const readNum = (name) => {
      const input = form.querySelector('[name="' + name + '"]');
      if (!input || String(input.value).trim() === "") return null;
      return round(Math.max(0, n(input.value)), 2);
    };
    const funds = {};
    ["balvatika", "primary", "upper", "cook", "mme"].forEach((key) => {
      funds[key] = {
        opening: readNum("fund-" + key + "-opening"),
        received: readNum("fund-" + key + "-received"),
      };
      if (key === "mme") funds[key].expenditure = readNum("fund-mme-expenditure");
    });
    const cooks = [];
    form.querySelectorAll("[data-cook-row]").forEach((row) => {
      const index = Number(row.dataset.cookRow);
      cooks[index] = {
        gender: readText("cook-" + index + "-gender"),
        category: readText("cook-" + index + "-category"),
        mode: readText("cook-" + index + "-mode"),
        amount: readNum("cook-" + index + "-amount"),
      };
    });
    const wheat = {};
    ["balvatika", "primary", "upper"].forEach((key) => {
      wheat[key] = {
        opening: readNum("wheat-" + key + "-opening"),
        received: readNum("wheat-" + key + "-received"),
        consumption: readNum("wheat-" + key + "-consumption"),
      };
    });
    month.mdEntry = normalizeMdEntry({
      kitchen: readText("md-kitchen"),
      ngo: readText("md-ngo"),
      funds,
      bankMatch: readText("md-bank-match"),
      cooks,
      wheat,
      health: {
        ifaBoys: readNum("health-ifa-boys"),
        ifaGirls: readNum("health-ifa-girls"),
        screened: readNum("health-screened"),
        referred: readNum("health-referred"),
      },
      inspection: {
        done: readText("inspection-done"),
        taskForce: readNum("inspection-task-force"),
        district: readNum("inspection-district"),
        block: readNum("inspection-block"),
        smc: readNum("inspection-smc"),
        incidents: readNum("inspection-incidents"),
      },
    });
    if (saveState()) toast("Monthly data saved for " + monthLabel(month));
    render();
  }

  function onRatesSubmit(e) {
    e.preventDefault();
    const form = e.target;
    const read = (field, stage) => {
      const el = form.querySelector('[data-rate="' + field + '"][data-stage="' + stage + '"]');
      return n(el && el.value);
    };
    const parts = ["pulses", "vegetables", "oil", "salt", "fuel"];
    const rates = {};
    for (const stage of ["primary", "upper"]) {
      const rice = read("rice", stage);
      const cookingCost = read("cookingCost", stage);
      if (rice <= 0) {
        toast("Rice per child must be greater than zero.", "error");
        return;
      }
      if (cookingCost <= 0) {
        toast("Cooking cost must be greater than zero.", "error");
        return;
      }
      if (parts.some((field) => read(field, stage) < 0)) {
        toast("Feeding rates cannot be negative.", "error");
        return;
      }
      rates[stage] = {
        ricePerChildKg: rice / 1000,
        cookingCost: round(cookingCost, 2),
        pulses: round(read("pulses", stage), 2),
        vegetables: round(read("vegetables", stage), 2),
        oil: round(read("oil", stage), 2),
        salt: round(read("salt", stage), 2),
        fuel: round(read("fuel", stage), 2),
      };
    }
    state.rates = rates;
    saveState();
    toast("Feeding norms saved");
    render();
  }

  function onBillChargesSubmit(e) {
    e.preventDefault();
    const form = e.target;
    const read = (name) => n((form.querySelector('[name="' + name + '"]') || {}).value);
    const charges = {
      lifting: round(Math.max(0, read("lifting")), 2),
      cooking: round(Math.max(0, read("cooking")), 2),
      utensils: round(Math.max(0, read("utensils")), 2),
    };
    state.billCharges = charges;
    saveState();
    toast("Bill charges saved");
    render();
  }

  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;
    const monthKey = el.dataset.month;
    switch (action) {
      case "select-month":
        if (el.dataset.target) UI[el.dataset.target + "Month"] = monthKey;
        render();
        break;
      case "report-sheet":
        UI.reportSheet = el.dataset.sheet === "mdentry" ? "mdentry" : "mpr";
        render();
        break;
      case "bill-sheet": {
        UI.billsSheet = el.dataset.sheet || "statement";
        if (UI.billsSheet === "vouchers") {
          const current = monthByKey(UI.billsMonth);
          if (current && !current.vouchers.length) {
            const withInvoices = monthsWithInvoices();
            if (withInvoices.length) {
              const latest = withInvoices[withInvoices.length - 1];
              UI.billsMonth = latest.key;
              toast("No invoices in " + current.name + " — showing " + monthLabel(latest) + ".");
            }
          }
        }
        render();
        break;
      }
      case "add-entry":
        openEntryModal(monthKey || defaultRecordMonth());
        break;
      case "edit-entry":
        openEntryModal(monthKey, el.dataset.date);
        break;
      case "view-photo":
        openPhotoViewer(monthKey, el.dataset.date);
        break;
      case "delete-entry":
        deleteEntry(monthKey, el.dataset.date);
        break;
      case "edit-lifting":
        openLiftingModal(monthKey);
        break;
      case "open-invoice-month": {
        const target = el.dataset.target === "bills" ? "bills" : "expenditure";
        if (target === "bills") {
          UI.billsMonth = monthKey;
          UI.billsSheet = "vouchers";
        } else {
          UI.expenditureMonth = monthKey;
        }
        navigate(target);
        break;
      }
      case "add-invoice":
        openInvoiceModal(monthKey || UI.expenditureMonth);
        break;
      case "edit-invoice":
        openInvoiceModal(monthKey, Number(el.dataset.index));
        break;
      case "delete-invoice":
        deleteVoucher(monthKey, Number(el.dataset.index));
        break;
      case "generate-invoices": {
        const month = monthByKey(monthKey || UI.billsMonth);
        if (!month) break;
        if (month.vouchers.length) {
          confirmDialog({
            title: "Replace existing invoices",
            message: monthLabel(month) + " already has " + month.vouchers.length +
              " invoice(s). Generating again replaces them with fresh invoices calculated from the daily register.",
            confirmLabel: "Replace invoices",
          }).then((ok) => {
            if (ok) openGenerateInvoicesModal(month.key);
          });
        } else {
          openGenerateInvoicesModal(month.key);
        }
        break;
      }
      case "edit-enrollment":
        openEnrollmentModal();
        break;
      case "download-pdf": {
        toast('Choose "Save as PDF" in the print dialog to download this sheet.');
        const originalTitle = document.title;
        const pdfTitle = printFileTitle();
        if (pdfTitle) document.title = pdfTitle;
        const restoreTitle = () => {
          if (document.title === pdfTitle) document.title = originalTitle;
          window.removeEventListener("afterprint", restoreTitle);
        };
        window.addEventListener("afterprint", restoreTitle);
        window.setTimeout(() => {
          window.print();
          restoreTitle();
        }, 250);
        break;
      }
      case "print":
        window.print();
        break;
      case "export-register":
        exportRegisterCsv(UI.registerMonth);
        break;
      case "export-all":
        exportAllCsv();
        break;
      case "export-ledger":
        exportLedgerCsv();
        break;
      case "export-invoices":
        exportVouchersCsv(monthKey || UI.expenditureMonth);
        break;
      case "export-all-invoices":
        exportAllVouchersCsv();
        break;
      case "export-mpr":
        exportMprCsv(UI.reportMonth);
        break;
      case "backup":
        exportBackup();
        break;
      case "new-year":
        openNewYearModal();
        break;
      case "import":
        document.getElementById("import-file").click();
        break;
      case "reset":
        resetData();
        break;
      case "open-report":
        UI.reportMonth = monthKey;
        navigate("report");
        break;
      case "jump":
        if (el.dataset.target && monthKey) UI[el.dataset.target + "Month"] = monthKey;
        navigate(el.dataset.view);
        break;
      default:
        break;
    }
  });

  document.addEventListener("change", (e) => {
    const select = e.target.closest("select[data-target]");
    if (!select) return;
    UI[select.dataset.target + "Month"] = select.value;
    render();
  });

  document.getElementById("import-file").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (file) importBackup(file);
  });

  /* ---------------------------------------------------------
     Sidebar & startup
     --------------------------------------------------------- */
  const sidebar = document.getElementById("sidebar");
  const backdrop = document.getElementById("sidebar-backdrop");

  function openSidebar() {
    sidebar.classList.add("open");
    backdrop.hidden = false;
  }
  function closeSidebar() {
    sidebar.classList.remove("open");
    backdrop.hidden = true;
  }

  function init() {
    if (!location.hash) history.replaceState(null, "", "#dashboard");
    UI.view = hashView();
    $$(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => navigate(btn.dataset.view));
    });
    const backupLink = document.querySelector(".backup-link");
    if (backupLink) backupLink.addEventListener("click", () => navigate("settings"));
    document.getElementById("menu-btn").addEventListener("click", openSidebar);
    backdrop.addEventListener("click", closeSidebar);
    document.getElementById("quick-add").addEventListener("click", () => openEntryModal(defaultRecordMonth()));
    window.addEventListener("popstate", () => {
      UI.view = hashView();
      render(true);
    });
    window.addEventListener("resize", () => {
      if (window.innerWidth > 980) closeSidebar();
    });
    render();
  }

  init();
})();
