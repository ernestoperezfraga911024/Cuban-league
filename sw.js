const CACHE_NAME = 'cuban-league-v354-once-relevos';
const APP_SHELL = [
  './',
  './index.html',
  './stadium.css?v=307-20261216-archivo',
  './stadium.js?v=309-20261216-retratos',
  './news-admin.js?v=210-20261112',
  './styles.css?v=195-20261102-fast-navigation',
  './league-motion.css?v=197-20261102-smooth-tabs',
  './stats-compact.css?v=185-20261019-captain-details',
  './competition-calendar.css?v=186-20261019-calendar',
  './brand-f05.css?v=182-20261018-f05-2',
  './mobile-navigation.css?v=178-20261015',
  './editorial-ui.js?v=176-20261015',
  './league-roster.js?v=263-20261204-primera',
  './app.js?v=338-20261220-desafio',
  './winter-award.js?v=343-20261222',
  './winter-award.css?v=343-20261222',
  './month-award.js?v=262-20261202-award-floating',
  './month-award.css?v=262-20261202-award-floating',
  './award-crest-ernesto.png',
  './ideal-xi.js?v=246-20261118-ideal-xi',
  './profile-views.css?v=309-20261216-retratos',
  './director-deportivo.webp',
  './director-pochettino.webp',
  './director-mourinho.webp',
  './director-spalletti.webp',
  './director-flick.webp',
  './director-kompany.webp',
  './profile-chart.css?v=247-20261118-profile-chart',
  './ideal-xi.css?v=246-20261118-ideal-xi',
  './player-points.js?v=255-20261119-clause-income',
  './market-core.js?v=349-fechas-miami',
  './market.js?v=349-fechas-miami',
  './market.css?v=349-fechas-miami',
  './install-welcome.js?v=229-20261114',
  './install-welcome.css?v=229-20261114',
  './site-analytics.js?v=219-20261113',
  './audience-admin.js?v=219-20261113',
  './audience-admin.css?v=219-20261113',
  './viewer-profile.js?v=259-20261202-month-award',
  './viewer-profile.css?v=219-20261113',
  './forecast-publish.css?v=301-20261216-suplentes',
  './forecast-publish-core.js?v=282-20261215-alternative',
  './forecast-round-config.js?v=206-20261111',
  './forecast-round-core.js?v=282-20261215-alternative',
  './forecast-layout-repair.js?v=225-20261114',
  './discipline.css?v=330',
  './discipline.js?v=337',
  './forecast-pitch.js?v=351-plazos',
  './forecast-squad-core.js?v=351-plazos',
  './forecast-squad.js?v=352-fotos-bajas',
  './forecast-squad.css?v=351-plazos',
  './forecast-season-public.js?v=350-plantilla',
  './set-pieces-core.js?v=226-20261114',
  './set-pieces.js?v=226-20261114',
  './set-pieces.css?v=226-20261114',
  './forecast-context.js?v=352-fotos-bajas',
  './forecast-regular.js?v=354-once-relevos',
  './forecast-context.css?v=352-fotos-bajas',
  './forecast-regular.css?v=354-once-relevos',
  './forecast-season-admin.js?v=212-20261112',
  './forecast-history-core.js?v=209-20261112',
  './forecast-comparison.js?v=333',
  './forecast-comparison.css?v=331',
  './forecast-history.js?v=331-20261218-eficacia',
  './forecast-history-admin.js?v=209-20261112',
  './forecast-history.css?v=302-20261216-escudos',
  './club-stats.js?v=306-20261216-jornadas',
  './club-stats.css?v=200-20261104-club-contributions',
  './matchday-general.js?v=306-20261216-jornadas',
  './matchday-general.css?v=251-20261119-official-pitch',
  './second-division.js?v=190-20261022',
  './second-division.css?v=190-20261022',
  './second-division-core.js?v=190-20261022',
  './second-division-admin.js?v=256-20261125-mobile',
  './data.json?v=174-20261014-mister-j8-catalog',
  './catalog/players.json?v=174-20261014-mister-j8-catalog',
  './player-catalog.js?v=168-20260905-mister-catalog-audit',
  './supabase-config.js?v=161-20260902',
  './admin.html',
  './mister-mobile.html',
  './mister-mobile.js?v=256-20261125-mobile',
  './mister-mobile-bookmarklet.txt',
  './admin.css?v=256-20261125-mobile',
  './admin.js?v=264-20261204-import',
  './mister-import-core.js?v=249-20261119-official-xi',
  './admin-manifest.json',
  './supabase.js',
  './supabase-js-LICENSE.txt',
  './manifest.json',
  './cuban-league-f05-logo.svg',
  './icon-f05-192.png',
  './icon-f05-512.png',
  './icon-f05-maskable-512.png',
  './apple-touch-icon-f05.png',
  './favicon-f05-32.png',
  './golden-boot-pichichi.png',
  './bernabeu-bg.jpg',
  './stadium-bg.jpg',
  './home-stadium-night.jpg',
  './mbappe-card.jpg',
  './yamal-card.jpg',
  './team-01.png',
  './team-02.png',
  './team-03.png',
  './team-04.png',
  './team-05.png',
  './team-06.png',
  './team-07.png',
  './team-08.png',
  './team-09.png',
  './team-10.png',
  './team-11.png',
  './team-12.png',
  './team-13.png',
  './team-14.png',
  './team-15.png',
  './team-16.png',
  './team-17.png',
  './team-18.png',
  './team-19.png',
  './team-20.png',
  './team-nelson.png',
  './team-alejandro-cid.svg',
  './team-yadiel-lopez.svg'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async cache => {
        // The HTML has no version in its URL. Do not seed this release with
        // the previous homepage from the browser's HTTP cache.
        await cache.addAll(APP_SHELL.map(asset =>
          asset === './' || asset === './index.html'
            ? new Request(new URL(asset, self.location.href), {cache:'reload'})
            : asset
        ));
        // The public shell remains usable with system fonts and a plain backdrop.
        await Promise.all(['./estadio.webp','./probabilities-cup.webp','./liga-400.woff','./liga-700.woff']
          .map(file => cache.addAll([file]).catch(() => {})));
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith('cuban-league-') && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request, fallback = null) {
  const cache = await caches.open(CACHE_NAME);
  let failedResponse;
  try {
    const response = await fetch(request, { cache: 'no-store' });
    if (response.ok) {
      // A full cache must not turn a successful download into a failed load.
      try { await cache.put(request, response.clone()); } catch {}
      return response;
    }
    if (response.status < 500 && response.status !== 408) return response;
    failedResponse = response;
  } catch {}
  return (await cache.match(request))
    || (fallback ? await cache.match(fallback) : null)
    || failedResponse
    || new Response('', { status: 504, statusText: 'Offline' });
}

function shellFallback(request) {
  const pathname = new URL(request.url).pathname;
  return APP_SHELL.find(asset => new URL(asset, self.location.href).pathname === pathname) || null;
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const update = fetch(request)
    .then(async response => {
      if (response.ok) {
        try { await cache.put(request, response.clone()); } catch {}
      }
      return response;
    })
    .catch(() => null);
  event.waitUntil(update.then(() => {}));
  return cached || (await update) || new Response('', { status: 504, statusText: 'Offline' });
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Let the browser handle the film directly, including Safari's byte ranges.
  if (url.pathname.endsWith('/invierno-2026.mp4')) return;

  if (request.mode === 'navigate') {
    const fallback = url.pathname.endsWith('/admin.html') ? './admin.html' : './index.html';
    event.respondWith(networkFirst(request, fallback));
    return;
  }

  if (url.pathname.endsWith('/data.json')) {
    event.respondWith(networkFirst(request, './data.json?v=174-20261014-mister-j8-catalog'));
    return;
  }

  if (url.pathname.endsWith('/catalog/players.json')) {
    event.respondWith(networkFirst(request, './catalog/players.json?v=174-20261014-mister-j8-catalog'));
    return;
  }

  if (url.pathname.endsWith('/data/set-pieces.json') || url.pathname.endsWith('/data/probabilities.json') || url.pathname.endsWith('/data/matchdays.json') || url.pathname.endsWith('/data/matchdays-xi.json') || url.pathname.endsWith('/data/matchdays-calibrated.json')) {
    event.respondWith(fetch(request, {cache:'no-store'}));
    return;
  }

  if (
    /\/set-pieces(?:-core)?\.(?:js|css)$/.test(url.pathname) ||
    /\/second-division(?:-core|-admin)?\.(?:js|css)$/.test(url.pathname) ||
    url.pathname.endsWith('/styles.css') ||
    url.pathname.endsWith('/mobile-navigation.css') ||
    url.pathname.endsWith('/editorial-ui.js') ||
    url.pathname.endsWith('/app.js') ||
    /\/director\/(?:entry|panel|daily)\.mjs$/.test(url.pathname) ||
    /\/news(?:-admin)?\.(?:js|css)$/.test(url.pathname) ||
    url.pathname.endsWith('/admin.css') ||
    url.pathname.endsWith('/admin.js') ||
    /\/forecast-(?:squad(?:-core)?|review(?:-core)?|publish(?:-core)?|round-(?:core|config)|season-(?:public|admin)|history(?:-core|-admin)?|regular|context|delivery|layout-repair|pitch|public|editor)\.(?:js|css)$/.test(url.pathname) ||
    url.pathname.endsWith('/mister-import-helper.js') ||
    url.pathname.endsWith('/mister-import-core.js') ||
    url.pathname.endsWith('/player-catalog.js') ||
    url.pathname.endsWith('/supabase-config.js')
  ) {
    event.respondWith(networkFirst(request, shellFallback(request)));
    return;
  }

  event.respondWith(staleWhileRevalidate(request, event));
});

