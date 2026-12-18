// Rolimons Catalog Custom Filters
// Runs in the MAIN world (see manifest.json) so it has direct access to the
// page's own globals: `item_details` and `filter_control_handler`.

(function () {
  'use strict';

  if (location.pathname !== '/catalog' && location.pathname !== '/catalog/') return;
  if (window.__rcfInitialized) return;
  window.__rcfInitialized = true;
  window.deleteMode = false; // tracks delete mode state

  // Load deleted items from localStorage (guarded: a corrupt value must
  // never kill the whole script at startup)
  window.__rcfDeletedItems = new Set();
  try {
    const savedDeletedItems = localStorage.getItem('rcf_deleted_items');
    if (savedDeletedItems) {
      const parsed = JSON.parse(savedDeletedItems);
      if (Array.isArray(parsed)) window.__rcfDeletedItems = new Set(parsed);
    }
  } catch (e) {
    console.warn('[Rolimons Custom Filters]', 'Discarding corrupt rcf_deleted_items', e);
    try { localStorage.removeItem('rcf_deleted_items'); } catch (_) {}
  }

  // Purge keys from removed filters (old method/note toggles and the item-age
  // filter could not work on /catalog; a stale value made every item fail)
  try {
    const stale = ['rcf_custom_method_rap', 'rcf_custom_method_proof', 'rcf_custom_note',
      'rcf_custom_age_min', 'rcf_custom_age_max',
      'rcf_custom_age_min_unit', 'rcf_custom_age_max_unit'];
    for (const k of stale) localStorage.removeItem(k);
  } catch (_) {}

  const DEBUG_PREFIX = '[Rolimons Custom Filters]';

  // @companion
  // Snapshot helper on window (script-load scope) so every caller can reach
  // it regardless of the file's mixed scoping; snapshotCurrentFilters below
  // serves the config-save path, this one the export path.
  window.rcfSnapshotFilters = function () {
    const snapshot = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && (key.startsWith('rcf_native_btn_') || key.startsWith('rcf_native_txt_') || key.startsWith('rcf_premium_') || key.startsWith('rcf_custom_') || key === 'rcf_deleted_items' || key === 'rcf_drop_enabled' || key === 'rcf_drop_cfg')) {
        snapshot[key] = localStorage.getItem(key);
      }
    }
    if (snapshot.rcf_drop_enabled === 'true') snapshot.rcf_drop_cfg = JSON.stringify(loadDropCfg());
    return snapshot;
  };

  // @end-companion
  // The popup may open before the last edit has reached the site's result list.
  let filterTimer = null;
  function flushFilterUpdate() {
    if (filterTimer === null) return;
    clearTimeout(filterTimer);
    filterTimer = null;
    window.repagination_required = true;
    window.filter_control_handler();
  }

  function triggerNativeFilterUpdate() {
    clearTimeout(filterTimer);
    filterTimer = setTimeout(flushFilterUpdate, 400);
  }

  function waitFor(conditionFn, callback, interval = 100, timeout = 20000) {
    const start = Date.now();
    const id = setInterval(() => {
      if (conditionFn()) {
        clearInterval(id);
        callback();
      } else if (Date.now() - start > timeout) {
        clearInterval(id);
        console.warn(DEBUG_PREFIX, 'Timed out waiting for page to initialize.');
      }
    }, interval);
  }

  function getThresholds() {
    const minInput = document.getElementById('filter-price-premium-min');
    const maxInput = document.getElementById('filter-price-premium-max');
    const min = minInput && minInput.value !== '' ? parseFloat(minInput.value) : null;
    const max = maxInput && maxInput.value !== '' ? parseFloat(maxInput.value) : null;
    return { min, max };
  }

  // --- Extended custom filters (itemtable data not covered by native controls) ---
  // item_details indices (catalog page layout): 7 sellers, 9 owners,
  // 11 total copies, 12 deleted copies, 13 premium copies, 14 hoarded copies.
  const EXT_NUMERIC_FILTERS = [
    { id: 'copies',  title: 'Total Copies' },
    { id: 'hoarded', title: 'Hoarded %' },
    { id: 'sellers', title: 'Sellers' },
    { id: 'owners',  title: 'Owners' },
  ];

  function customNumericValue(item, id) {
    switch (id) {
      case 'copies': return item[11];
      case 'hoarded': {
        const total = item[11], deleted = item[12], hoarded = item[14];
        if (![total, deleted, hoarded].every(Number.isFinite)) return null;
        const available = total - deleted;
        if (total <= 0 || deleted < 0 || available <= 0 || hoarded < 0 || hoarded > available) return null;
        return (hoarded / available) * 100;
      }
      case 'sellers': return item[7];
      case 'owners': return item[9];
      default: return null;
    }
  }

  function numInRange(v, min, max) {
    if (!Number.isFinite(v)) return false; // null (bundles/unvalued) never passes an active filter
    if (min !== null && v < min) return false;
    if (max !== null && v > max) return false;
    return true;
  }

  // --- Drop Detection (ported from the Unified App's finders/drop_detection.py) ---
  // Config lives in localStorage rcf_drop_cfg (ranges/exceptions, edited in
  // the popup's gear settings); the on-page toggle state is rcf_drop_enabled.
  const DROP_CFG_KEY = 'rcf_drop_cfg';
  const DEFAULT_TIERS = Object.freeze([
    3000, 3500, 4000, 4500, 5000, 6000, 7000, 8000, 9000,
    10000, 11000, 12000, 13000, 14000, 15000, 16000, 18000, 20000,
    22000, 24000, 26000, 28000, 30000, 32000, 35000, 38000, 40000,
    42000, 45000, 48000, 50000, 55000, 60000, 65000, 70000, 75000,
    80000, 85000, 90000, 95000, 100000,
  ]);
  const DROP_DEFAULTS = {
    max_value_threshold: 100000,
    price_ranges: [
      { low: 0,     high: 5000,  tol: 50 },
      { low: 5001,  high: 20000, tol: 100 },
      { low: 20001, high: 100000, tol: 200 },
    ],
    whitelist: [],
    tiers: DEFAULT_TIERS,
  };
  function loadDropCfg() {
    try {
      const raw = localStorage.getItem(DROP_CFG_KEY);
      if (raw) {
        const cfg = JSON.parse(raw);
        if (cfg && (cfg.max_value_threshold === undefined || Number.isFinite(cfg.max_value_threshold)) &&
            (cfg.price_ranges === undefined || (Array.isArray(cfg.price_ranges) &&
              cfg.price_ranges.every(r => r && [r.low, r.high, r.tol].every(Number.isFinite)))) &&
            (cfg.whitelist === undefined || Array.isArray(cfg.whitelist))) {
          return { ...DROP_DEFAULTS, ...cfg, tiers: DEFAULT_TIERS, whitelist: (cfg.whitelist || []).map(String) };
        }
      }
    } catch (e) {}
    return Object.assign({}, DROP_DEFAULTS);
  }
  function saveDropCfg(cfg) {
    localStorage.setItem(DROP_CFG_KEY, JSON.stringify(cfg));
  }
  function dropDetectionEnabled() {
    const btn = document.getElementById('drop-detection-toggle');
    return !!(btn && btn.classList.contains('btn-secondary'));
  }
  function isDropCandidate(item, cfg) {
    // Value basis: official value, falling back to default value (never null)
    const value = (typeof item[16] === 'number' && item[16] > 0) ? item[16] : item[22];
    if (typeof value !== 'number' || value <= 0) return false; // unvalued
    if (value > cfg.max_value_threshold) return false;
    if (cfg.whitelist && cfg.whitelist.includes(String(item[25]))) return false;
    // Previous value tier: largest tier strictly below the item's value
    let prevTier = null;
    for (const t of cfg.tiers) {
      if (typeof t === 'number' && t < value) prevTier = t;
    }
    if (prevTier === null) return false;
    let tol = null;
    for (const r of cfg.price_ranges) {
      if (value >= r.low && value <= r.high) tol = r.tol;
    }
    if (tol === null) return false;
    const rap = item[8], bp = item[5];
    if (typeof rap !== 'number' || typeof bp !== 'number') return false;
    // Projected items: RAP is unreliable, best-price-only check
    if (item[19] === 1) return bp < prevTier;
    if (rap < prevTier && bp < prevTier) return true;        // both dropped
    if (rap >= prevTier && bp < prevTier - tol) return true; // best-price drop
    if (bp >= prevTier && rap < prevTier - tol) return true; // rap drop
    return false;
  }

  // Reads all extended custom inputs from the DOM.
  function readExtendedCustomState() {
    const st = { active: false, ranges: {}, drop: false };
    for (const f of EXT_NUMERIC_FILTERS) {
      const minEl = document.getElementById('filter-' + f.id + '-min');
      const maxEl = document.getElementById('filter-' + f.id + '-max');
      const min = (minEl && minEl.value !== '') ? parseFloat(minEl.value) : null;
      const max = (maxEl && maxEl.value !== '') ? parseFloat(maxEl.value) : null;
      st.ranges[f.id] = { min, max };
      if (min !== null || max !== null) st.active = true;
    }
    if (dropDetectionEnabled()) {
      st.drop = loadDropCfg();
      st.active = true;
    }
    return st;
  }

  function passesExtendedCustomFilters(item, st) {
    for (const f of EXT_NUMERIC_FILTERS) {
      const r = st.ranges[f.id];
      if (r && (r.min !== null || r.max !== null)) {
        if (!numInRange(customNumericValue(item, f.id), r.min, r.max)) return false;
      }
    }
    if (st.drop) {
      // Drop Detection hides items that WOULD be removed by drop detection
      // (price/RAP collapsed below the previous value tier) and shows
      // everything else.
      if (isDropCandidate(item, st.drop)) return false;
    }
    return true;
  }

  // True if any custom input (premium or extended) currently holds a value.
  function customInputsActive() {
    const pmin = document.getElementById('filter-price-premium-min');
    const pmax = document.getElementById('filter-price-premium-max');
    if ((pmin && pmin.value) || (pmax && pmax.value)) return true;
    for (const f of EXT_NUMERIC_FILTERS) {
      const minEl = document.getElementById('filter-' + f.id + '-min');
      const maxEl = document.getElementById('filter-' + f.id + '-max');
      if ((minEl && minEl.value) || (maxEl && maxEl.value)) return true;
    }
    return false;
  }

  function buildUi() {
    if (document.getElementById('custom-filters')) return; // already injected

    const rangeFiltersPanel = document.getElementById('range-filters');
    const controlGrid = document.querySelector('.filter_control_grid');
    if (!rangeFiltersPanel || !controlGrid) {
      console.warn(DEBUG_PREFIX, 'Could not find range-filters panel / control grid.');
      return;
    }

    const rangeFiltersToggle = controlGrid.querySelector('[data-target="#range-filters"]');
    const rangeFiltersButtonWrapper = rangeFiltersToggle ? rangeFiltersToggle.closest('.mr-3') : null;

// --- new top-bar button ---
const btnWrapper = document.createElement('div');
btnWrapper.className = 'mr-3 w-100';
btnWrapper.innerHTML =
  '<button class="btn btn-primary rounded-0 w-100 px-1 collapsed" data-toggle="collapse" ' +
  'data-target="#custom-filters" aria-expanded="false" aria-controls="custom-filters">Custom Filters</button>';

// Also keep the custom filters button in its original place
if (rangeFiltersButtonWrapper) {
  rangeFiltersButtonWrapper.insertAdjacentElement('afterend', btnWrapper);
} else {
  controlGrid.appendChild(btnWrapper);
}

// --- Configs Dropdown ---
const configsWrapper = document.createElement('div');
configsWrapper.className = 'mr-3 w-100';
configsWrapper.id = 'custom-configs-wrapper';
configsWrapper.innerHTML = `
  <button class="btn btn-primary dropdown-toggle text-truncate rounded-0 w-100 px-1" 
          data-toggle="dropdown" aria-haspopup="true" aria-expanded="false" id="config-dropdown-btn">
    <span class="selection" id="config-dropdown-text">Configs</span>
    <span class="caret"></span>
  </button>
  <div class="dropdown-menu rounded-0" style="min-width: 280px;" role="group" aria-labelledby="config-dropdown-text" id="config-dropdown-menu">
    <div id="configs-list-container"></div>
    <div class="dropdown-divider"></div>
    <div class="dropdown-item px-2 d-flex" id="new-config-form">
      <input type="text" id="new-config-name" class="form-control form-control-sm mr-1" aria-label="New config name" placeholder="New config...">
      <button class="btn btn-sm btn-primary" id="new-config-btn">Add</button>
    </div>
  </div>
`;
// Insert AFTER the "Custom Filters" button
btnWrapper.insertAdjacentElement('afterend', configsWrapper);

// --- Drop Detection toggle ---
// Active look follows the extension's own toggle convention (btn-secondary).
const dropWrapper = document.createElement('div');
dropWrapper.className = 'mr-3 w-100';
dropWrapper.id = 'custom-drop-wrapper';
dropWrapper.innerHTML =
  '<button class="btn btn-primary rounded-0 w-100 px-1" id="drop-detection-toggle" aria-pressed="false" title="Hides items that drop detection would remove (price/RAP below the previous value tier)">Drop Detection</button>';
configsWrapper.insertAdjacentElement('afterend', dropWrapper);

const dropToggleBtn = document.getElementById('drop-detection-toggle');

// Presentation-only: bootstrap classes + aria-pressed. The visible label
// stays the constant "Drop Detection" in both states.
function renderDropToggle(on) {
  dropToggleBtn.classList.toggle('btn-primary', !on);
  dropToggleBtn.classList.toggle('btn-secondary', on);
  dropToggleBtn.setAttribute('aria-pressed', String(on));
}

// One place that actually applies the state - used by the on-page click,
// by popup-driven RCF_DROP_STATE messages, and by the reload restore below.
function setDropEnabled(enabling) {
  renderDropToggle(enabling);
  localStorage.setItem('rcf_drop_enabled', enabling ? 'true' : 'false');
  window.repagination_required = true;
  if (typeof window.filter_control_handler === 'function') window.filter_control_handler();
}

dropToggleBtn.addEventListener('click', () => {
  const enabling = !dropToggleBtn.classList.contains('btn-secondary');
  // Share the on-page toggle with other open catalog tabs.
  setDropEnabled(enabling);
  window.postMessage({ type: 'RCF_DROP_STATE', from: 'page', enabled: enabling }, location.origin);
});

// Apply popup edits without changing the on-page switch.
window.addEventListener('message', (e) => {
  if (e.source !== window || e.origin !== location.origin || !e.data) return;
  if (e.data.from !== 'bridge') return;
  if (e.data.type === 'RCF_DROP_CONFIG' && dropDetectionEnabled()) {
    setDropEnabled(true);
    return;
  }
  if (e.data.type === 'RCF_DROP_STATE' && typeof e.data.enabled === 'boolean') setDropEnabled(e.data.enabled);
});
// Restore enabled state from before the reload
if (localStorage.getItem('rcf_drop_enabled') === 'true') renderDropToggle(true);

// --- delete mode button ---
// Styled exactly like the site's own trade-ad "Remove" button (send_trade_button).
// It's a real "btn btn-danger", so for the selected/active look we use
// Bootstrap's own toggle-button convention (.active class + aria-pressed)
// rather than inventing our own color -- btn-danger already has a built-in
// darker-red style for .active that matches its hover family.
const deleteBtnWrapper = document.createElement('div');
// A normal flex item reserves room for More. On mobile keep it above the open menu.
deleteBtnWrapper.id = 'rcf-catalog-actions';
deleteBtnWrapper.className = 'order-md-last';
deleteBtnWrapper.style.flex = '0 0 auto';
deleteBtnWrapper.style.marginLeft = 'auto';
deleteBtnWrapper.style.padding = '0 4px 0 8px';
deleteBtnWrapper.style.display = 'flex';
deleteBtnWrapper.style.gap = '6px';
deleteBtnWrapper.innerHTML =
  '<button type="button" class="send_trade_button my-auto btn btn-warning shadow-none" style="padding-top: 5px; padding-bottom: 5px;" ' +
  'id="clear-all-filters-btn" title="Clear all filters">Clear</button>' +
  '<button type="button" class="send_trade_button my-auto btn btn-danger shadow-none" style="padding-top: 5px; padding-bottom: 5px;" ' +
  'id="delete-mode-toggle" title="Delete mode" aria-pressed="false">Remove</button>';

const navbar = document.querySelector('nav.navbar.bg-primary') || document.querySelector('nav.navbar');
if (navbar) {
  navbar.insertBefore(deleteBtnWrapper, navbar.querySelector(':scope > .navbar-toggler, :scope > .navbar-collapse'));
  const navLayout = document.createElement('style');
  navLayout.textContent = `
    @media (min-width: 768px) and (max-width: 990px) {
      #rcf-catalog-actions ~ .navbar-collapse .main-navbar-ul > .navbar_menu_item_outer {
        flex: 1 1 0;
        min-width: 0;
      }
      #rcf-catalog-actions ~ .navbar-collapse .navbar_menu_item_inner {
        padding-inline: 2px;
      }
    }
    @media (min-width: 1400px) {
      #rcf-catalog-actions ~ .navbar-collapse {
        margin-left: calc(50% - 600px) !important;
      }
    }
  `;
  navbar.appendChild(navLayout);
} else {
  controlGrid.before(deleteBtnWrapper);
}

// Delete mode toggle handler
const deleteToggleBtn = document.getElementById('delete-mode-toggle');

// Lock the hover look to the button's own resting colors, so only the
// "selected" (.active) state can change its color -- not mouse hover.
// We read the colors live off the element rather than hardcoding a guess,
// so this matches whatever send_trade_button's real resting style is.
const restingStyle = getComputedStyle(deleteToggleBtn);
const hoverLockStyle = document.createElement('style');
hoverLockStyle.textContent =
  '#delete-mode-toggle:hover:not(.active) { background-color: ' + restingStyle.backgroundColor +
  ' !important; border-color: ' + restingStyle.borderColor + ' !important; }';
document.head.appendChild(hoverLockStyle);

deleteToggleBtn.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  window.deleteMode = !window.deleteMode;
  deleteToggleBtn.classList.toggle('active', window.deleteMode);
  deleteToggleBtn.setAttribute('aria-pressed', window.deleteMode ? 'true' : 'false');
});

