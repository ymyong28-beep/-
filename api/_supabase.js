const TABLE_NAME = "planner_state";

function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    "";
  const rowId = process.env.PLANNER_ROW_ID || "default";
  if (!url || !key) {
    return null;
  }
  return { url, key, rowId };
}

function buildHeaders(cfg, extra = {}) {
  return {
    apikey: cfg.key,
    Authorization: `Bearer ${cfg.key}`,
    "Content-Type": "application/json",
    "x-planner-row-id": cfg.rowId,
    ...extra
  };
}

async function fetchPlannerRow(metaOnly = false) {
  const cfg = getSupabaseConfig();
  if (!cfg) {
    throw new Error("SUPABASE_NOT_CONFIGURED");
  }
  const selectFields = metaOnly ? "id,updated_at" : "id,state,updated_at";
  const endpoint = `${cfg.url}/rest/v1/${TABLE_NAME}?id=eq.${encodeURIComponent(cfg.rowId)}&select=${selectFields}&limit=1`;

  const res = await fetch(endpoint, {
    method: "GET",
    headers: buildHeaders(cfg)
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`SUPABASE_GET_FAILED (${res.status}): ${detail}`);
  }

  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length === 0) {
    return null;
  }
  return rows[0];
}

async function upsertPlannerRow(state) {
  const cfg = getSupabaseConfig();
  if (!cfg) {
    throw new Error("SUPABASE_NOT_CONFIGURED");
  }
  const now = new Date().toISOString();
  const endpoint = `${cfg.url}/rest/v1/${TABLE_NAME}?on_conflict=id`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: buildHeaders(cfg, {
      Prefer: "resolution=merge-duplicates,return=representation"
    }),
    body: JSON.stringify([
      {
        id: cfg.rowId,
        state,
        updated_at: now
      }
    ])
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`SUPABASE_UPSERT_FAILED (${res.status}): ${detail}`);
  }

  const rows = await res.json();
  const saved = Array.isArray(rows) && rows[0] ? rows[0] : { updated_at: now };
  return {
    updatedAt: saved.updated_at || now
  };
}

module.exports = {
  getSupabaseConfig,
  fetchPlannerRow,
  upsertPlannerRow
};
