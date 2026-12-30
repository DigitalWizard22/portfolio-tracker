// GET /api/trends?r=1D|1W|1Y&t=US:NVDA -> { "US:NVDA": { name, t:[times], points:[closes], ... } }
// US history comes from Twelve Data (set the TWELVEDATA_KEY env var). PH, or no key, falls back to Yahoo.
const UA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36" };
const RANGES = { // extra history is fetched so there is a close from before the range starts
  "1D": { td: ["5min", 160], yahoo: ["5d", "5m"] },
  "1W": { td: ["30min", 80], yahoo: ["1mo", "30m"] },
  "1Y": { td: ["1day", 270], yahoo: ["2y", "1d"] },
};

async function twelve(t, r, key) {
  const [interval, size] = RANGES[r].td;
  const res = await fetch(`https://api.twelvedata.com/time_series?symbol=${t}&interval=${interval}&outputsize=${size}&order=ASC`, { headers: { Authorization: "apikey " + key }, signal: AbortSignal.timeout(8000) });
  const j = await res.json();
  if (!j.values) throw new Error(j.message || "HTTP " + res.status);
  const v = j.values, out = { t: v.map(x => x.datetime), points: v.map(x => Number(x.close)) };
  if (r === "1Y") {
    const last = v[v.length - 1], year = v.slice(-252);
    Object.assign(out, { dayHigh: Number(last.high), dayLow: Number(last.low), volume: Number(last.volume) || undefined,
      yearHigh: Math.max(...year.map(x => Number(x.high))), yearLow: Math.min(...year.map(x => Number(x.low))) });
  }
  return out;
}
async function yahoo(mkt, t, r) {
  const sym = mkt === "US" ? t : t + ".PS", [range, interval] = RANGES[r].yahoo;
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${sym}?interval=${interval}&range=${range}`, { headers: UA, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const d = (await res.json()).chart.result[0], close = d.indicators.quote[0].close || [], out = { t: [], points: [] };
  close.forEach((c, i) => { if (c > 0) { out.points.push(c); out.t.push(new Date((d.timestamp[i] + (d.meta.gmtoffset || 0)) * 1000).toISOString()); } });
  return out;
}
async function companyName(mkt, t) { // from the page title on stockanalysis
  const url = mkt === "US" ? `https://stockanalysis.com/stocks/${t.toLowerCase()}/` : `https://stockanalysis.com/quote/pse/${t}/`;
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return undefined;
  const m = (await r.text()).match(/<title>\s*([^<]+?)\s*\((?:PSE:)?[A-Z0-9.\-]+\)/);
  return m ? m[1].replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'") : undefined;
}

module.exports = async (req, res) => {
  const tokens = String(req.query.t || "").split(",").filter(x => /^(PH|US):[A-Za-z0-9.\-]{1,10}$/.test(x)).slice(0, 8);
  const r = RANGES[req.query.r] ? req.query.r : "1Y", key = process.env.TWELVEDATA_KEY, out = {};
  await Promise.all(tokens.map(async tok => {
    const [mkt, raw] = tok.split(":"), t = raw.toUpperCase();
    const [data, name] = await Promise.all([
      (mkt === "US" && key ? twelve(t, r, key) : yahoo(mkt, t, r)).catch(e => ({ error: e.message })),
      companyName(mkt, t).catch(() => undefined),
    ]);
    out[tok] = { ...data, name };
  }));
  const failed = Object.values(out).some(x => x.error);
  res.setHeader("Cache-Control", failed ? "no-store" : `s-maxage=${r === "1Y" ? 3600 : 300}, stale-while-revalidate=600`);
  res.status(200).json(out);
};