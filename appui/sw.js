// AppUI service worker. Public entry point: /appui/sw.js
const CACHE_PREFIX = 'appui-runtime-';
const CACHE_NAME = CACHE_PREFIX + 'v12';
const PRECACHE = [
  '/appui/loader.js',
  '/appui/app.htm',
  '/appui/assets/styles/theme.css',
  '/appui/assets/styles/ui-components.css',
  '/appui/ui/components/styles.css',
  '/appui/ui/components/common-elements.css',
  '/appui/ui/shell/styles.css',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => Promise.all(
    PRECACHE.map(url => fetch(url, {cache: 'no-cache'})
      .then(response => response.ok ? cache.put(url, response) : null)
      .catch(() => null))
  )).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;
  const pathname = requestUrl.pathname;
  const isAppUIAsset = pathname.startsWith('/appui/');
  if (!isAppUIAsset) return;
  const cachePromise = caches.open(CACHE_NAME);
  const versioned = requestUrl.searchParams.has('v');
  const networkPromise = fetch(event.request).then(response => ({
    response,
    cacheCopy: response.ok ? response.clone() : null,
  }));
  // A versioned (?v=) asset is immutable: once it is in the offline cache, re-putting it on every load is pure
  // Cache Storage churn (ROUND3 #33). Unversioned ones keep being refreshed.
  event.waitUntil(Promise.all([cachePromise, networkPromise]).then(async ([cache, result]) => {
    if (!result.cacheCopy) return null;
    if (versioned && await cache.match(event.request)) return null;
    return cache.put(event.request, result.cacheCopy);
  }).catch(() => null));
  event.respondWith(networkPromise.then(result => result.response).catch(async () => {
    const cached = await (await cachePromise).match(event.request);
    if (cached) return cached;
    // Neither network nor cache could satisfy this /appui/ asset. Return a real
    // (error) Response instead of rethrowing — a thrown rejection surfaces as an
    // "Uncaught (in promise) TypeError: Failed to fetch" and a FetchEvent network
    // error, which is noisier than the underlying failure (usually a transient
    // offline/restart). The caller sees a 504 it can handle.
    return new Response('appui asset unavailable (offline?)', {
      status: 504, statusText: 'Gateway Timeout',
      headers: {'Content-Type': 'text/plain'},
    });
  }));
});

// Browser notifications shown by the status bar (server-notices.js): a click focuses a tab already on the target page,
// else opens it. Same-origin targets only.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  let target = new URL('/apps/system/notify/', self.location.origin);
  try {
    const wanted = new URL((event.notification.data && event.notification.data.url) || target.href, self.location.origin);
    if (wanted.origin === self.location.origin) target = wanted;
  } catch (e) { /* keep the notification center */ }
  event.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(list => {
    for (const client of list) {
      if (client.url === target.href && 'focus' in client) return client.focus();
    }
    return self.clients.openWindow(target.href);
  }));
});

// Web Push (system/webpush): show the pushed notification; skip it when a Pylon tab is focused on this device (the
// status bar there already shows it), unless it needs the user's input. A tap goes through notificationclick above.
self.addEventListener('push', event => {
  let msg = {};
  try { msg = event.data ? event.data.json() : {}; } catch (e) { msg = {title: 'Pylon', body: event.data ? event.data.text() : ''}; }
  event.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(list => {
    const focused = list.some(c => c.focused && c.visibilityState === 'visible');
    if (focused && !msg.needs_input) return null;
    return self.registration.showNotification(msg.title || 'Pylon', {
      body: msg.body || '', tag: msg.tag || 'pylon', data: {url: msg.url || '/apps/system/notify/'},
      requireInteraction: !!msg.needs_input,
    });
  }));
});

// The browser rotated the push subscription: subscribe again with the same server key and tell the server.
self.addEventListener('pushsubscriptionchange', event => {
  const key = event.oldSubscription && event.oldSubscription.options && event.oldSubscription.options.applicationServerKey;
  if (!key) return;
  event.waitUntil(self.registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key}).then(sub =>
    fetch('/v1/apps/system/webpush/subscribe', {method: 'POST', credentials: 'same-origin',
      headers: {'Content-Type': 'application/json', 'X-Confirm': 'true'},
      body: JSON.stringify({subscription: sub.toJSON(), level: 'critical', label: 'renewed', confirm: true})})
  ).catch(() => null));
});

