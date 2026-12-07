/* POST /site  { url }   Authorization: Bearer <Firebase ID token>
   Reads a company's public website and returns what Lumen needs to tailor a workspace to the business
   (the browser can't fetch other sites itself). Only the page's own words and tags are returned; the business type is
   worked out in the app (js/business.js). Public http(s) pages only, small and quick: 8 s, 1.5 MB, a few redirects. */

const MAX_BYTES = 1_500_000, TIMEOUT_MS = 8000;
const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal|\d+\.\d+\.\d+\.\d+|\[[0-9a-f:]+\])$/i;
const hits = new Map(); // uid -> timestamps (20 per 10 minutes)

const decode = s => String(s || "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
const clip = (s, n) => decode(s).replace(/\s+/g, " ").trim().slice(0, n);

function normalise(raw) {
  let s = String(raw || "").trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = "https://" + s;
  let u; try { u = new URL(s); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || PRIVATE_HOST.test(u.hostname) || !u.hostname.includes(".")) return null;
  u.hash = "";
  return u;
}
function meta(html, key) {
  const re = new RegExp(`<meta[^>]+(?:name|property)\\s*=\\s*["']${key}["'][^>]*>`, "i"), m = html.match(re);
  if (!m) return "";
  const c = m[0].match(/content\s*=\s*["']([^"']*)["']/i);
  return c ? c[1] : "";
}
function icons(html, base) {
  const out = [];
  for (const m of html.matchAll(/<link[^>]+rel\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    const rel = m[1].toLowerCase(); if (!/icon/.test(rel)) continue;
    const href = (m[0].match(/href\s*=\s*["']([^"']+)["']/i) || [])[1]; if (!href) continue;
    const size = +((m[0].match(/sizes\s*=\s*["'](\d+)x\d+["']/i) || [])[1] || (/apple-touch/.test(rel) ? 180 : 32));
    try { out.push({ url: new URL(decode(href), base).href, size, apple: /apple-touch/.test(rel), svg: /\.svg(\?|$)/i.test(href) }); } catch {}
  }
  return out.sort((a, b) => (b.apple - a.apple) || (b.size - a.size));
}

export async function handleSite(req, env, user, json) {
  const now = Date.now(), list = (hits.get(user.sub) || []).filter(t => now - t < 600000);
  if (list.length >= 20) return json(429, { error: "slow_down", message: "Too many website checks. Wait a few minutes." });
  list.push(now); hits.set(user.sub, list);
  let body; try { body = await req.json(); } catch { return json(400, { error: "bad_json" }); }
  const u = normalise(body?.url);
  if (!u) return json(400, { error: "bad_url", message: "That doesn't look like a website address." });

  let res, html = "";
  try {
    res = await fetch(u.href, { redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; LumenSetup/1.0; +https://lumenspaceapp.github.io)", Accept: "text/html,application/xhtml+xml" } });
  } catch (e) { return json(502, { error: "unreachable", message: "Couldn't open that website. Check the address and try again." }); }
  if (!res.ok) return json(502, { error: "unreachable", message: res.status === 403 || res.status === 429 || res.status === 503
    ? "That website doesn't allow automatic visits. Pick your type of business below instead." : `The website answered with an error (${res.status}).` });
  const type = res.headers.get("content-type") || "";
  if (!/html|xml|text/i.test(type)) return json(422, { error: "not_html", message: "That address isn't a web page." });
  // read at most MAX_BYTES
  const reader = res.body.getReader(), dec = new TextDecoder(); let size = 0;
  while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; html += dec.decode(value, { stream: true }); if (size > MAX_BYTES) { reader.cancel(); break; } }

  const final = new URL(res.url || u.href);
  const title = clip((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1], 200);
  const text = clip(html.replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "), 12000);
  const headings = [...html.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)].map(m => clip(m[1].replace(/<[^>]+>/g, " "), 140)).filter(Boolean).slice(0, 30);
  const nav = [...html.matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)].map(m => clip(m[1].replace(/<[^>]+>/g, " "), 40)).filter(s => s && s.length < 40).slice(0, 120);
  const ldTypes = [...html.matchAll(/"@type"\s*:\s*"([A-Za-z]+)"/g)].map(m => m[1]).slice(0, 30);
  const ic = icons(html, final);
  const og = meta(html, "og:image");
  return json(200, {
    url: final.href, host: final.hostname.replace(/^www\./, ""),
    title, siteName: clip(meta(html, "og:site_name") || meta(html, "application-name"), 120),
    description: clip(meta(html, "description") || meta(html, "og:description") || meta(html, "twitter:description"), 600),
    keywords: clip(meta(html, "keywords"), 400),
    themeColor: (meta(html, "theme-color").match(/^#[0-9a-f]{3,8}$/i) || [""])[0],
    icon: ic[0]?.url || "", image: og ? (() => { try { return new URL(decode(og), final).href; } catch { return ""; } })() : "",
    headings, nav, ldTypes, text,
    signals: {
      // a real online shop, not a page that talks about shops
      cart: /add[\s-]to[\s-]cart|cdn\.shopify\.com|Shopify\.theme|woocommerce-cart|wc-add-to-cart|data-add-to-cart|product-form__cart/i.test(html),
      prices: (html.match(/(₹|\$|€|£|Rs\.?)\s?\d/g) || []).length,
      booking: /book (now|an? (appointment|table|session|demo|call))|appointment|reservation|reserve a table|schedule a (call|visit)/i.test(text),
    },
  });
}
