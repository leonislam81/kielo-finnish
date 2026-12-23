"use strict";

const CACHE_NAME="kielo-offline-v180";
const SCOPE_URL=new URL(self.registration.scope);
const OFFLINE_PAGE=new URL("index.html",SCOPE_URL).href;
const PAGE_ALIASES=new Map([
  ["","index.html"],["learn","learn.html"],["jobs","jobs.html"],
  ["study","study.html"],["housing","housing.html"],["explore","explore.html"]
]);
const ASSET_PATHS=[
  "index.html",
  "explore.html",
  "explore-page.css?v=play1",
  "explore-page.js?v=3",
  "jobs.html",
  "learn.html",
  "study.html",
  "study-page.js?v=1",
  "housing.html",
  "housing-page.js?v=1",
  "housing-page.css?v=play1",
  "homepage.css?v=play1",
  "jobs.css?v=play1",
  "cv-builder.css?v=play1",
  "jobs.js?v=7",
  "jobs-guide.js?v=2",
  "jobs-workspace.js?v=3",
  "cv-builder.js?v=6",
  "kielo-navigation.css?v=play1",
  "playful.css?v=1",
  "playful-pages.css?v=1",
  "station-weather.js?v=1",
  "homepage.js?v=3",
  "manifest.webmanifest",
  "styles.css?v=play1",
  "accessibility.css?v=play1",
  "cafe.css?v=play1",
  "spoken.css?v=play1",
  "sounds.css?v=play1",
  "listening.css?v=play1",
  "reading.css?v=play1",
  "writing.css?v=play1",
  "speaking.css?v=play1",
  "grammar.css?v=play1",
  "vocabulary.css?v=play1",
  "pwa.css?v=play1",
  "backup.css?v=play1",
  "rhythm.css?v=play1",
  "redesign.css?v=play1",
  "holidays.css?v=play1",
  "finnish-keys.css?v=play1",
  "finland-design.css?v=play1",
  "learning-centre-polish.css?v=play1",
  "curriculum.js?v=10",
  "advanced-vocabulary.js",
  "daily-vocabulary.js?v=4",
  "data/fi-en-frequent.json.gz?v=3",
  "data/finland-regions-2026.geojson",
  "pwa.js?v=2",
  "neural-speech.js?v=51",
  "sami-experience.js?v=1",
  "grammar-cases.js?v=1",
  "supertonic-speech.js?v=19",
  "supertonic-helper.js?v=5",
  "app.js?v=95",
  "redesign.js?v=105",
  "finland-design.js",
  "learning-centre-polish.js?v=2",
  "images/kielo-cover-560.webp",
  "images/kielo-cover-840.webp",
  "images/kielo-cover.webp",
  "images/kielo-mark.svg",
  "images/kielo-mascot.svg",
  "images/kielo-lake.svg",
  "images/kielo-lake-view.svg",
  "images/kielo-icon-192.png",
  "images/kielo-icon-512.png"
];
const PRECACHE_URLS=ASSET_PATHS.map(path=>new URL(path,SCOPE_URL).href);
const VERSIONED_ASSETS=new Set(PRECACHE_URLS.filter(url=>new URL(url).searchParams.has("v")));

// Some hosts redirect learn.html to /learn. Browsers refuse a redirected response
// for a page load, so store a plain copy of any page that was redirected.
async function precache(){
  const cache=await caches.open(CACHE_NAME);
  await cache.addAll(PRECACHE_URLS);
  await Promise.all(PRECACHE_URLS.map(async url=>{
    const response=await cache.match(url);
    if(!response?.redirected)return;
    await cache.put(url,new Response(await response.blob(),{status:response.status,statusText:response.statusText,headers:response.headers}));
  }));
}

self.addEventListener("install",event=>{
  event.waitUntil(precache().then(()=>self.skipWaiting()));
});

self.addEventListener("activate",event=>{
  event.waitUntil(caches.keys().then(names=>Promise.all(names.filter(name=>name.startsWith("kielo-offline-")&&name!==CACHE_NAME).map(name=>caches.delete(name)))).then(()=>self.clients.claim()));
});

self.addEventListener("fetch",event=>{
  const request=event.request;
  if(request.method!=="GET")return;
  const url=new URL(request.url);
  if(url.origin!==SCOPE_URL.origin||!url.pathname.startsWith(SCOPE_URL.pathname))return;

  if(request.mode==="navigate"){
    event.respondWith((async()=>{
      const relative=url.pathname.slice(SCOPE_URL.pathname.length).replace(/\/$/,"");
      const fallback=PAGE_ALIASES.get(relative);
      const cachedPage=fallback?new URL(fallback,SCOPE_URL).href:request;
      const cache=await caches.open(CACHE_NAME);
      try{
        // Check with the server first, so a new release shows on the next visit
        // instead of waiting for the browser's own ten-minute page cache.
        const response=await fetch(request,{cache:"no-cache"});
        if(response.ok&&response.type==="basic"){
          await cache.put(cachedPage,response.clone()).catch(()=>{});
        }
        return response;
      }catch(_error){
        return await cache.match(cachedPage,{ignoreSearch:true})||await cache.match(OFFLINE_PAGE)||new Response("Kielo is offline. Reconnect once to load the lesson library.",{status:503,headers:{"Content-Type":"text/plain; charset=utf-8"}});
      }
    })());
    return;
  }

  event.respondWith((async()=>{
    const cache=await caches.open(CACHE_NAME);
    if (VERSIONED_ASSETS.has(url.href)) {
      const saved=await cache.match(request);
      if(saved)return saved;
    }
    try{
      const response=await fetch(request);
      if(response.ok&&response.type==="basic")await cache.put(request,response.clone()).catch(()=>{});
      return response;
    }catch(_error){
      return await cache.match(request)||Response.error();
    }
  })());
});
