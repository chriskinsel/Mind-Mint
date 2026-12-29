import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeCode, isWet, wetDay, clockTime, shapeForecast, fetchWeather, geocode,
  WET_CHANCE, WORTH_SAYING
} from '../src/sources/weather.js';

/* The reason this file exists ------------------------------------------- *
 * Open-Meteo's daily weather_code is the dominant code for the day, which
 * means a day with a 2% chance of drizzle comes back coded as drizzle. Read
 * literally, that paints a rain cloud over a dry day while the written
 * summary says "Dry all week". These tests pin the agreement between the
 * two, because the bug is invisible until the forecast happens to hit it.  */

test('isWet marks precipitation codes and nothing else', () => {
  assert.equal(isWet(0), false, 'clear');
  assert.equal(isWet(3), false, 'overcast');
  assert.equal(isWet(45), false, 'fog');
  assert.equal(isWet(51), true, 'light drizzle');
  assert.equal(isWet(71), true, 'snow');
});

test('a wet code needs the probability to agree before it counts', () => {
  assert.equal(wetDay(51, 2), false, 'drizzle at 2% is not a wet day');
  assert.equal(wetDay(51, WET_CHANCE - 1), false, 'just under the bar');
  assert.equal(wetDay(51, WET_CHANCE), true, 'exactly at the bar');
  assert.equal(wetDay(61, 80), true, 'rain at 80%');
  assert.equal(wetDay(0, 95), false, 'clear code stays dry whatever the chance');
});

test('the percentage is shown below the bar at which we call it wet', () => {
  assert.ok(WORTH_SAYING < WET_CHANCE,
    'a chance worth printing should be reachable without being a rain day');
});

test('clockTime reads Open-Meteo local time without converting it', () => {
  assert.equal(clockTime('2026-12-28T06:57'), '6:57a');
  assert.equal(clockTime('2026-12-28T16:40'), '4:40p');
  assert.equal(clockTime('2026-12-28T00:05'), '12:05a');
  assert.equal(clockTime('2026-12-28T12:00'), '12:00p');
  assert.equal(clockTime('nonsense'), '');
});

/* A fixture shaped like a real Open-Meteo reply. Day 1 is the case that
 * caused the bug: drizzle-coded, 2% chance. Day 2 is genuinely clear. Day 3
 * is drizzle-coded and likely enough to mean it.                           */
const REPLY = {
  current: {
    temperature_2m: 42.3, apparent_temperature: 37.1,
    weather_code: 3, wind_speed_10m: 7
  },
  daily: {
    time:                          ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'],
    weather_code:                  [3,            51,           0,            51],
    temperature_2m_max:            [42,           41,           52,           49],
    temperature_2m_min:            [37,           34,           35,           38],
    precipitation_probability_max: [0,            2,            0,            70],
    sunrise:                       ['2026-12-28T06:57', '', '', ''],
    sunset:                        ['2026-12-28T16:40', '', '', '']
  }
};

test('a drizzle code the probability does not support is not drawn as rain', () => {
  const { days } = shapeForecast(REPLY, 'Charleston, South Carolina');
  assert.equal(days[0].precipChance, 2);
  assert.equal(days[0].icon, 'cloudy', 'drizzle at 2% must not show a rain icon');
  assert.notEqual(days[0].condition, 'Light drizzle');
});

test('a clear day keeps its own description rather than being flattened', () => {
  const { days } = shapeForecast(REPLY, 'Charleston, South Carolina');
  assert.equal(days[1].icon, 'clear');
});

test('a wet code the probability does support is left alone', () => {
  const { days } = shapeForecast(REPLY, 'Charleston, South Carolina');
  assert.equal(days[2].precipChance, 70);
  assert.equal(days[2].icon, 'rain');
});

// A week with nothing wet enough to mention.
const DRY_REPLY = {
  current: { temperature_2m: 42, apparent_temperature: 37, weather_code: 3, wind_speed_10m: 7 },
  daily: {
    time:                          ['2026-12-28', '2026-12-29', '2026-12-30'],
    weather_code:                  [3,            51,           0],
    temperature_2m_max:            [42,           41,           52],
    temperature_2m_min:            [37,           34,           35],
    precipitation_probability_max: [0,            2,            0],
    sunrise: ['2026-12-28T06:57', '', ''],
    sunset:  ['2026-12-28T16:40', '', '']
  }
};

test('a week drawn with no wet icons is described as dry', () => {
  const { today, days } = shapeForecast(DRY_REPLY, 'Charleston, South Carolina');
  assert.ok(!days.some((d) => d.icon === 'rain' || d.icon === 'snow'),
    'fixture should produce no wet icons');
  assert.match(today.summary, /Dry all week/);
});

test('a week containing a wet day is not described as dry all week', () => {
  // REPLY's third day is drizzle-coded at 70%, which clears the bar.
  const { today, days } = shapeForecast(REPLY, 'Charleston, South Carolina');
  assert.ok(days.some((d) => d.icon === 'rain' || d.icon === 'snow'),
    'fixture should produce a wet icon');
  assert.doesNotMatch(today.summary, /Dry all week/,
    'the summary must not claim a dry week under a rain icon');
});

