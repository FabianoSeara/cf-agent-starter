/**
 * Weather lookup for the chat, using Open-Meteo (https://open-meteo.com).
 * Free and keyless for NON-COMMERCIAL use; data is CC BY 4.0, so keep the credit below visible.
 *
 * Safety notes:
 *  - Only two fixed web addresses are ever called. The user's text goes into a query string
 *    (URLSearchParams encodes it), never into the host or path, so it can't redirect the request.
 *  - Short timeout, validated response, and errors with plain messages (no internal details).
 *  - Results are cached at Cloudflare's edge for 10 minutes, which is kind to the free API.
 */

const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const TIMEOUT_MS = 6000;
const CACHE_SECONDS = 600;

export const WEATHER_CREDIT = "Weather data by Open-Meteo.com (CC BY 4.0)";

// WMO weather codes -> words (see open-meteo.com/en/docs)
const CODES: Record<number, string> = {
  0: "clear sky", 1: "mainly clear", 2: "partly cloudy", 3: "overcast",
  45: "fog", 48: "freezing fog",
  51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 56: "freezing drizzle", 57: "heavy freezing drizzle",
  61: "light rain", 63: "rain", 65: "heavy rain", 66: "freezing rain", 67: "heavy freezing rain",
  71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains",
  80: "light rain showers", 81: "rain showers", 82: "violent rain showers",
  85: "light snow showers", 86: "heavy snow showers",
  95: "thunderstorm", 96: "thunderstorm with hail", 99: "thunderstorm with heavy hail"
};
const describe = (code: unknown) => (typeof code === "number" && CODES[code]) || "unknown conditions";

export interface WeatherReport {
  place: string;
  otherMatches: string[];
  timezone: string;
  now: {
    time: string;
    conditions: string;
    temperatureC: number;
    feelsLikeC: number;
    humidityPercent: number;
    precipitationMm: number;
    windKmh: number;
  };
  nextDays: { date: string; conditions: string; minC: number; maxC: number; rainChancePercent: number | null }[];
  credit: string;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const round1 = (n: number) => Math.round(n * 10) / 10;

async function getJson(fetchImpl: Fetch, url: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: "application/json" },
      // Cloudflare-only option: cache the answer at the edge (ignored elsewhere).
      cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true }
    } as RequestInit);
  } catch {
    throw new Error("The weather service did not answer in time. Please try again in a moment.");
  }
  if (!res.ok) throw new Error("The weather service is unavailable right now. Please try again later.");
  try {
    return await res.json();
  } catch {
    throw new Error("The weather service sent an unreadable answer. Please try again later.");
  }
}

/** Looks up a place by name, then fetches its current weather and a 3-day forecast. */
export async function getWeather(cityInput: string, fetchImpl: Fetch = fetch as Fetch): Promise<WeatherReport> {
  const city = Array.from(String(cityInput ?? "").replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim())
    .slice(0, 80)
    .join("");
  if (city.length < 2) throw new Error("Please give a city name (at least 2 letters).");

  // 1) place name -> coordinates
  const geoUrl = `${GEOCODE_URL}?${new URLSearchParams({ name: city, count: "3", language: "en", format: "json" })}`;
  const geo = (await getJson(fetchImpl, geoUrl)) as { results?: unknown };
  const matches = Array.isArray(geo?.results) ? (geo.results as Record<string, unknown>[]) : [];
  const first = matches[0];
  if (!first || !isNum(first.latitude) || !isNum(first.longitude)) {
    throw new Error(`I couldn't find a place called "${city}". Try the city name plus the country, e.g. "Santos, Brazil".`);
  }
  const label = (m: Record<string, unknown>) =>
    [m.name, m.admin1, m.country].filter((x): x is string => typeof x === "string" && x.length > 0).join(", ");

  // 2) coordinates -> weather
  const forecastUrl = `${FORECAST_URL}?${new URLSearchParams({
    latitude: String(first.latitude),
    longitude: String(first.longitude),
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    forecast_days: "3",
    timezone: "auto"
  })}`;
  const w = (await getJson(fetchImpl, forecastUrl)) as {
    timezone?: unknown;
    current?: Record<string, unknown>;
    daily?: Record<string, unknown[]>;
  };
  const c = w?.current;
  const d = w?.daily;
  if (!c || !d || !isNum(c.temperature_2m) || !isNum(c.apparent_temperature) || !Array.isArray(d.time)) {
    throw new Error("The weather service sent incomplete data. Please try again later.");
  }

  const nextDays = d.time.slice(0, 3).map((date, i) => {
    const min = d.temperature_2m_min?.[i];
    const max = d.temperature_2m_max?.[i];
    const rain = d.precipitation_probability_max?.[i];
    return {
      date: String(date),
      conditions: describe(d.weather_code?.[i]),
      minC: isNum(min) ? round1(min) : NaN,
      maxC: isNum(max) ? round1(max) : NaN,
      rainChancePercent: isNum(rain) ? Math.round(rain) : null
    };
  });

  return {
    place: label(first),
    otherMatches: matches.slice(1).map(label).filter(Boolean),
    timezone: typeof w.timezone === "string" ? w.timezone : "unknown",
    now: {
      time: String(c.time ?? ""),
      conditions: describe(c.weather_code),
      temperatureC: round1(c.temperature_2m),
      feelsLikeC: round1(c.apparent_temperature),
      humidityPercent: isNum(c.relative_humidity_2m) ? Math.round(c.relative_humidity_2m) : NaN,
      precipitationMm: isNum(c.precipitation) ? round1(c.precipitation) : 0,
      windKmh: isNum(c.wind_speed_10m) ? Math.round(c.wind_speed_10m) : NaN
    },
    nextDays,
    credit: WEATHER_CREDIT
  };
}
