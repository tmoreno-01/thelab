'use strict';
(() => {
  const { sin, cos, asin, atan2, PI } = Math;
  const rad = PI / 180;
  const epoch = Date.UTC(2000, 0, 1, 12);

  // Geometric elevation, east-positive longitude. USNO approximate solar coordinates.
  function at(lat, lon, ms = Date.now()) {
    const days = (ms - epoch) / 86400000;
    const sun = rad * (357.529 + 0.98560028 * days);
    const longitude = rad * (280.459 + 0.98564736 * days + 1.915 * sin(sun) + 0.020 * sin(2 * sun));
    const tilt = rad * (23.439 - 0.00000036 * days);
    const declination = asin(sin(tilt) * sin(longitude));
    const ascension = atan2(cos(tilt) * sin(longitude), cos(longitude));
    const hourAngle = rad * (280.4606 + 360.98564736 * days + lon) - ascension;
    const height = sin(lat * rad) * sin(declination) + cos(lat * rad) * cos(declination) * cos(hourAngle);
    const altitude = asin(Math.max(-1, Math.min(1, height))) / rad;

    // Meeus, Astronomical Algorithms, eq. 48.4, expressed in turns since new moon.
    const moon = rad * (134.9634 + 13.06499295 * days);
    const elongation = rad * (297.8502 + 12.19074912 * days);
    const angle = elongation + rad * (6.289 * sin(moon) - 2.1 * sin(sun)
      + 1.274 * sin(2 * elongation - moon) + 0.658 * sin(2 * elongation)
      + 0.214 * sin(2 * moon) + 0.110 * sin(elongation));
    const turns = angle / (2 * PI);
    return { altitude, phase: turns - Math.floor(turns), illumination: (1 - cos(angle)) / 2 };
  }

  // One batch per 15-minute model update, in the same order as the eight skylines.
  const cities = [
    { id:'tokyo', name:'Tokyo', lat:35.6762, lon:139.6503, tower:.48 },
    { id:'ny', name:'New York', lat:40.7128, lon:-74.006, tower:.64 },
    { id:'rio', name:'Rio de Janeiro', lat:-22.9068, lon:-43.1729, tower:.63 },
    { id:'istanbul', name:'Istanbul', lat:41.0082, lon:28.9784, tower:.64 },
    { id:'sydney', name:'Sydney', lat:-33.8688, lon:151.2093, tower:.46 },
    { id:'london', name:'London', lat:51.5074, lon:-.1278, tower:.85 },
    { id:'hk', name:'Hong Kong', lat:22.3193, lon:114.1694, tower:.36 },
    { id:'cairo', name:'Cairo', lat:30.0444, lon:31.2357, tower:.49 }
  ];
  const endpoint = 'https://api.open-meteo.com/v1/forecast?latitude=' + cities.map(({lat}) => lat).join(',')
    + '&longitude=' + cities.map(({lon}) => lon).join(',')
    + '&current=wind_speed_10m,wind_direction_10m,cloud_cover&timeformat=unixtime';

  async function weather() {
    const results = Array(cities.length).fill(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const response = await fetch(endpoint, {
        signal: controller.signal, referrerPolicy: 'no-referrer', credentials: 'omit'
      });
      if (!response.ok) return results;
      const rows = await response.json();
      if (!Array.isArray(rows)) return results;
      rows.forEach((row, index) => {
        const id = row?.location_id ?? index;
        if (!Number.isInteger(id) || id < 0 || id >= results.length || !row?.current) return;
        const { wind_speed_10m: wind, wind_direction_10m: direction, cloud_cover: clouds, time } = row.current;
        if (![wind, direction, clouds, time].every(Number.isFinite)) return;
        if (wind < 0 || direction < 0 || direction > 360 || clouds < 0 || clouds > 100) return;
        const observed = time * 1000;
        if (Math.abs(observed - Date.now()) > 3600000) return;
        results[id] = { wind, direction, clouds, observed };
      });
    } catch {
      // Offline, blocked or timed out. The local sky still works.
    } finally {
      clearTimeout(timer);
    }
    return results;
  }

  window.ElsewhereSky = { at, weather, cities };
})();