// --- Config Management state and functions ---
function loadConfigs() {
  const configs = Object.create(null);
  try {
    const raw = localStorage.getItem('rcf_saved_configs');
    const value = raw && JSON.parse(raw);
    if (value && typeof value === 'object' && !Array.isArray(value)) Object.assign(configs, value);
  } catch(e) {}
  return configs;
}

function saveConfigs(configs) {
  try {
    localStorage.setItem('rcf_saved_configs', JSON.stringify(configs));
    return true;
  } catch {
    alert('Could not save configs. Check storage for Rolimon’s and try again.');
    return false;
  }
}

// Drop Detection is a browser preference shared across named filter setups.
function setupKey(key) {
  return /^rcf_(?:(?:native_btn|native_txt|premium|custom)_[\w-]+|deleted_items)$/.test(key);
}

function snapshotCurrentFilters() {
  const snapshot = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (setupKey(key)) snapshot[key] = localStorage.getItem(key);
  }
  return snapshot;
}

function clearCurrentFilters() {
  for (const key of Object.keys(snapshotCurrentFilters())) localStorage.removeItem(key);
}

function renderConfigs() {
  const container = document.getElementById('configs-list-container');
  if (!container) return;
  container.innerHTML = '';
  const configs = loadConfigs();
  for (const [name, state] of Object.entries(configs)) {
    const item = document.createElement('div');
    item.className = 'dropdown-item config-item d-flex justify-content-between align-items-center px-2 py-1';
    item.style.cursor = 'default';
    const label = document.createElement('span');
    label.className = 'text-truncate mr-2';
    label.style.maxWidth = '120px';
    label.title = name;
    label.textContent = name;
    const btns = document.createElement('div');
    btns.className = 'd-flex';
    for (const [action, cls, text, aria] of [['load', 'btn-success', 'Load', 'Load'], ['save', 'btn-warning', 'Save', 'Save'], ['delete', 'btn-danger', 'X', 'Delete']]) {
      const b = document.createElement('button');
      b.className = 'btn btn-sm ' + cls + ' py-0 px-1' + (action === 'delete' ? '' : ' mr-1');
      b.dataset.action = action;
      b.dataset.name = name;
      b.setAttribute('aria-label', aria + ': ' + name);
      b.textContent = text;
      btns.appendChild(b);
    }
    item.appendChild(label);
    item.appendChild(btns);
    container.appendChild(item);
  }
}