test('shapeForecast carries the location label and a usable today block', () => {
  const out = shapeForecast(REPLY, 'Charleston, South Carolina');
  assert.equal(out.location, 'Charleston, South Carolina');
  assert.equal(out.now.temp, 42);
  assert.equal(out.today.high, 42);
  assert.equal(out.today.low, 37);
  assert.equal(out.today.sunrise, '6:57a');
  assert.equal(out.today.sunset, '4:40p');
  assert.equal(out.days.length, 3, 'today is not repeated in the week ahead');
});

test('describeCode always returns something renderable', () => {
  for (const code of [0, 1, 2, 3, 45, 51, 61, 71, 95, 999]) {
    const { condition, icon } = describeCode(code);
    assert.ok(condition && typeof condition === 'string', `condition for ${code}`);
    assert.ok(icon && typeof icon === 'string', `icon for ${code}`);
  }
});

test('a location and a timezone that disagree are reported, not ignored', async () => {
  const realFetch = globalThis.fetch;
  const realWarn = console.warn;
  const warnings = [];
  console.warn = (m) => warnings.push(m);
  // A place name nothing has cached, so geocode has to go through fetch.
  const place = `Testville-${Date.now()}, ZZ`;
  globalThis.fetch = async (url) => {
    if (String(url).includes('geocoding-api')) {
      return { ok: true, json: async () => ({ results: [{
        name: 'Testville', admin1: 'Tennessee', latitude: 36.1, longitude: -86.7,
        timezone: 'America/Chicago'
      }] }) };
    }
    throw new Error('stop here: the forecast call is not what this test is about');
  };
  try {
    await fetchWeather({ location: place, timezone: 'America/New_York' });
    assert.fail('the stubbed forecast call should have thrown');
  } catch (err) {
    // Only the stub's own error. Anything else — a typo, a missing import —
    // must not be swallowed: a bare catch here previously hid a ReferenceError
    // and made a working check look like a broken one.
    assert.match(err.message, /stop here/, `unexpected error: ${err.message}`);
  }
  globalThis.fetch = realFetch;
  console.warn = realWarn;

  assert.equal(warnings.length, 1, 'the mismatch should be reported exactly once');
  assert.match(warnings[0], /America\/Chicago/);
  assert.match(warnings[0], /America\/New_York/);
});

test('a location and a timezone that agree say nothing', async () => {
  const realFetch = globalThis.fetch;
  const realWarn = console.warn;
  const warnings = [];
  console.warn = (m) => warnings.push(m);
  const place = `Agreeville-${Date.now()}, ZZ`;
  globalThis.fetch = async (url) => {
    if (String(url).includes('geocoding-api')) {
      return { ok: true, json: async () => ({ results: [{
        name: 'Agreeville', admin1: 'New York', latitude: 40.7, longitude: -74,
        timezone: 'America/New_York'
      }] }) };
    }
    throw new Error('stop here');
  };
  try {
    await fetchWeather({ location: place, timezone: 'America/New_York' });
    assert.fail('the stubbed forecast call should have thrown');
  } catch (err) {
    // Only the stub's own error. Anything else — a typo, a missing import —
    // must not be swallowed: a bare catch here previously hid a ReferenceError
    // and made a working check look like a broken one.
    assert.match(err.message, /stop here/, `unexpected error: ${err.message}`);
  }
  globalThis.fetch = realFetch;
  console.warn = realWarn;

  assert.deepEqual(warnings, []);
});

test('geocoding sends the state, because the city alone picks the wrong place', async () => {
  const realFetch = globalThis.fetch;
  let asked = '';
  globalThis.fetch = async (url) => {
    asked = String(url);
    return { ok: true, json: async () => ({ results: [{
      name: 'Portland', admin1: 'Maine', latitude: 43.66, longitude: -70.25,
      timezone: 'America/New_York'
    }] }) };
  };
  try {
    const hit = await geocode(`Portland, ME ${Date.now()}`);
    assert.equal(hit.label, 'Portland, Maine');
  } finally {
    globalThis.fetch = realFetch;
  }
  // Checked against the live API: searching "Portland" alone returns Oregon,
  // "Springfield" returns Missouri rather than Illinois, and "Paris" returns
  // France rather than Texas. The state has to survive into the query.
  assert.match(decodeURIComponent(asked), /Portland, ME/,
    'the state was dropped from the geocoding query');
});

test('a refusal in the forecast body is reported in its own words', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).includes('geocoding-api')
    ? { ok: true, json: async () => ({ results: [{ name: 'X', admin1: 'Y', latitude: 1, longitude: 2, timezone: 'America/New_York' }] }) }
    // Open-Meteo answers 200 with an error object in some cases, which used to
    // reach shapeForecast and surface as a TypeError about `daily.time`.
    : { ok: true, json: async () => ({ error: true, reason: 'Daily API request limit exceeded.' }) };
  try {
    await assert.rejects(
      () => fetchWeather({ location: `Nowhere-${Date.now()}, ZZ`, timezone: 'America/New_York' }),
      /Daily API request limit exceeded/
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('a forecast missing its daily block fails clearly rather than throwing on undefined', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).includes('geocoding-api')
    ? { ok: true, json: async () => ({ results: [{ name: 'X', admin1: 'Y', latitude: 1, longitude: 2, timezone: 'America/New_York' }] }) }
    : { ok: true, json: async () => ({ current: {} }) };
  try {
    await assert.rejects(
      () => fetchWeather({ location: `Nowhere-${Date.now()}, ZZ`, timezone: 'America/New_York' }),
      /no forecast in the response/
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});