self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('push',event=>{
  let data;
  try{data=event.data?.json();}catch{}
  const participant=Number.isInteger(data?.participant)&&data.participant>=2&&data.participant<=19?data.participant:1;
  const icon=new URL('./icon-f05-192.png',self.registration.scope).href;
  event.waitUntil(self.registration.showNotification(data?.title||'Cuban League',{
    body:data?.body||'Revisa tu Director Deportivo.',icon,tag:data?.tag||'cl-director',
    data:{source:'cl-director',market:data?.market===true,participant}
  }));
});

self.addEventListener('notificationclick',event=>{
  if(event.notification.data?.source!=='cl-director')return;
  event.notification.close();
  event.waitUntil((async()=>{
    const market=event.notification.data.market===true;
    const url=new URL(market?'./?notice=director-market':'./?notice=director',self.registration.scope);
    const {participant}=event.notification.data;
    const peer=Number.isInteger(participant)&&participant>=2&&participant<=19;
    if(peer)url.searchParams.set('team',participant);
    const windows=await self.clients.matchAll({type:'window'});
    const existing=windows.find(c=>{
      const u=new URL(c.url);
      return u.origin===url.origin&&(u.pathname===url.pathname||u.pathname===url.pathname+'index.html');
    });
    if(!existing)return self.clients.openWindow(url.href);
    await existing.focus();
    existing.postMessage(peer?{type:'cl-open-league-director',participant,market}:
      market?'cl-open-director-market':'cl-open-director');
  })());
});