function setupConfigListeners() {
  const configsListContainer = document.getElementById('configs-list-container');
  const newConfigNameInput = document.getElementById('new-config-name');
  const newConfigBtn = document.getElementById('new-config-btn');
  document.getElementById('new-config-form').addEventListener('click', e => e.stopPropagation());


  if (configsListContainer) renderConfigs();

  if (configsListContainer) {
    configsListContainer.addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.target.closest('button[data-action]');
      if (!btn) {
        return;
      }
      const action = btn.dataset.action;
      const name = btn.dataset.name;
      const configs = loadConfigs();
      // Another tab may have removed this setup since the menu opened.
      if (!Object.hasOwn(configs, name)) return renderConfigs();
      
      if (action === 'delete') {
        delete configs[name];
        if (!saveConfigs(configs)) return;
        renderConfigs();
      } else if (action === 'save') {
        configs[name] = snapshotCurrentFilters();
        if (!saveConfigs(configs)) return;
        // Keep focus and the confirmation on the actual button.
        btn.textContent = 'Saved';
        clearTimeout(btn.resetLabel);
        btn.resetLabel = setTimeout(() => { btn.textContent = 'Save'; }, 1200);
      } else if (action === 'load') {
        const state = configs[name];
        if (state && typeof state === 'object' && !Array.isArray(state)) {
          clearCurrentFilters();
          for (const [k, v] of Object.entries(state)) {
            if (typeof v === 'string' && setupKey(k)) {
              localStorage.setItem(k, v);
            }
          }
          location.reload();
        }
      }
    });
  }

  if (newConfigBtn) {
    newConfigBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const name = newConfigNameInput.value.trim();
      const configs = loadConfigs();
      if (!name || Object.hasOwn(configs, name)) {
        newConfigNameInput.setCustomValidity(!name ? 'Enter a config name.'
          : 'Choose a new name or use Save to update this config.');
        newConfigNameInput.reportValidity();
        return;
      }
      configs[name] = snapshotCurrentFilters();
      if (!saveConfigs(configs)) return;
      newConfigNameInput.value = '';
      newConfigNameInput.setCustomValidity('');
      renderConfigs();
    });
  }

  if (newConfigNameInput) {
    newConfigNameInput.addEventListener('input', () => newConfigNameInput.setCustomValidity(''));
    newConfigNameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        newConfigBtn.click();
      }
    });
  }
}

