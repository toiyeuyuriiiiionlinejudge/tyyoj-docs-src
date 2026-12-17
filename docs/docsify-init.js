/**
 * Offline Docsify configuration bootstrap loaded externally for strict `script-src 'self'` CSP.
 * Synchronizes sidebar title, logo, document title, and favicon with live `/api/v2/site/config`.
 */
window.$docsify = {
  name: 'TYYOJ Source Docs',
  logo: './logo.webp',
  repo: 'toiyeuyuriiiiionlinejudge/tyyoj-docs-src',
  loadSidebar: true,
  relativePath: true,
  alias: { '/.*/_sidebar.md': '/_sidebar.md' },
  subMaxLevel: 3,
  auto2top: true,
  homepage: 'README.md',
};

(function syncDocsBranding() {
  if (typeof fetch !== 'function' || typeof document === 'undefined') return;
  fetch('/api/v2/site/config')
    .then(function (res) {
      return res.ok ? res.json() : null;
    })
    .then(function (payload) {
      var cfg = payload && payload.data;
      if (!cfg) return;
      var navTitle = cfg.navbar_title || cfg.site_short_name || cfg.site_name;
      var navSub = typeof cfg.navbar_subtitle === 'string' ? cfg.navbar_subtitle.trim() : '';
      if (navTitle) {
        window.$docsify.name = navSub ? navTitle + ' — ' + navSub : navTitle;
        document.title = (cfg.site_name || navTitle) + ' Documentation';
      }
      if (cfg.logo_url) {
        window.$docsify.logo = cfg.logo_url;
      }
      var appLink = document.querySelector('.sidebar .app-name-link');
      if (appLink && navTitle) {
        var img = appLink.querySelector('img');
        if (img && cfg.logo_url) {
          img.src = cfg.logo_url;
          img.alt = navTitle;
        }
        appLink.style.display = 'inline-flex';
        appLink.style.alignItems = 'center';
        appLink.style.gap = '8px';
        appLink.style.textAlign = 'left';
        var existingWrap = appLink.querySelector('.tyyoj-docs-brand');
        if (!existingWrap) {
          var childList = Array.prototype.slice.call(appLink.childNodes);
          for (var i = 0; i < childList.length; i++) {
            if (childList[i].nodeType === 3) {
              appLink.removeChild(childList[i]);
            }
          }
          existingWrap = document.createElement('span');
          existingWrap.className = 'tyyoj-docs-brand';
          existingWrap.style.display = 'inline-flex';
          existingWrap.style.flexDirection = 'column';
          existingWrap.style.justifyContent = 'center';
          existingWrap.style.lineHeight = '1.15';
          appLink.appendChild(existingWrap);
        }
        while (existingWrap.firstChild) {
          existingWrap.removeChild(existingWrap.firstChild);
        }
        var line1 = document.createElement('span');
        line1.style.fontWeight = '700';
        line1.textContent = navTitle;
        existingWrap.appendChild(line1);
        if (navSub) {
          var line2 = document.createElement('span');
          line2.style.fontSize = '11px';
          line2.style.opacity = '0.75';
          line2.style.marginTop = '2px';
          line2.textContent = navSub;
          existingWrap.appendChild(line2);
        }
      }
      if (cfg.favicon_url) {
        var ico = document.querySelector('link[rel="icon"][type="image/x-icon"]');
        if (ico) ico.setAttribute('href', cfg.favicon_url);
      }
      if (cfg.logo_url) {
        var webpIco = document.querySelector('link[rel="icon"][type="image/webp"]');
        if (webpIco) webpIco.setAttribute('href', cfg.logo_url);
      }
    })
    .catch(function () {
      // Static docs remain usable even without live backend API.
    });
})();
