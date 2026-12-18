// Tests src/weather.ts against a FAKE network (no internet needed).
//   node scripts/weather-test.mjs      (Node 22.18+ runs the .ts import directly)
import { getWeather, WEATHER_CREDIT } from "../src/weather.ts";

let failed = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  (" + extra + ")" : ""}`);
  if (!ok) failed++;
};
const rejectsWith = async (p) => { try { await p; return null; } catch (e) { return e instanceof Error ? e.message : String(e); } };

const GEO = {
  results: [
    { name: "Navegantes", admin1: "Santa Catarina", country: "Brazil", latitude: -26.89, longitude: -48.65 },
    { name: "Navegantes", admin1: "Rio Grande do Sul", country: "Brazil", latitude: -29.9, longitude: -51.1 }
  ]
};
const FORECAST = {
  timezone: "America/Sao_Paulo",
  current: { time: "2026-12-10T19:00", temperature_2m: 24.46, apparent_temperature: 26.04, relative_humidity_2m: 81.4, precipitation: 0, weather_code: 3, wind_speed_10m: 12.6 },
  daily: {
    time: ["2026-12-10", "2026-12-11", "2026-12-12"],
    weather_code: [3, 63, 999],
    temperature_2m_max: [28.14, 25, 30],
    temperature_2m_min: [20.5, 19.04, 21],
    precipitation_probability_max: [10, 85, null]
  }
};

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

/** A fake fetch that records every call and answers from `handlers`. */
function fakeNetwork({ geo = json(GEO), forecast = json(FORECAST), fail = false } = {}) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: new URL(url), init });
    if (fail) throw new Error("network down: secret-internal-detail");
    const u = new URL(url);
    if (u.hostname === "geocoding-api.open-meteo.com") return typeof geo === "function" ? geo() : geo;
    if (u.hostname === "api.open-meteo.com") return typeof forecast === "function" ? forecast() : forecast;
    throw new Error("UNEXPECTED HOST " + u.hostname);
  };
  return { fn, calls };
}

// 1. Happy path
{
  const net = fakeNetwork();
  const r = await getWeather("Navegantes, Brazil", net.fn);
  check("returns the matched place with region and country", r.place === "Navegantes, Santa Catarina, Brazil", r.place);
  check("lists other possible matches", r.otherMatches.length === 1 && r.otherMatches[0].includes("Rio Grande do Sul"));
  check("rounds temperatures to 1 decimal", r.now.temperatureC === 24.5 && r.now.feelsLikeC === 26 && r.now.humidityPercent === 81 && r.now.windKmh === 13);
  check("translates the weather code (3 = overcast)", r.now.conditions === "overcast");
  check("gives a 3-day forecast with rain chance", r.nextDays.length === 3 && r.nextDays[1].conditions === "rain" && r.nextDays[1].rainChancePercent === 85);
  check("unknown weather code and missing rain chance are handled", r.nextDays[2].conditions === "unknown conditions" && r.nextDays[2].rainChancePercent === null);
  check("includes the Open-Meteo credit (license requirement)", r.credit === WEATHER_CREDIT && /Open-Meteo/.test(r.credit));
  check("makes exactly 2 requests, only to the 2 fixed hosts", net.calls.length === 2 && net.calls.every((c) => ["geocoding-api.open-meteo.com", "api.open-meteo.com"].includes(c.url.hostname) && c.url.protocol === "https:"));
  const f = net.calls[1].url.searchParams;
  check("forecast asks for Celsius-default, 3 days, auto timezone, the right coordinates", f.get("forecast_days") === "3" && f.get("timezone") === "auto" && f.get("latitude") === "-26.89" && f.get("longitude") === "-48.65");
  check("requests have a timeout signal", net.calls.every((c) => c.init?.signal instanceof AbortSignal));
  check("requests ask Cloudflare to cache for 10 minutes", net.calls.every((c) => c.init?.cf?.cacheTtl === 600));
}

