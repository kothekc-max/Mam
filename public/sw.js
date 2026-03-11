self.addEventListener('install', (e) => {
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  return self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  // Basic fetch handler to satisfy PWA requirements
  e.respondWith(
    fetch(e.request).catch(() => new Response("Offline mode not fully supported yet."))
  );
});
