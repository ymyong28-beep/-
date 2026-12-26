const { getSupabaseConfig, fetchPlannerRow, upsertPlannerRow } = require("./_supabase");

async function parseBody(req) {
  if (req.body && typeof req.body === "object") {
    return req.body;
  }
  if (typeof req.body === "string") {
    return req.body ? JSON.parse(req.body) : {};
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  if (!getSupabaseConfig()) {
    res.status(503).json({
      ok: false,
      error: "SUPABASE_NOT_CONFIGURED",
      message: "Vercel 환경변수(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)가 설정되지 않았습니다."
    });
    return;
  }

  try {
    if (req.method === "GET") {
      const metaOnly = req.query && (req.query.meta === "1" || req.query.meta === "true");
      const row = await fetchPlannerRow(metaOnly);

      if (!row) {
        res.status(200).json({
          exists: false,
          updatedAt: null,
          ...(metaOnly ? {} : { state: null })
        });
        return;
      }

      if (metaOnly) {
        res.status(200).json({
          exists: true,
          updatedAt: row.updated_at
        });
        return;
      }

      res.status(200).json({
        exists: true,
        updatedAt: row.updated_at,
        state: row.state
      });
      return;
    }

    if (req.method === "PUT" || req.method === "POST") {
      const body = await parseBody(req);
      const nextState = body && body.state ? body.state : body;
      if (!nextState || !Array.isArray(nextState.items) || !nextState.startDate) {
        res.status(400).json({ ok: false, error: "Invalid state payload" });
        return;
      }

      const saved = await upsertPlannerRow(nextState);
      res.status(200).json({
        ok: true,
        updatedAt: saved.updatedAt
      });
      return;
    }

    res.setHeader("Allow", "GET, PUT, POST, OPTIONS");
    res.status(405).json({ ok: false, error: "Method not allowed" });
  } catch (err) {
    console.error("[/api/state] Error:", err.message);
    res.status(500).json({
      ok: false,
      error: "SERVER_ERROR",
      detail: err.message
    });
  }
};