// Clear All Filters button handler
document.getElementById('clear-all-filters-btn').addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (!window.filters) return;

  // Clear all button filters: reset window.filters and restore button visuals
  const allButtonIds = [
    'filter-button-asset-types-hats','filter-button-asset-types-faces','filter-button-asset-types-gears',
    'filter-button-asset-types-hair-accessories','filter-button-asset-types-face-accessories',
    'filter-button-asset-types-neck-accessories','filter-button-asset-types-shoulder-accessories',
    'filter-button-asset-types-front-accessories','filter-button-asset-types-back-accessories',
    'filter-button-asset-types-waist-accessories','filter-button-asset-types-jacket-accessories',
    'filter-button-asset-types-sweater-accessories','filter-button-asset-types-dress-skirt-accessories',
    'filter-button-bundle-types-shoes','filter-button-bundle-types-dynamic-head',
    'filter-button-demand-amazing','filter-button-demand-high','filter-button-demand-normal',
    'filter-button-demand-low','filter-button-demand-terrible','filter-button-demand-unassigned',
    'filter-button-trend-fluctuating','filter-button-trend-raising','filter-button-trend-stable','filter-button-trend-lowering',
    'filter-button-trend-unstable','filter-button-trend-unassigned',
    'filter-button-category-only-rares','filter-button-category-only-projecteds',
    'filter-button-category-tablets','filter-button-category-unobtainables',
  ];
  const allTextboxIds = [
    'filter-value-min','filter-value-max','filter-rap-min','filter-rap-max',
    'filter-best-price-min','filter-best-price-max',
    'filter-available-copies-min','filter-available-copies-max',
    'filter-premium-copies-min','filter-premium-copies-max',
  ];
  const textboxFilterProps = {
    'filter-value-min':'value_min','filter-value-max':'value_max',
    'filter-rap-min':'rap_min','filter-rap-max':'rap_max',
    'filter-best-price-min':'best_price_min','filter-best-price-max':'best_price_max',
    'filter-available-copies-min':'available_copies_min','filter-available-copies-max':'available_copies_max',
    'filter-premium-copies-min':'premium_copies_min','filter-premium-copies-max':'premium_copies_max',
  };

  // Reset button states
  for (const btnId of allButtonIds) {
    const btn = document.getElementById(btnId);
    if (btn) {
      btn.classList.remove('btn-secondary');
      btn.classList.add('btn-primary');
      btn.setAttribute('aria-pressed', 'false');
    }
    // Find the matching filter key and reset window.filters
    const filterKey = Object.keys(window.filters).find(k =>
      btnId.replace('filter-button-', '').replace(/-/g, '_') === k.replace('show_', '')
    );
    if (filterKey) window.filters[filterKey] = false;
    localStorage.removeItem('rcf_native_btn_' + btnId);
  }

  // Reset textbox states
  for (const inputId of allTextboxIds) {
    const input = document.getElementById(inputId);
    if (input) input.value = '';
    const prop = textboxFilterProps[inputId];
    if (prop) window.filters[prop] = null;
    localStorage.removeItem('rcf_native_txt_' + inputId);
  }

  // Reset custom premium filters
  const minInput = document.getElementById('filter-price-premium-min');
  const maxInput = document.getElementById('filter-price-premium-max');
  if (minInput) minInput.value = '';
  if (maxInput) maxInput.value = '';
  localStorage.removeItem('rcf_premium_min');
  localStorage.removeItem('rcf_premium_max');
  // Reset extended custom filters
  for (const f of EXT_NUMERIC_FILTERS) {
    const fmin = document.getElementById('filter-' + f.id + '-min');
    const fmax = document.getElementById('filter-' + f.id + '-max');
    if (fmin) fmin.value = '';
    if (fmax) fmax.value = '';
  }
  const rcfCustomKeys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('rcf_custom_')) rcfCustomKeys.push(k);
  }
  for (const k of rcfCustomKeys) localStorage.removeItem(k);
  // Clear must also undo exclusions, including after reopening the browser.
  window.__rcfDeletedItems.clear();
  localStorage.removeItem('rcf_deleted_items');
  window.deleteMode = false;
  const remove = document.getElementById('delete-mode-toggle');
  remove.classList.toggle('active', false);
  remove.setAttribute('aria-pressed', 'false');
  // Deactivate Drop Detection too
  renderDropToggle(false);
  localStorage.setItem('rcf_drop_enabled', 'false');
  window.postMessage({ type: 'RCF_DROP_STATE', from: 'page', enabled: false }, location.origin);
  document.getElementById('filter-button-custom-clear-all').style.display = 'none';

  // Let the site reset its own search state, including its per-tab storage.
  const search = document.getElementById('filter-textbox-search');
  if (search && search.value) {
    search.value = '';
    search.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // Re-run filter with everything cleared
  window.repagination_required = true;
  window.filter_control_handler();
});

