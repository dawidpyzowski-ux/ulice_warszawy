/* Service worker gry „Ulice Warszawy”.
   Cache'uje powłokę aplikacji i dane ulic, żeby gra działała offline
   po pierwszym wczytaniu. Kafelki mapy (CARTO) celowo NIE są
   cache'owane — mapa wymaga internetu, a linie ulic i etykiety
   rysowane są lokalnie z danych gry.
   Ścieżki są względne, więc gra działa w podkatalogu GitHub Pages. */

const CACHE_NAME = "ulice-warszawy-v2";
const APP_SHELL = [
  ".",
  "index.html",
  "style.css",
  "app.js",
  "manifest.webmanifest",
  "data/streets.js",
  "data/streets.json",
  "vendor/leaflet.css",
  "vendor/leaflet.js",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) {
    return; // kafelki mapy i inne zewnętrzne zasoby: prosto z sieci
  }
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      const network = fetch(event.request).then((resp) => {
        if (resp && resp.ok) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return resp;
      }).catch(() => cached);
      // Najpierw cache (szybki start i offline), w tle odświeżenie.
      return cached || network;
    })
  );
});

/* Lokalne powiadomienie przy otwartej grze jest pokazywane z app.js.
   Prawdziwy Web Push (przy zamkniętej grze) wymaga backendu — gdy
   powstanie, tutaj dojdzie obsługa zdarzenia "push". */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) return client.focus();
      }
      return self.clients.openWindow(".");
    })
  );
});
