// Rolimons Profile – Catalog Limiteds Tab
// Runs in MAIN world so it can access mixer_asset_list, filter_control_handler, do_mixer.
(function () {
  'use strict';

  if (window.__rcfProfileInitialized) return;
  window.__rcfProfileInitialized = true;

  const DEBUG_PREFIX = '[Rolimons Profile Ext]';

  // Whether catalog filter is active
  let catalogLimitedsActive = false;

  function waitFor(conditionFn, callback, interval, timeout) {
    interval = interval || 100;
    timeout  = timeout  || 20000;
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

  function getNavLinkColorStyle() {
    // Read the existing active nav-link color so our button is pixel-perfect
    const existing = document.querySelector('#limiteds-inventory-nav-item .nav-link');
    if (!existing) return '';
    return existing.getAttribute('style') || 'border-radius: 20px;';
  }

  function injectTab() {
    const limitedsNavItem = document.getElementById('limiteds-inventory-nav-item');
    const ugcNavItem      = document.getElementById('ugc-inventory-nav-item');
    if (!limitedsNavItem || !ugcNavItem) {
      console.warn(DEBUG_PREFIX, 'Could not find inventory nav items.');
      return;
    }

    // Build the new <li> to match the existing ones exactly
    const li = document.createElement('li');
    li.className = 'nav-item text-nowrap';
    li.id = 'catalog-limiteds-nav-item';

    const a = document.createElement('a');
    a.className = 'nav-link mr-2';
    a.href = '#';
    a.style.borderRadius = '20px';
    a.textContent = 'Catalog Limiteds';
    a.setAttribute('data-toggle-custom', 'catalog-limiteds'); // NOT data-toggle=tab, we handle manually

    li.appendChild(a);

    // Insert between limiteds and ugc
    ugcNavItem.parentNode.insertBefore(li, ugcNavItem);
    console.log(DEBUG_PREFIX, 'Catalog Limiteds tab injected.');

    const help = document.createElement('p');
    help.id = 'catalog-limiteds-help';
    help.className = 'small text-muted';
    help.textContent = "Shows only this player's limiteds that were in the last " +
      'catalog result saved in this browser. Revisit the Catalog page after changing filters.';
    const navList = ugcNavItem.parentNode;
    navList.parentNode.insertBefore(help, navList.nextSibling);
    a.setAttribute('aria-describedby', help.id);

    // --- Deactivate when any native tab is clicked ---
    document.querySelectorAll('a[data-toggle="tab"]').forEach(nativeTab => {
      nativeTab.addEventListener('click', () => {
        if (catalogLimitedsActive) {
          catalogLimitedsActive = false;
          a.classList.remove('active');
          restoreMixerAndRedraw();
        }
      });
    });

    // --- Click handler ---
    a.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();

      if (catalogLimitedsActive) return; // already active, do nothing

      // Deactivate all native tab links visually
      document.querySelectorAll('a[data-toggle="tab"]').forEach(t => t.classList.remove('active'));

      // Activate ours
      catalogLimitedsActive = true;
      a.classList.add('active');

      // Always switch to Limiteds tab first so mixer_asset_list has limiteds data,
      // then apply catalog filter. Native tab clicks fire our deactivation
      // listener, so re-assert our active state afterwards.
      const limitedsLink = limitedsNavItem.querySelector('a[data-toggle="tab"]');
      if (limitedsLink) {
        if (typeof window.$ === 'function' && typeof $(limitedsLink).tab === 'function') {
          $(limitedsLink).tab('show');
        } else {
          limitedsLink.click();
        }
        // Re-apply our active state since the tab switch may have set limitedsLink as active
        document.querySelectorAll('a[data-toggle="tab"]').forEach(t => t.classList.remove('active'));
        a.classList.add('active');
      }

      applyCatalogFilterAndDraw();
    });
  }

  // Save original mixer_asset_list so we can restore it
  let _originalMixerAssetList = null;

  function applyCatalogFilterAndDraw() {
    let allowedIds = null;
    try {
      const raw = localStorage.getItem('rcf_allowed_items');
      if (raw) allowedIds = JSON.parse(raw);
    } catch (e) {
      console.error(DEBUG_PREFIX, 'Failed to parse rcf_allowed_items', e);
    }

    if (!Array.isArray(window.mixer_asset_list)) {
      console.warn(DEBUG_PREFIX, 'mixer_asset_list not available yet.');
      return;
    }

    // Snapshot original list once
    _originalMixerAssetList = window.mixer_asset_list.slice();

    if (!allowedIds || allowedIds.length === 0) {
      console.warn(DEBUG_PREFIX, 'No rcf_allowed_items in localStorage. Apply catalog filters on the Catalog page first.');
      // Still show all limiteds as fallback
      if (typeof window.filter_control_handler === 'function') window.filter_control_handler();
      if (typeof window.do_mixer === 'function') window.do_mixer();
      return;
    }

    const allowedSet = new Set(allowedIds.map(String));
    const filtered = _originalMixerAssetList.filter(item => allowedSet.has(String(item.item_id)));
    console.log(DEBUG_PREFIX, `Catalog filter: ${_originalMixerAssetList.length} -> ${filtered.length} items`);

    // Temporarily replace mixer_asset_list
    window.mixer_asset_list = filtered;

    if (typeof window.filter_control_handler === 'function') window.filter_control_handler();
    if (typeof window.do_mixer === 'function') window.do_mixer();
  }

  function restoreMixerAndRedraw() {
    if (_originalMixerAssetList !== null) {
      window.mixer_asset_list = _originalMixerAssetList;
      _originalMixerAssetList = null;
    }
    if (typeof window.filter_control_handler === 'function') window.filter_control_handler();
    if (typeof window.do_mixer === 'function') window.do_mixer();
  }

  // Wait for the page nav to be ready
  waitFor(
    () => !!document.getElementById('limiteds-inventory-nav-item') &&
          !!document.getElementById('ugc-inventory-nav-item') &&
          typeof window.mixer_asset_list !== 'undefined',
    () => {
      injectTab();
      console.log(DEBUG_PREFIX, 'Initialized.');
    }
  );

})();