// 2. Hostile city names can't change where the request goes
for (const evil of ["Berlin&count=100&format=protobuf", "../../etc/passwd", "evil.com/x?y=", "https://evil.example/steal", "a@evil.example", "Berlin#fragment", "x\r\nHost: evil.example"]) {
  const net = fakeNetwork();
  await getWeather(evil, net.fn).catch(() => {});
  const g = net.calls[0]?.url;
  const cleaned = evil.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim();
  check(`hostile name ${JSON.stringify(evil.slice(0, 32))} stays inside the "name" parameter`,
    g && g.hostname === "geocoding-api.open-meteo.com" && g.pathname === "/v1/search" && g.searchParams.get("count") === "3" && g.searchParams.get("format") === "json" && g.searchParams.get("name") === cleaned && !g.hash);
}

// 3. Input cleaning
{
  const net = fakeNetwork();
  await getWeather("S\u0000a\u0007o\n  Paulo", net.fn);
  check("control characters are stripped", net.calls[0].url.searchParams.get("name") === "S a o Paulo");
}
{
  const net = fakeNetwork();
  await getWeather("é".repeat(5000), net.fn);
  check("a 5000-character name is cut to 80 characters", Array.from(net.calls[0].url.searchParams.get("name")).length === 80);
}
for (const bad of ["", " ", "a", null, undefined]) {
  const net = fakeNetwork();
  const err = await rejectsWith(getWeather(bad, net.fn));
  check(`too-short name ${JSON.stringify(bad)} is refused without any network call`, err !== null && net.calls.length === 0);
}

// 4. Place not found
for (const [label, geo] of [["no results key", json({})], ["empty results", json({ results: [] })], ["results is not a list", json({ results: "x" })], ["coordinates are not numbers", json({ results: [{ name: "X", latitude: "abc", longitude: null }] })], ["coordinates are Infinity-like", json({ results: [{ name: "X", latitude: 1e999, longitude: 0 }] })]]) {
  const net = fakeNetwork({ geo });
  const err = await rejectsWith(getWeather("Nowhereville", net.fn));
  check(`not found (${label}) gives a helpful message`, err?.includes("couldn't find a place") && net.calls.length === 1, err?.slice(0, 40));
}

// 5. Service problems give plain messages and leak nothing
{
  const net = fakeNetwork({ fail: true });
  const err = await rejectsWith(getWeather("Santos", net.fn));
  check("network failure -> friendly timeout message, no internal details", err?.includes("did not answer in time") && !/secret-internal-detail|http/i.test(err), err);
}
{
  const err = await rejectsWith(getWeather("Santos", fakeNetwork({ geo: json({ error: true, reason: "Rate limit" }, 429) }).fn));
  check("HTTP 429 from geocoding -> 'unavailable' message", err?.includes("unavailable"), err);
}
{
  const err = await rejectsWith(getWeather("Santos", fakeNetwork({ forecast: json({}, 500) }).fn));
  check("HTTP 500 from forecast -> 'unavailable' message", err?.includes("unavailable"), err);
}
{
  const bad = () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected token <"); } });
  const err = await rejectsWith(getWeather("Santos", fakeNetwork({ forecast: bad }).fn));
  check("HTML/garbage instead of JSON -> 'unreadable' message", err?.includes("unreadable") && !err.includes("Unexpected token"), err);
}
for (const [label, forecast] of [["no current block", json({ daily: FORECAST.daily })], ["no daily block", json({ current: FORECAST.current })], ["temperature is a string", json({ ...FORECAST, current: { ...FORECAST.current, temperature_2m: "hot" } })], ["empty object", json({})], ["null", json(null)]]) {
  const err = await rejectsWith(getWeather("Santos", fakeNetwork({ forecast }).fn));
  check(`incomplete forecast (${label}) is rejected cleanly`, err?.includes("incomplete"), err?.slice(0, 40));
}

console.log(failed ? `\n${failed} FAILED` : "\nAll weather tests passed");
process.exit(failed ? 1 : 0);
