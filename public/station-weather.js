(function () {
  "use strict";

  const stations = {
    helsinki: 100971, turku: 100949, pori: 101044, hamenlinna: 101150,
    tampere: 101311, lahti: 104796, kotka: 101030, lappeenranta: 101237,
    mikkeli: 855522, kuopio: 101586, joensuu: 101632, jyvaskyla: 137208,
    seinajoki: 137188, vaasa: 101485, kokkola: 101675, oulu: 108040,
    kajaani: 101725, rovaniemi: 101928, mariehamn: 100907
  };
  const refreshMs = 5 * 60 * 1000;
  const maxAge = 30 * 60 * 1000;
  const cacheKey = "kielo-fmi-station-observations-v1";
  const gml = "http://www.opengis.net/gml/3.2";
  const fields = ["t2m", "ws_10min", "rh", "wawa", "n_man"];
  const requests = new Map();
  let readings = {};
  try { readings = JSON.parse(localStorage.getItem(cacheKey)) || {}; } catch (_) {}

  const nodes = (node, name) => [...node.getElementsByTagNameNS("*", name)];
  const value = (node, name) => nodes(node, name)[0]?.textContent.trim();
  const tokens = (text) => text ? text.split(/\s+/) : [];
  const numeric = (token) => Number.isFinite(Number(token)) ? Number(token) : null;
  const byStation = new Map(Object.entries(stations).map(([city, id]) => [id, city]));

  function parseObservations(xml, now) {
    if (xml.documentElement.localName !== "FeatureCollection") {
      throw new Error("FMI returned an invalid observations response");
    }
    const result = {};
    const points = new Map();
    for (const point of nodes(xml, "Point")) {
      const id = Number(point.getAttributeNS(gml, "id")?.replace(/^point-/, ""));
      const city = byStation.get(id);
      const position = tokens(value(point, "pos")).map(Number).join(",");
      const station = value(point, "name");
      if (city && position && station) points.set(position, {city, station});
    }
    for (const coverage of nodes(xml, "MultiPointCoverage")) {
      const positions = tokens(value(coverage, "positions"));
      const numbers = tokens(value(coverage, "doubleOrNilReasonTupleList"));
      const names = nodes(coverage, "field").map(field => field.getAttribute("name"));
      const stride = names.length;
      if (!stride || positions.length % 3 || numbers.length !== positions.length / 3 * stride) {
        throw new Error("FMI observation coordinates and values do not match");
      }
      for (let i = 0; i < positions.length / 3; i++) {
        const offset = i * 3;
        const point = points.get(positions.slice(offset, offset + 2).map(Number).join(","));
        if (!point) continue;
        const at = Number(positions[offset + 2]) * 1000;
        const row = Object.fromEntries(names.map((name, j) => [name, numeric(numbers[i * stride + j])]));
        if (!Number.isFinite(at) || at > now || now - at >= maxAge || row.t2m == null || at <= (result[point.city]?.at ?? 0)) continue;
        result[point.city] = {at, station: point.station, temperature: row.t2m, wind: row.ws_10min, humidity: row.rh, weatherCode: row.wawa, cloud: row.n_man};
      }
    }
    return result;
  }

  function current(city) {
    const record = readings[city];
    const age = Date.now() - record?.at;
    return age >= 0 && age < maxAge && Number.isFinite(record.temperature) ? record : null;
  }

  function refresh(cities) {
    const ids = cities.map(city => stations[city]).filter(Boolean).sort((a, b) => a - b);
    const key = ids.join(",");
    if (requests.has(key)) return requests.get(key);
    const task = (async () => {
      const now = Date.now();
      const end = Math.floor(now / 600000) * 600000;
      const query = new URLSearchParams({
        service: "WFS",
        version: "2.0.0",
        request: "GetFeature",
        storedquery_id: "fmi::observations::weather::multipointcoverage",
        parameters: fields.join(","),
        starttime: new Date(end - maxAge).toISOString(),
        endtime: new Date(end).toISOString(),
        timestep: "10"
      });
      ids.forEach(id => query.append("fmisid", String(id)));
      const response = await fetch("https://opendata.fmi.fi/wfs?" + query, {
        signal: AbortSignal.timeout(15000), cache: "no-store"
      });
      if (!response.ok) throw new Error("FMI returned HTTP " + response.status);
      const xml = new DOMParser().parseFromString(await response.text(), "text/xml");
      const observations = parseObservations(xml, Date.now());
      for (const city of cities) {
        const next = observations[city];
        if (next && next.at >= (readings[city]?.at ?? 0)) readings[city] = next;
      }
      try { localStorage.setItem(cacheKey, JSON.stringify(readings)); } catch (_) {}
      return observations;
    })().finally(() => requests.delete(key));
    requests.set(key, task);
    return task;
  }

  function conditions(record, fi = false) {
    const labels = (en, finnish, icon) => ({label: fi ? finnish : en, icon});
    if (!record) return labels("Reading unavailable", "Havainto ei saatavilla", "·");
    const code = record.weatherCode;
    // FMI uses WMO 4680 automatic station codes. Codes 20–26 refer to earlier weather.
    if (code >= 85 && code <= 87) return labels("Snow showers", "Lumikuuroja", "🌨️");
    if (code >= 80 && code <= 84) return code === 80
      ? labels("Showers", "Sadekuuroja", "🌧️") : labels("Rain showers", "Vesikuuroja", "🌧️");
    if (code >= 70 && code <= 73) return labels("Snow", "Lumisadetta", "🌨️");
    if (code >= 74 && code <= 76) return labels("Ice pellets", "Jääjyväsiä", "🌨️");
    if (code === 67 || code === 68) return labels("Rain and snow", "Räntää", "🌨️");
    if (code >= 64 && code <= 66) return labels("Freezing rain", "Jäätävää sadetta", "🌧️");
    if (code >= 60 && code <= 63) return labels("Rain", "Vesisadetta", "🌧️");
    if (code >= 54 && code <= 56) return labels("Freezing drizzle", "Jäätävää tihkua", "🌧️");
    if (code >= 50 && code <= 53) return labels("Drizzle", "Tihkusadetta", "🌧️");
    if (code >= 40 && code <= 42) return labels("Precipitation", "Sadetta", "🌧️");
    if (code >= 30 && code <= 35) return labels("Fog", "Sumua", "🌫️");
    if (code === 10) return labels("Mist", "Utua", "🌫️");
    if (code === 4 || code === 5) return labels("Haze", "Auerta", "🌫️");
    if (code === 18) return labels("Squalls", "Puuskia", "💨");
    if (code >= 90 && code <= 96) return labels("Thunderstorm", "Ukkosta", "⛈️");
    if (code != null && ![0, 1, 2, 3, 20, 21, 22, 23, 24, 25, 26].includes(code)) {
      return labels("See station report", "Katso aseman havainnot", "·");
    }
    const cloud = record.cloud;
    if (cloud === 0) return labels("Clear sky", "Selkeää", "☀️");
    if (cloud >= 1 && cloud <= 2) return labels("Mostly clear", "Enimmäkseen selkeää", "🌤️");
    if (cloud >= 3 && cloud <= 5) return labels("Partly cloudy", "Puolipilvistä", "⛅");
    if (cloud >= 6 && cloud <= 7) return labels("Mostly cloudy", "Enimmäkseen pilvistä", "☁️");
    if (cloud === 8) return labels("Overcast", "Pilvistä", "☁️");
    return labels("Conditions unavailable", "Säätilaa ei saatavilla", "·");
  }

  function time(at, fi = false) {
    return new Intl.DateTimeFormat(fi ? "fi-FI" : "en-GB", {
      timeZone: "Europe/Helsinki", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    }).format(at);
  }

  function temperature(record, fi = false) {
    return record ? new Intl.NumberFormat(fi ? "fi-FI" : "en-GB", {maximumFractionDigits: 1}).format(record.temperature) + "°C" : "—";
  }

  function reportUrl(city) {
    return "https://en.ilmatieteenlaitos.fi/observations-in-finland?station=" + stations[city];
  }

  window.KieloStationWeather = {current, refresh, refreshMs, conditions, time, temperature, reportUrl};
})();
