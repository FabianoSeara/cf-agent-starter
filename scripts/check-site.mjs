// Checks a DEPLOYED site: HTTPS, certificate, redirects, security headers, compression,
// caching, speed, and secure WebSockets.
//
//   node scripts/check-site.mjs https://cf-agent-starter.YOUR-NAME.workers.dev
//
// FAIL = fix it. WARN = worth a look. Nothing here changes anything on the site.
import https from "node:https";
import http from "node:http";
import tls from "node:tls";

const input = process.argv[2];
if (!input) {
  console.error("Usage: node scripts/check-site.mjs https://your-site.workers.dev");
  process.exit(2);
}
const url = new URL(input);
const secure = url.protocol === "https:";
let fails = 0;
const ok = (c, l, x = "") => { console.log(`${c ? "PASS" : "FAIL"}  ${l}${x ? `  (${x})` : ""}`); if (!c) fails++; };
const warn = (l, x = "") => console.log(`WARN  ${l}${x ? `  (${x})` : ""}`);
const info = (l) => console.log(`INFO  ${l}`);
const head = (title) => console.log(`\n=== ${title} ===`);

async function get(path, headers = {}, init = {}) {
  const r = await fetch(new URL(path, url), { headers, redirect: "manual", ...init });
  return r;
}

/* ---------- HTTPS & certificate ---------- */
head("HTTPS and certificate");
ok(secure, "address uses https://");
if (secure) {
  const cert = await new Promise((resolve) => {
    const s = tls.connect({ host: url.hostname, port: Number(url.port) || 443, servername: url.hostname, rejectUnauthorized: false }, () => {
      resolve({ c: s.getPeerCertificate(), proto: s.getProtocol(), authorized: s.authorized, err: s.authorizationError });
      s.end();
    });
    s.on("error", (e) => resolve({ error: e.message }));
  });
  if (cert.error) ok(false, "TLS connection works", cert.error);
  else {
    ok(cert.authorized, "certificate is trusted and matches the domain", cert.err || "");
    ok(["TLSv1.2", "TLSv1.3"].includes(cert.proto), "modern TLS version", cert.proto);
    const days = Math.round((new Date(cert.c.valid_to) - Date.now()) / 86_400_000);
    ok(days > 14, "certificate is not about to expire", `${days} days left, issuer: ${cert.c.issuer?.O ?? "?"}`);
  }
  // Plain http must send people to https
  const plain = new URL(url); plain.protocol = "http:"; plain.port = "";
  try {
    const r = await fetch(plain, { redirect: "manual" });
    const loc = r.headers.get("location") ?? "";
    ok([301, 302, 307, 308].includes(r.status) && loc.startsWith("https://"), "http:// redirects to https://", `HTTP ${r.status} -> ${loc || "no redirect"}`);
  } catch (e) {
    warn("could not test the http:// redirect", e.cause?.code ?? e.message);
  }
}

/* ---------- the page and its headers ---------- */
head("Page and security headers");
const page = await get("/", { "Accept-Encoding": "br, gzip" });
const h = (n) => page.headers.get(n);
ok(page.status === 200, "home page loads", `HTTP ${page.status}`);
ok(/text\/html/.test(h("content-type") ?? ""), "served as HTML");
ok(!!h("content-security-policy") && !/unsafe-(inline|eval)/.test(h("content-security-policy")), "Content-Security-Policy present, no unsafe-inline / unsafe-eval");
ok(h("x-content-type-options") === "nosniff", "X-Content-Type-Options: nosniff");
ok(!!h("x-frame-options") || /frame-ancestors/.test(h("content-security-policy") ?? ""), "clickjacking protection (X-Frame-Options / frame-ancestors)");
ok(!!h("referrer-policy"), "Referrer-Policy set", h("referrer-policy") ?? "");
ok(!!h("permissions-policy"), "Permissions-Policy set");
if (secure) {
  if (h("strict-transport-security")) ok(true, "HSTS enabled", h("strict-transport-security"));
  else warn("no Strict-Transport-Security header", "Cloudflare dashboard > SSL/TLS > Edge Certificates > HSTS, for a custom domain");
}
for (const leak of ["server", "x-powered-by"]) {
  if (h(leak) && h(leak) !== "cloudflare") warn(`header "${leak}" reveals software`, h(leak));
}
const html = await page.text();
const mixed = [...html.matchAll(/(?:src|href)="(http:\/\/[^"]+)"/g)].map((m) => m[1]);
ok(!secure || mixed.length === 0, "no insecure http:// resources inside the page (no mixed content)", mixed.join(", "));

/* ---------- assets: compression, caching, speed ---------- */
head("Speed: compression, caching, response time");
const js = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
if (js) {
  const a = await get(js, { "Accept-Encoding": "br, gzip" });
  const enc = a.headers.get("content-encoding");
  const bytes = (await a.arrayBuffer()).byteLength;
  ok(["br", "gzip", "zstd"].includes(enc), "JavaScript is compressed", `${enc ?? "none"}; ${(bytes / 1024).toFixed(0)} KB over the wire`);
  ok(/immutable/.test(a.headers.get("cache-control") ?? ""), "hashed assets are cached for a long time", a.headers.get("cache-control") ?? "none");
  if (!/h3|h2/.test(a.headers.get("alt-svc") ?? "") && secure) info("HTTP/3 not advertised (alt-svc); HTTP/2 is likely still used");
} else warn("could not find the JavaScript file in the page");
const times = [];
for (let i = 0; i < 5; i++) { const t = performance.now(); const r = await get("/"); await r.arrayBuffer(); times.push(performance.now() - t); }
times.sort((x, y) => x - y);
(times[2] < 800 ? ok : (l, x) => warn(l, x))(true && times[2] < 800, "home page responds quickly", `median ${Math.round(times[2])} ms from this computer`);

/* ---------- robots & 404 ---------- */
head("Crawlers and errors");
const robots = await get("/robots.txt");
ok(robots.status === 200 && /User-agent/i.test(await robots.text()), "robots.txt exists");
const bad = await get("/agents/demo-agent/x");
ok(bad.status === 400, "invalid agent name is refused", `HTTP ${bad.status}`);

/* ---------- secure WebSocket + origin rule ---------- */
head("Secure WebSocket (wss://)");
const lib = secure ? https : http;
const handshake = (origin) => new Promise((resolve) => {
  const req = lib.request({
    host: url.hostname, port: url.port || (secure ? 443 : 80), path: `/agents/demo-agent/check-${Date.now().toString(36)}`,
    headers: { Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": Buffer.from("0123456789abcdef").toString("base64"), ...(origin ? { Origin: origin } : {}) }
  });
  req.on("upgrade", (res, socket) => { socket.destroy(); resolve(res.statusCode); });
  req.on("response", (res) => { res.resume(); resolve(res.statusCode); });
  req.on("error", () => resolve(0));
  req.setTimeout(10000, () => { req.destroy(); resolve(0); });
  req.end();
});
ok((await handshake(url.origin)) === 101, `${secure ? "wss" : "ws"} connection from this site's own page works`);
ok((await handshake("https://evil.example")) === 403, "connection from another website is refused (403)");

console.log(fails ? `\n${fails} check(s) FAILED` : "\nAll checks passed");
process.exit(fails ? 1 : 0);