// Click handler for item cells when delete mode is active
document.addEventListener('click', (e) => {
  if (!window.deleteMode) return;
  // Prevent the toggle button itself from triggering a delete
  if (e.target.closest('#delete-mode-toggle')) return;

  const cell = e.target.closest('.mix_item');
  if (cell) {
    e.preventDefault();
    e.stopPropagation();
    // Extract bare asset ID from the <a href="/item/ITEMID"> inside the cell
    const cellAnchor = cell.querySelector('a[href]');
    const match = cellAnchor && cellAnchor.getAttribute('href').match(/\/item\/(\d+)/);
    const rawId = match ? match[1] : null;
    if (rawId && window.item_details) {
      const fullKey = Object.keys(window.item_details).find(k => k.endsWith(':' + rawId));
      if (fullKey) {
        window.__rcfDeletedItems.add(fullKey);
        localStorage.setItem('rcf_deleted_items', JSON.stringify([...window.__rcfDeletedItems]));
        // Clean up any orphaned Bootstrap tooltips before MixItUp re-renders
        document.querySelectorAll('.tooltip.show').forEach(t => t.remove());
        // Let the filter hook handle removal — never touch the DOM directly.
        // NOTE: deliberately NOT setting window.repagination_required = true
        // here. That flag is what the price-premium filter uses to force a
        // jump back to page 1 (correct there, since the whole matching set
        // changes). For a single-item delete it's overkill and was the
        // actual cause of getting bounced to page 1 on every delete.
        window.filter_control_handler();
      }
    }
    // Re-enforce the active highlight after the re-render
    deleteToggleBtn.classList.add('active');
  }
});

    // --- new collapsible panel ---
    const panel = document.createElement('div');
    panel.className = 'mb-3 w-100 collapse';
    panel.id = 'custom-filters';
    panel.style.backgroundColor = 'rgb(48, 54, 60)';
    panel.innerHTML = `
      <div class="d-flex justify-content-between">
        <div class="mt-auto ml-2 small" style="color: #adadad;">Custom Filters</div>
        <div class="d-flex">
          <div class="ml-1" data-toggle="tooltip" title="Clear custom filters">
            <button type="button" class="filter-pane-top-button btn btn-primary" id="filter-button-custom-clear-all" aria-label="Clear custom filters">
              <svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" width="1.25em" height="1.25em" style="vertical-align: -0.125em;-ms-transform: rotate(360deg); -webkit-transform: rotate(360deg); transform: rotate(360deg);" preserveAspectRatio="xMidYMid meet" viewBox="0 0 24 24"><path d="M20 16V4H8v12h12m2 0a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4c0-1.11.89-2 2-2h12a2 2 0 0 1 2 2v12m-6 4v2H4a2 2 0 0 1-2-2V7h2v13h12z" fill="#fff"></path></svg>
            </button>
          </div>
          <div data-toggle="tooltip" title="Close">
            <button type="button" data-toggle="collapse" data-target="#custom-filters" aria-expanded="true" aria-controls="custom-filters" aria-label="Close" class="filter-pane-top-button btn btn-primary" id="filter-button-custom-pane-close">
                <svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" width="1.25em" height="1.25em" style="vertical-align: -0.125em;-ms-transform: rotate(360deg); -webkit-transform: rotate(360deg); transform: rotate(360deg);" preserveAspectRatio="xMidYMid meet" viewBox="0 0 24 24"><path d="M10.657 12.071L5 6.414L6.414 5l5.657 5.657L17.728 5l1.414 1.414l-5.657 5.657l5.657 5.657l-1.414 1.414l-5.657-5.657l-5.657 5.657L5 17.728z" fill="#fff" fill-rule="evenodd"></path></svg>
               </button>
          </div>
        </div>
      </div>
      <div class="d-flex flex-wrap" style="background-color: #30363c; padding-top: 8px;">
        <div class="filter-range-pair">
          <div>
            <div class="stat-textbox-title-small" id="filter-price-premium-min-label">Min Upmark %</div>
            <input class="filter-text-box form-control" aria-labelledby="filter-price-premium-min-label" id="filter-price-premium-min" type="number" data-field="min">
          </div>
          <div style="margin-left: 6px;">
            <div class="stat-textbox-title-small" id="filter-price-premium-max-label">Max Upmark %</div>
            <input class="filter-text-box form-control" aria-labelledby="filter-price-premium-max-label" id="filter-price-premium-max" type="number" data-field="max">
          </div>
        </div>
        <div class="filter-range-pair">
          <div>
            <div class="stat-textbox-title-small" id="filter-copies-min-label">Min Total Copies</div>
            <input class="filter-text-box form-control" aria-labelledby="filter-copies-min-label" id="filter-copies-min" type="number" data-field="min">
          </div>
          <div style="margin-left: 6px;">
            <div class="stat-textbox-title-small" id="filter-copies-max-label">Max Total Copies</div>
            <input class="filter-text-box form-control" aria-labelledby="filter-copies-max-label" id="filter-copies-max" type="number" data-field="max">
          </div>
        </div>
        <div class="filter-range-pair">
          <div>
            <div class="stat-textbox-title-small" id="filter-hoarded-min-label">Min Hoarded %</div>
            <input class="filter-text-box form-control" aria-labelledby="filter-hoarded-min-label" id="filter-hoarded-min" type="number" data-field="min">
          </div>
          <div style="margin-left: 6px;">
            <div class="stat-textbox-title-small" id="filter-hoarded-max-label">Max Hoarded %</div>
            <input class="filter-text-box form-control" aria-labelledby="filter-hoarded-max-label" id="filter-hoarded-max" type="number" data-field="max">
          </div>
        </div>
        <div class="filter-range-pair">
          <div>
            <div class="stat-textbox-title-small" id="filter-sellers-min-label">Min Sellers</div>
            <input class="filter-text-box form-control" aria-labelledby="filter-sellers-min-label" id="filter-sellers-min" type="number" data-field="min">
          </div>
          <div style="margin-left: 6px;">
            <div class="stat-textbox-title-small" id="filter-sellers-max-label">Max Sellers</div>
            <input class="filter-text-box form-control" aria-labelledby="filter-sellers-max-label" id="filter-sellers-max" type="number" data-field="max">
          </div>
        </div>
        <div class="filter-range-pair">
          <div>
            <div class="stat-textbox-title-small" id="filter-owners-min-label">Min Owners</div>
            <input class="filter-text-box form-control" aria-labelledby="filter-owners-min-label" id="filter-owners-min" type="number" data-field="min">
          </div>
          <div style="margin-left: 6px;">
            <div class="stat-textbox-title-small" id="filter-owners-max-label">Max Owners</div>
            <input class="filter-text-box form-control" aria-labelledby="filter-owners-max-label" id="filter-owners-max" type="number" data-field="max">
          </div>
        </div>
      </div>
    `;

    rangeFiltersPanel.insertAdjacentElement('afterend', panel);

    document.getElementById('filter-button-custom-clear-all').style.display = 'none';
        const minInput = document.getElementById('filter-price-premium-min');
        const maxInput = document.getElementById('filter-price-premium-max');

        // Restore custom filter values
        const savedMin = localStorage.getItem('rcf_premium_min');
        if (savedMin) minInput.value = savedMin;
        const savedMax = localStorage.getItem('rcf_premium_max');
        if (savedMax) maxInput.value = savedMax;

        const updateClearButtonVisibility = () => {
          if (customInputsActive()) {
            document.getElementById('filter-button-custom-clear-all').style.display = 'inline-block';
          } else {
            document.getElementById('filter-button-custom-clear-all').style.display = 'none';
          }
        };
        updateClearButtonVisibility();

        // Attach to input events
        minInput.addEventListener('input', (e) => {
          localStorage.setItem('rcf_premium_min', e.target.value);
          updateClearButtonVisibility();
          triggerNativeFilterUpdate();
        });
        maxInput.addEventListener('input', (e) => {
          localStorage.setItem('rcf_premium_max', e.target.value);
          updateClearButtonVisibility();
          triggerNativeFilterUpdate();
        });
        // Also reset visibility when clear button clicked
        document.getElementById('filter-button-custom-clear-all').addEventListener('click', () => {
          minInput.value = '';
          maxInput.value = '';
          localStorage.removeItem('rcf_premium_min');
          localStorage.removeItem('rcf_premium_max');
          // Reset extended custom filters
          for (const f of EXT_NUMERIC_FILTERS) {
            const minEl = document.getElementById('filter-' + f.id + '-min');
            const maxEl = document.getElementById('filter-' + f.id + '-max');
            if (minEl) minEl.value = '';
            if (maxEl) maxEl.value = '';
          }
          const customKeys = [];
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith('rcf_custom_')) customKeys.push(k);
          }
          for (const k of customKeys) localStorage.removeItem(k);
          updateClearButtonVisibility();
          window.repagination_required = true;
          window.filter_control_handler();
        });

        // If we restored any custom values, instantly trigger the filter logic.
        if (savedMin || savedMax) {
          triggerNativeFilterUpdate();
        }

        // --- Extended custom filters wiring (same pattern as premium above) ---
        let anyExtendedRestored = false;
        for (const f of EXT_NUMERIC_FILTERS) {
          const minEl = document.getElementById('filter-' + f.id + '-min');
          const maxEl = document.getElementById('filter-' + f.id + '-max');
          if (!minEl || !maxEl) continue;
          const sMin = localStorage.getItem('rcf_custom_' + f.id + '_min');
          const sMax = localStorage.getItem('rcf_custom_' + f.id + '_max');
          if (sMin) { minEl.value = sMin; anyExtendedRestored = true; }
          if (sMax) { maxEl.value = sMax; anyExtendedRestored = true; }
          const onNumInput = (key) => (e) => {
            if (e.target.value) localStorage.setItem(key, e.target.value);
            else localStorage.removeItem(key);
            updateClearButtonVisibility();
            triggerNativeFilterUpdate();
          };
          minEl.addEventListener('input', onNumInput('rcf_custom_' + f.id + '_min'));
          maxEl.addEventListener('input', onNumInput('rcf_custom_' + f.id + '_max'));
        }

        updateClearButtonVisibility();
        if (anyExtendedRestored) {
          triggerNativeFilterUpdate();
        }

        // --- Native Filters Persistence ---
        // We directly mutate window.filters (which filter_control_handler reads from)
        // and call update_filter_button_visual_state (which updates the button visuals).
        // This matches exactly what catalog12.js does internally on each button click.

        // Map of button IDs to their filter_key in window.filters
        const BUTTON_FILTER_MAP = {
          'filter-button-asset-types-hats': 'show_asset_types_hats',
          'filter-button-asset-types-faces': 'show_asset_types_faces',
          'filter-button-asset-types-gears': 'show_asset_types_gears',
          'filter-button-asset-types-hair-accessories': 'show_asset_types_hair_accessories',
          'filter-button-asset-types-face-accessories': 'show_asset_types_face_accessories',
          'filter-button-asset-types-neck-accessories': 'show_asset_types_neck_accessories',
          'filter-button-asset-types-shoulder-accessories': 'show_asset_types_shoulder_accessories',
          'filter-button-asset-types-front-accessories': 'show_asset_types_front_accessories',
          'filter-button-asset-types-back-accessories': 'show_asset_types_back_accessories',
          'filter-button-asset-types-waist-accessories': 'show_asset_types_waist_accessories',
          'filter-button-asset-types-jacket-accessories': 'show_asset_types_jacket_accessories',
          'filter-button-asset-types-sweater-accessories': 'show_asset_types_sweater_accessories',
          'filter-button-asset-types-dress-skirt-accessories': 'show_asset_types_dress_skirt_accessories',
          'filter-button-bundle-types-shoes': 'show_bundle_types_shoes',
          'filter-button-bundle-types-dynamic-head': 'show_bundle_types_dynamic_head',
          'filter-button-demand-amazing': 'show_demand_amazing',
          'filter-button-demand-high': 'show_demand_high',
          'filter-button-demand-normal': 'show_demand_normal',
          'filter-button-demand-low': 'show_demand_low',
          'filter-button-demand-terrible': 'show_demand_terrible',
          'filter-button-demand-unassigned': 'show_demand_unassigned',
          'filter-button-trend-fluctuating': 'show_trend_fluctuating',
          'filter-button-trend-raising': 'show_trend_raising',
          'filter-button-trend-stable': 'show_trend_stable',
          'filter-button-trend-lowering': 'show_trend_lowering',
          'filter-button-trend-unstable': 'show_trend_unstable',
          'filter-button-trend-unassigned': 'show_trend_unassigned',
          'filter-button-category-only-rares': 'show_category_only_rares',
          'filter-button-category-only-projecteds': 'show_category_only_projecteds',
          'filter-button-category-tablets': 'show_category_tablets',
          'filter-button-category-unobtainables': 'show_category_unobtainables',
        };

        // Map of textbox IDs to their filters property name
        const TEXTBOX_FILTER_MAP = {
          'filter-value-min': 'value_min',
          'filter-value-max': 'value_max',
          'filter-rap-min': 'rap_min',
          'filter-rap-max': 'rap_max',
          'filter-best-price-min': 'best_price_min',
          'filter-best-price-max': 'best_price_max',
          'filter-available-copies-min': 'available_copies_min',
          'filter-available-copies-max': 'available_copies_max',
          'filter-premium-copies-min': 'premium_copies_min',
          'filter-premium-copies-max': 'premium_copies_max',
        };

        let anyNativeRestored = false;

        // Restore button filters
        for (const [btnId, filterKey] of Object.entries(BUTTON_FILTER_MAP)) {
          const saved = localStorage.getItem('rcf_native_btn_' + btnId);
          if (saved === 'true') {
            // Directly mutate window.filters (what filter_control_handler reads)
            if (window.filters) window.filters[filterKey] = true;
            // Update the button's visual state (what update_filter_button_visual_state does)
            const btn = document.getElementById(btnId);
            if (btn) {
              btn.classList.remove('btn-primary');
              btn.classList.add('btn-secondary');
              btn.setAttribute('aria-pressed', 'true');
            }
            anyNativeRestored = true;
          }
        }

        // The site's group reset buttons change several flags without clicking
        // their individual controls. Read the flags after the site's handler.
        bindNativeButtons(BUTTON_FILTER_MAP);

        // Restore textbox filters
        for (const [inputId, filterProp] of Object.entries(TEXTBOX_FILTER_MAP)) {
          const saved = localStorage.getItem('rcf_native_txt_' + inputId);
          if (saved !== null && saved !== '' && saved !== 'null') {
            const numVal = parseFloat(saved);
            if (!isNaN(numVal)) {
              // Set the DOM value so the user sees it
              const input = document.getElementById(inputId);
              if (input) input.value = numVal;
              // Directly set window.filters so filter_control_handler applies it
              if (window.filters) window.filters[filterProp] = numVal;
              anyNativeRestored = true;
            }
          }
        }

        // Save textbox values on change (capture phase)
        document.addEventListener('keyup', (e) => {
          const input = e.target;
          if (input && input.id && TEXTBOX_FILTER_MAP[input.id]) {
            localStorage.setItem('rcf_native_txt_' + input.id, input.value);
          }
        }, true);
        document.addEventListener('change', (e) => {
          const input = e.target;
          if (input && input.id && TEXTBOX_FILTER_MAP[input.id]) {
            localStorage.setItem('rcf_native_txt_' + input.id, input.value);
          }
        }, true);

        // Also hook into the "Clear All" button to wipe our localStorage copies
        const nativeClearBtn = document.getElementById('filter-button-ranges-clear-all');
        if (nativeClearBtn) {
          nativeClearBtn.addEventListener('click', () => {
            for (const inputId of Object.keys(TEXTBOX_FILTER_MAP)) {
              localStorage.removeItem('rcf_native_txt_' + inputId);
            }
          }, true);
        }

        // If any native filters were restored, re-run filter_control_handler to apply them
        if (anyNativeRestored) {
          window.repagination_required = true;
          window.filter_control_handler();
        }

        // Initialize our Config Dropdown UI listeners now that the elements are in the DOM
        setupConfigListeners();
  }



  function bindNativeButtons(buttons) {
    const groupReset = /^filter-button-(asset-types|categories|demand|trend)-select-all$/;
    document.addEventListener('click', event => {
      const button = event.target.closest('.filter-button, .filter-pane-top-button');
      if (!button || !window.filters) return;
      const group = groupReset.test(button.id);
      if (!group && !Object.hasOwn(buttons, button.id)) return;
      for (const [id, key] of Object.entries(buttons)) {
        if (!group && id !== button.id) continue;
        if (window.filters[key]) localStorage.setItem('rcf_native_btn_' + id, 'true');
        else localStorage.removeItem('rcf_native_btn_' + id);
      }
    });
  }

  function injectDataLayerHook() {
    if (typeof window.filter_control_handler !== 'function') {
      console.error(DEBUG_PREFIX, 'Could not find window.filter_control_handler to hook!');
      return;
    }

    const original_filter_control_handler = window.filter_control_handler;

    window.filter_control_handler = function() {
      const { min, max } = getThresholds();
      const ext = readExtendedCustomState();
      const hasDeleted = window.__rcfDeletedItems && window.__rcfDeletedItems.size > 0;

      // If no custom filters at all, run natively
      if (min === null && max === null && !ext.active && !hasDeleted) {
        const result = original_filter_control_handler.apply(this, arguments);
        // @companion
        // Keep the Deals-page copy in sync even on the native path, so a
        // Clear-All doesn't leave rcf_allowed_items restricted to a stale set.
        try {
          localStorage.setItem('rcf_allowed_items', JSON.stringify(getExportIds()));
        } catch (e) {
          console.error(DEBUG_PREFIX, 'Failed to save allowed items for Deals page', e);
        }
        // @end-companion
        return result;
      }

      // 1. Backup the true data
      const real_item_details = window.item_details;
      
      // 2. Create the filtered dataset
      const filtered_item_details = {};

      for (const key in real_item_details) {
        // Skip permanently deleted items
        if (hasDeleted && window.__rcfDeletedItems.has(String(key))) {
          continue;
        }

        // Extended custom filters (copies/hoarded/sellers/owners)
        if (ext.active && !passesExtendedCustomFilters(real_item_details[key], ext)) {
          continue;
        }

        // If no price filter active, just pass through (only deletion filtering needed)
        if (min === null && max === null) {
          filtered_item_details[key] = real_item_details[key];
          continue;
        }

        const item = real_item_details[key];
        // Rolimons data index mappings: Best Price = 5, RAP = 8, Value = 22
        const bestPrice = item[5];
        const rap = item[8];
        const value = item[22];

        // Ensure we have a valid positive Best Price
        if (typeof bestPrice !== 'number' || bestPrice <= 0) {
           continue;
        }

        // Base defaults to value, falling back to rap if value isn't sane
        const base = (typeof value === 'number' && value > 0) ? value : rap;
        if (typeof base !== 'number' || base <= 0) {
           continue;
        }

        const pct = ((bestPrice - base) / base) * 100;
        const passMin = min === null || pct >= min;
        const passMax = max === null || pct <= max;

        if (passMin && passMax) filtered_item_details[key] = item;
      }

      // 3. Swap the data mid-flight
      window.item_details = filtered_item_details;

      // 4. Run the vanilla script (it will seamlessly use the filtered data and update pagination perfectly!)
      try {
        original_filter_control_handler.apply(this, arguments);
      } finally {
        // Never leave the page's data filtered if its own handler throws.
        window.item_details = real_item_details;
      }

      // @companion
      // 6. Save the allowed items array to localStorage so the Deals page can read it
      // getExportIds is hoisted/available here and returns exactly what passed all filters
      try {
        localStorage.setItem('rcf_allowed_items', JSON.stringify(getExportIds()));
      } catch (e) {
        console.error(DEBUG_PREFIX, 'Failed to save allowed items for Deals page', e);
      }
      // @end-companion
    };
    
  }

  // Returns an array of numeric asset IDs that pass ALL currently active filters:
  // native Rolimons filters (via displayable_item_array), our custom upmark
  // filter, and the deleted-items set. Called by the popup via postMessage bridge.
  function getExportIds() {
    if (!window.displayable_item_array || !Array.isArray(window.displayable_item_array)) {
      console.warn(DEBUG_PREFIX, 'displayable_item_array not available for export.');
      return [];
    }

    const { min, max } = getThresholds();
    const ext = readExtendedCustomState();
    const hasDeleted = window.__rcfDeletedItems && window.__rcfDeletedItems.size > 0;
    const hasCustomFilter = min !== null || max !== null;

    const ids = [];

    for (const entry of window.displayable_item_array) {
      const key = entry.key;
      const id  = entry.id;

      // Strip deleted items
      if (hasDeleted && window.__rcfDeletedItems.has(String(key))) continue;

      // Apply our custom upmark filter if active
      if (hasCustomFilter) {
        // Use item_details for raw numeric values (displayable_item_array has formatted strings)
        const item = window.item_details && window.item_details[key];
        if (!item) continue;

        const bestPrice = item[5];
        const rap       = item[8];
        const value     = item[22];

        if (typeof bestPrice !== 'number' || bestPrice <= 0) continue;
        const base = (typeof value === 'number' && value > 0) ? value : rap;
        if (typeof base !== 'number' || base <= 0) continue;

        const pct = ((bestPrice - base) / base) * 100;
        if (min !== null && pct < min) continue;
        if (max !== null && pct > max) continue;
      }

      // Apply extended custom filters (copies/hoarded/sellers/owners)
      if (ext.active) {
        const item = window.item_details && window.item_details[key];
        if (!item || !passesExtendedCustomFilters(item, ext)) continue;
      }

      ids.push(id);
    }

    return ids;
  }

  // The site can have results before our saved filters are restored.
  let catalogReady = false;
  // Include items hidden by active filters, so users can exempt a hidden drop.
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin ||
        event.data?.type !== 'RCF_CHOICES_REQUEST') return;
    const choices = [];
    if (catalogReady) {
      for (const key in window.item_details) {
        const row = window.item_details[key];
        if (!Array.isArray(row) || !Number.isSafeInteger(row[25]) || row[25] <= 0 ||
            typeof row[0] !== 'string' || !row[0]) continue;
        choices.push([row[25], row[0].slice(0, 160), typeof row[15] === 'string' ? row[15].slice(0, 32) : '']);
        if (choices.length >= 10000) break;
      }
    }
    window.postMessage({ type: 'RCF_CHOICES_RESPONSE', choices }, location.origin);
  });
  // Listen for export requests from the isolated-world bridge script,
  // which relays messages from the popup. postMessage is the only way to
  // cross the MAIN-world / ISOLATED-world boundary.
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin || !e.data || e.data.type !== 'RCF_EXPORT_REQUEST') return;
    if (!catalogReady || !Array.isArray(window.displayable_item_array)) {
      window.postMessage({ type: 'RCF_EXPORT_RESPONSE', error: 'loading' }, location.origin);
      return;
    }
    flushFilterUpdate();
    const ids = getExportIds();
    const reply = { type: 'RCF_EXPORT_RESPONSE', ids };
    // @companion
    reply.filters = window.rcfSnapshotFilters();
    // @end-companion
    window.postMessage(reply, location.origin);
  });

  function init() {
    injectDataLayerHook();
    buildUi();
    // Refresh the first page even if no filters need restoring.
    window.filter_control_handler();
    catalogReady = true;
  }

  waitFor(
    () =>
      window.item_details &&
      typeof window.filter_control_handler === 'function' &&
      document.getElementById('range-filters') &&
      document.querySelector('.filter_control_grid'),
    init
  );
})();
