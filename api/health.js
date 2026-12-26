const { getSupabaseConfig, fetchPlannerRow } = require("./_supabase");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const cfg = getSupabaseConfig();

  if (!cfg) {
    res.status(200).json({
      ok: false,
      backend: "supabase",
      configured: false,
      message: "SUPABASE_URL 및 SUPABASE_SERVICE_ROLE_KEY 환경변수가 필요합니다."
    });
    return;
  }

  try {
    const row = await fetchPlannerRow(true);
    res.status(200).json({
      ok: true,
      backend: "supabase",
      configured: true,
      hasData: Boolean(row),
      updatedAt: row ? row.updated_at : null,
      serverTime: new Date().toISOString()
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      backend: "supabase",
      configured: true,
      error: err.message
    });
  }
};
