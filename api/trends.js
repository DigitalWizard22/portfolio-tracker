// GET /api/trends?r=1M&t=US:NVDA,PH:RCR -> { "US:NVDA": { name, points:[closes], base: close before the range } }
const UA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36" };

const RANGES = { "1D": ["1d", "5m"], "1W": ["5d", "30m"], "1M": ["1mo", "1d"], "3M": ["3mo", "1d"], "6M": ["6mo", "1d"], "YTD": ["ytd", "1d"], "1Y": ["1y", "1d"] };
async function one(mkt, t, [range, interval]) {
  const sym = mkt === "US" ? t : t + ".PS";
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${sym}?interval=${interval}&range=${range}`, { headers: UA, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const d = (await r.json()).chart.result[0];
  const points = (d.indicators.quote[0].close || []).filter(v => v > 0);
  const m = d.meta;
  return { name: m.longName || m.shortName, points, base: m.chartPreviousClose, dayHigh: m.regularMarketDayHigh, dayLow: m.regularMarketDayLow, yearHigh: m.fiftyTwoWeekHigh, yearLow: m.fiftyTwoWeekLow, volume: m.regularMarketVolume };
}

// Backup for the company name only, from the page title on stockanalysis (the price function already uses that site).
async function backupName(mkt, t) {
  const url = mkt === "US" ? `https://stockanalysis.com/stocks/${t.toLowerCase()}/` : `https://stockanalysis.com/quote/pse/${t}/`;
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return undefined;
  const m = (await r.text()).match(/<title>\s*([^<]+?)\s*\((?:PSE:)?[A-Z0-9.\-]+\)/);
  return m ? m[1].replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'") : undefined;
}

module.exports = async (req, res) => {
  const tokens = String(req.query.t || "").split(",").filter(x => /^(PH|US):[A-Za-z0-9.\-]{1,10}$/.test(x)).slice(0, 25);
  const out = {}, range = RANGES[req.query.r] || RANGES["1M"];
  await Promise.all(tokens.map(async tok => {
    const [mkt, t] = tok.split(":");
    try { out[tok] = await one(mkt, t.toUpperCase(), range); }
    catch (e) { out[tok] = { error: e.message }; }
    if (!out[tok].name) out[tok].name = await backupName(mkt, t.toUpperCase()).catch(() => undefined);
  }));
  res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
  res.status(200).json(out);
};