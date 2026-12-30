// GET /api/trends?t=US:NVDA,PH:RCR -> { "US:NVDA": { name, points:[closes over 1 month] } }
const UA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36" };

async function one(mkt, t) {
  const sym = mkt === "US" ? t : t + ".PS";
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${sym}?interval=1d&range=1mo`, { headers: UA, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const d = (await r.json()).chart.result[0];
  const points = (d.indicators.quote[0].close || []).filter(v => v > 0);
  return { name: d.meta.longName || d.meta.shortName, points };
}

module.exports = async (req, res) => {
  const tokens = String(req.query.t || "").split(",").filter(x => /^(PH|US):[A-Za-z0-9.\-]{1,10}$/.test(x)).slice(0, 25);
  const out = {};
  await Promise.all(tokens.map(async tok => {
    const [mkt, t] = tok.split(":");
    try { out[tok] = await one(mkt, t.toUpperCase()); }
    catch (e) { out[tok] = { error: e.message }; }
  }));
  res.setHeader("Cache-Control", "s-maxage=900, stale-while-revalidate=3600");
  res.status(200).json(out);
};