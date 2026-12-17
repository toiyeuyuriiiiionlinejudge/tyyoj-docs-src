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
      var brand = cfg.site_short_name || cfg.site_name;
      if (brand) {
        window.$docsify.name = brand + ' Docs';
        document.title = (cfg.site_name || brand) + ' Documentation';
      }
      if (cfg.logo_url) {
        window.$docsify.logo = cfg.logo_url;
      }
      var appLink = document.querySelector('.sidebar .app-name-link');
      if (appLink && brand) {
        var img = appLink.querySelector('img');
        if (img && cfg.logo_url) {
          img.src = cfg.logo_url;
          img.alt = brand;
        }
        var textNodes = Array.prototype.slice.call(appLink.childNodes);
        for (var i = 0; i < textNodes.length; i++) {
          if (textNodes[i].nodeType === 3 && textNodes[i].nodeValue && textNodes[i].nodeValue.trim()) {
            textNodes[i].nodeValue = ' ' + brand + ' Docs';
          }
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
