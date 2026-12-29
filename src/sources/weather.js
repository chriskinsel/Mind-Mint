// Real weather, from Open-Meteo.
//
// Chosen because it needs no API key, no sign-up and no attribution, which
// makes it the one real source you can wire with nothing but a city name.
// https://open-meteo.com/
//
// The pure functions are exported so they can be tested without a network.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CACHE = resolve(root, '.cache/geocode.json');

const GEOCODE = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';

/* ------------------------------------------------------------- WMO codes -- */

// Open-Meteo reports conditions as WMO weather codes. This maps them onto the
// words we show and the six icons we draw.
const CODES = {
  0:  ['Clear', 'clear'],
  1:  ['Mostly clear', 'clear'],
  2:  ['Partly cloudy', 'partly'],
  3:  ['Overcast', 'cloudy'],
  45: ['Fog', 'fog'],
  48: ['Freezing fog', 'fog'],
  51: ['Light drizzle', 'rain'],
  53: ['Drizzle', 'rain'],
  55: ['Heavy drizzle', 'rain'],
  56: ['Freezing drizzle', 'rain'],
  57: ['Freezing drizzle', 'rain'],
  61: ['Light rain', 'rain'],
  63: ['Rain', 'rain'],
  65: ['Heavy rain', 'rain'],
  66: ['Freezing rain', 'rain'],
  67: ['Freezing rain', 'rain'],
  71: ['Light snow', 'snow'],
  73: ['Snow', 'snow'],
  75: ['Heavy snow', 'snow'],
  77: ['Snow grains', 'snow'],
  80: ['Light showers', 'rain'],
  81: ['Showers', 'rain'],
  82: ['Heavy showers', 'rain'],
  85: ['Snow showers', 'snow'],
  86: ['Snow showers', 'snow'],
  95: ['Thunderstorms', 'rain'],
  96: ['Thunderstorms', 'rain'],
  99: ['Thunderstorms', 'rain']
};

export function describeCode(code) {
  const [condition, icon] = CODES[code] || ['Unsettled', 'cloudy'];
  return { condition, icon };
}

export const isWet = (code) => code >= 51;

// Open-Meteo's daily weather_code is the *dominant* code for the day, so a
// day with a 2% chance of drizzle still comes back coded as drizzle. Taken at
// face value that paints a rain cloud over a dry day. Both the icon and the
// written summary therefore need the probability to agree before they call a
// day wet, and they have to use the same number — otherwise the strip can say
// "Dry all week" under a row of rain clouds.
export const WET_CHANCE = 30;        // at or above this, it is a wet day
export const WORTH_SAYING = 20;      // at or above this, show the percentage

export const wetDay = (code, pop) => isWet(code) && pop >= WET_CHANCE;

/* -------------------------------------------------------------- shaping -- */

// "2026-12-28T06:52" -> "6:52a". Open-Meteo returns local time already, so
// there is no zone conversion to get wrong here.
export function clockTime(iso) {
  const hhmm = String(iso).split('T')[1];
  if (!hhmm) return '';
  let [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'p' : 'a';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')}${suffix}`;
}

const round = (n) => Math.round(Number(n));

// A written summary, composed from the numbers. Open-Meteo returns no prose,
// and a line of plain English is worth more at 6am than four more figures.
export function summarize(current, daily, dayNames) {
  const parts = [];
  const now = round(current.temperature_2m);
  const high = round(daily.temperature_2m_max[0]);
  const low = round(daily.temperature_2m_min[0]);
  const climb = high - now;

  if (climb >= 12) parts.push(`Cold start, up to ${high}\u00B0 by afternoon`);
  else if (climb >= 5) parts.push(`Warming to ${high}\u00B0`);
  else if (climb <= 1) parts.push(`Near today's high already; ${low}\u00B0 tonight`);
  else parts.push(`Steady around ${high}\u00B0`);

  const popToday = round(daily.precipitation_probability_max?.[0] ?? 0);
  const wetToday = wetDay(daily.weather_code[0], popToday);
  const snowy = daily.weather_code[0] >= 71 && daily.weather_code[0] <= 86;

  if (wetToday) {
    parts.push(`${snowy ? 'Snow' : 'Rain'} likely, ${popToday}% chance`);
  } else {
    // Look ahead for the next wet day so you know when it's coming.
    const next = daily.weather_code.findIndex((c, i) =>
      i > 0 && wetDay(c, round(daily.precipitation_probability_max?.[i] ?? 0)));
    parts.push(next > 0 ? `Dry until ${dayNames[next]}` : 'Dry all week');
  }

  const wind = round(current.wind_speed_10m);
  if (wind >= 18) parts.push(`Windy, ${wind} mph`);

  return `${parts.join('. ')}.`;
}

// Turns an Open-Meteo response into the shape the page already renders.
export function shapeForecast(data, locationLabel) {
  const { current, daily } = data;
  const dayNames = daily.time.map((d) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }));

  return {
    location: locationLabel,
    now: {
      temp: round(current.temperature_2m),
      feelsLike: round(current.apparent_temperature),
      ...describeCode(current.weather_code)
    },
    today: {
      high: round(daily.temperature_2m_max[0]),
      low: round(daily.temperature_2m_min[0]),
      precipChance: round(daily.precipitation_probability_max?.[0] ?? 0),
      sunrise: clockTime(daily.sunrise[0]),
      sunset: clockTime(daily.sunset[0]),
      summary: summarize(current, daily, dayNames)
    },
    // days[] is the week ahead — today is already covered above.
    days: daily.time.slice(1).map((date, i) => {
      const n = i + 1;
      const pop = round(daily.precipitation_probability_max?.[n] ?? 0);
      return {
        date,
        high: round(daily.temperature_2m_max[n]),
        low: round(daily.temperature_2m_min[n]),
        precipChance: pop,
        // Only a wet code the probability does not support gets downgraded;
        // a clear day keeps its own description. A drizzle code at 2% still
        // means cloud, so say the part we are confident about.
        ...(isWet(daily.weather_code[n]) && !wetDay(daily.weather_code[n], pop)
          ? { condition: 'Cloudy', icon: 'cloudy' }
          : describeCode(daily.weather_code[n]))
      };
    })
  };
}

