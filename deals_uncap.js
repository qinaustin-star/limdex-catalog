// Rolimons Deals – Integration of Catalog Filters & Display Uncap
// Runs in MAIN world AFTER all page scripts (document_idle).
(function () {
  'use strict';

  if (window.__rcfDealsInitialized) return;
  window.__rcfDealsInitialized = true;

  const DEBUG_PREFIX = '[Rolimons Deals Integration]';

  // State
  let applyCatalogFilters = false;
  let useUnlimitedCells = false; // default to OFF
  let specificItemIds = [];

  // Override item_display_count property
  function setupUncapProperty() {
    try {
      Object.defineProperty(window, 'item_display_count', {
        get: () => useUnlimitedCells ? 999999 : 140, // 140 is the standard deals max
        set: () => {}, // silently ignore deals5.js writes
        configurable: false,
        enumerable: true
      });
      console.log(DEBUG_PREFIX, 'item_display_count locked to dynamic value.');
    } catch (e) {
      console.log(DEBUG_PREFIX, 'Failed to define property (likely already defined). Will assign directly on redraw.');
    }
  }

  setupUncapProperty();

  // Exact filtering logic translated from catalog12.js + our custom filters
  function filterDealsArray(item_array) {
    if (!item_array) return item_array;
    
    // In Deals, items are objects with a .key property (e.g. "2:939596")
    // Extract just the numeric ID part (e.g. "939596")
    let idArray = item_array.map(item => {
      let k = String(item && item.key ? item.key : '');
      return k.split(':').pop();
    });
    
    let filteredIds = idArray.slice(); // copy array

    // 1. Specific Item IDs override
    if (specificItemIds && specificItemIds.length > 0) {
      filteredIds = filteredIds.filter(id => specificItemIds.includes(id));
      // Stop here if we're overriding catalog filters
      return item_array.filter((item, index) => filteredIds.includes(idArray[index]));
    }

    // 2. Catalog Filters
    if (applyCatalogFilters) {
      let allowedIds = null;
      try {
        const stored = localStorage.getItem('rcf_allowed_items');
        if (stored) allowedIds = JSON.parse(stored);
      } catch(e) {
        console.error(DEBUG_PREFIX, 'Failed to parse rcf_allowed_items from localStorage', e);
      }

      if (allowedIds && Array.isArray(allowedIds)) {
        // Convert to strings for exact matching
        const allowedStrs = allowedIds.map(String);
        filteredIds = filteredIds.filter(id => allowedStrs.includes(id));
      }
    }

    return item_array.filter((item, index) => filteredIds.includes(idArray[index]));
  }

  // Hook window.draw_item_grid (retry: deals5.js may load after us, and an
  // unhooked grid would leave the injected toggles silently dead)
  function hookDrawItemGrid() {
    const original_draw_item_grid = window.draw_item_grid;
    window.draw_item_grid = function (item_array) {
      if (!Array.isArray(item_array)) {
        return original_draw_item_grid.apply(this, arguments);
      }
      const filtered = filterDealsArray(item_array);
      return original_draw_item_grid.call(this, filtered);
    };
    console.log(DEBUG_PREFIX, 'window.draw_item_grid hooked.');
  }
  if (typeof window.draw_item_grid === 'function') {
    hookDrawItemGrid();
  } else {
    const hookStart = Date.now();
    const hookId = setInterval(() => {
      if (typeof window.draw_item_grid === 'function') {
        clearInterval(hookId);
        hookDrawItemGrid();
      } else if (Date.now() - hookStart > 10000) {
        clearInterval(hookId);
        console.warn(DEBUG_PREFIX, 'Timed out waiting for window.draw_item_grid; toggles will be inert.');
      }
    }, 100);
  }

  function triggerRedraw() {
    // Fallback: manually assign item_display_count if Object.defineProperty failed
    try {
      window.item_display_count = useUnlimitedCells ? 999999 : 140;
    } catch(e) {}
    
    if (typeof window.draw_item_grid === 'function' && Array.isArray(window.current_item_array)) {
      window.draw_item_grid(window.current_item_array);
    }
  }

  // Inject UI
  function injectUI() {
    const container = document.querySelector('.filter_control_grid');
    if (!container) {
      console.warn(DEBUG_PREFIX, 'Could not find .filter_control_grid to inject UI.');
      return;
    }

    // 1. Catalog Filters Toggle
    const catalogFiltersWrapper = document.createElement('div');
    catalogFiltersWrapper.innerHTML = `
      <label class="d-block" style="margin-bottom: 6px; font-size: 0.95em;">Catalog Filters</label>
      <div class="btn-group btn-group-toggle w-100" id="extension-catalog-filters-group">
        <label class="btn btn-gray rounded-0 shadow active" id="ext-cat-off-label">
          <input id="ext-cat-off" type="radio" name="ext-cat-opts" checked>Off
        </label>
        <label class="btn btn-gray rounded-0 shadow" id="ext-cat-on-label">
          <input id="ext-cat-on" type="radio" name="ext-cat-opts">On
        </label>
      </div>
      <div class="small" style="color: #adadad; margin-top: 4px;">Uses the last catalog result saved in this browser; revisit Catalog after changing filters.</div>
    `;
    container.appendChild(catalogFiltersWrapper);

    const catOff = catalogFiltersWrapper.querySelector('#ext-cat-off-label');
    const catOn = catalogFiltersWrapper.querySelector('#ext-cat-on-label');
    catalogFiltersWrapper.addEventListener('change', (e) => {
      applyCatalogFilters = e.target.id === 'ext-cat-on';
      catOff.classList.toggle('active', !applyCatalogFilters);
      catOn.classList.toggle('active', applyCatalogFilters);
      triggerRedraw();
    });

    // 2. Unlimited Cells Toggle
    const unlimitedCellsWrapper = document.createElement('div');
    unlimitedCellsWrapper.innerHTML = `
      <label class="d-block" style="margin-bottom: 6px; font-size: 0.95em;">Show All Matching Deals</label>
      <div class="btn-group btn-group-toggle w-100" id="extension-unlimited-cells-group">
        <label class="btn btn-gray rounded-0 shadow active" id="ext-uncap-off-label">
          <input id="ext-uncap-off" type="radio" name="ext-uncap-opts" checked>Off
        </label>
        <label class="btn btn-gray rounded-0 shadow" id="ext-uncap-on-label">
          <input id="ext-uncap-on" type="radio" name="ext-uncap-opts">On
        </label>
      </div>
    `;
    container.appendChild(unlimitedCellsWrapper);

    const uncapOff = unlimitedCellsWrapper.querySelector('#ext-uncap-off-label');
    const uncapOn = unlimitedCellsWrapper.querySelector('#ext-uncap-on-label');
    unlimitedCellsWrapper.addEventListener('change', (e) => {
      useUnlimitedCells = e.target.id === 'ext-uncap-on';
      uncapOff.classList.toggle('active', !useUnlimitedCells);
      uncapOn.classList.toggle('active', useUnlimitedCells);
      triggerRedraw();
    });

    // 3. Specific Item IDs Textbox
    const specificItemsWrapper = document.createElement('div');
    specificItemsWrapper.innerHTML = `
      <label class="d-block" for="ext-specific-items" style="margin-bottom: 6px; font-size: 0.95em;">Specific IDs — overrides Catalog Filters</label>
      <input type="text" class="form-control rounded-0 shadow-sm border-0" 
             id="ext-specific-items" 
             placeholder="Comma-separated IDs..." 
             style="background-color: #eee;">
    `;
    container.appendChild(specificItemsWrapper);

    const input = specificItemsWrapper.querySelector('#ext-specific-items');
    input.addEventListener('input', (e) => {
      const val = e.target.value.trim();
      if (!val) {
        specificItemIds = [];
      } else {
        specificItemIds = val.split(',')
                           .map(s => s.trim())
                           .filter(s => /^\d+$/.test(s));
      }
      triggerRedraw();
    });

    console.log(DEBUG_PREFIX, 'UI injected into .filter_control_grid');
  }

  // Because the filter grid might take a moment to be available (it's in DOM, but just in case)
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectUI);
  } else {
    injectUI();
  }

  // Trigger initial redraw to ensure 999999 cap applies immediately 
  // (since Deals might have drawn while script was evaluating)
  setTimeout(triggerRedraw, 500);

})();