/* ------------------------------------------------------------- fetching -- */

async function readCache() {
  try { return JSON.parse(await readFile(CACHE, 'utf8')); } catch { return {}; }
}

// Turns "Charleston, SC" into coordinates, and remembers the answer. A city
// doesn't move, so this should hit the network roughly once ever.
export async function geocode(place) {
  const cache = await readCache();
  if (cache[place]) return cache[place];

  // The whole string, state and all. This used to send `place.split(',')[0]`,
  // throwing the state away — and the API disambiguates on it. Checked against
  // seven US cities: the full string is right for all seven, the city alone is
  // wrong for three. "Portland, ME" resolved to Oregon, "Springfield, IL" to
  // Missouri, and "Paris, TX" to France. Each would have produced a forecast
  // that looked entirely plausible and was for the wrong place.
  const url = `${GEOCODE}?name=${encodeURIComponent(place.trim())}&count=1&language=en&format=json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`geocoding failed: HTTP ${res.status}`);

  const { results } = await res.json();
  if (!results?.length) throw new Error(`no place found for "${place}"`);

  const r = results[0];
  const hit = {
    latitude: r.latitude,
    longitude: r.longitude,
    label: [r.name, r.admin1].filter(Boolean).join(', '),
    timezone: r.timezone
  };

  await mkdir(dirname(CACHE), { recursive: true });
  await writeFile(CACHE, JSON.stringify({ ...cache, [place]: hit }, null, 2));
  return hit;
}

export async function fetchWeather(brand) {
  const place = brand.location;
  if (!place) throw new Error('no brand.location set in config/profile.json');

  const found = brand.latitude
    ? { latitude: brand.latitude, longitude: brand.longitude, label: place, timezone: null }
    : await geocode(place);
  const { latitude, longitude, label } = found;

  // The config carries a location and a timezone independently, and nothing
  // was checking that they agree. They did not: "Nashville, TN" was paired
  // with America/New_York, and Nashville is Central. That combination is
  // silent — the forecast is right for the city, the date and the build
  // schedule are right for the other zone, and the only visible symptom is a
  // brief that builds an hour off and can label the wrong day near midnight.
  if (found.timezone && brand.timezone && found.timezone !== brand.timezone) {
    console.warn(`  weather: ${label} is in ${found.timezone}, but config/profile.json ` +
                 `says brand.timezone is ${brand.timezone}. One of the two is wrong.`);
  }

  const url = `${FORECAST}?latitude=${latitude}&longitude=${longitude}`
    + '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m'
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset'
    + `&temperature_unit=${brand.units === 'metric' ? 'celsius' : 'fahrenheit'}`
    + `&wind_speed_unit=${brand.units === 'metric' ? 'kmh' : 'mph'}`
    + '&timezone=auto&forecast_days=6';

  const res = await fetch(url);
  if (!res.ok) throw new Error(`forecast failed: HTTP ${res.status}`);

  const data = await res.json();
  // Open-Meteo states refusals in the body — "Daily API request limit
  // exceeded", a bad parameter — and does not always pair them with a failing
  // status. Without this, shapeForecast reads `daily.time` off undefined and
  // the build logs a TypeError pointing at a line of our own formatting code,
  // which says nothing about what actually went wrong.
  if (data?.error || !data?.daily || !data?.current) {
    throw new Error(`forecast failed: ${data?.reason || 'no forecast in the response'}`);
  }

  return shapeForecast(data, label);
}
