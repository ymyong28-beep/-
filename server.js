const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, "data");
const DATA_FILE = path.join(DATA_DIR, "planner-data.json");
const BACKUP_FILE = path.join(DATA_DIR, "planner-data.backup.json");
const INDEX_FILE = path.join(ROOT_DIR, "index.html");
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2MB

// Ensure data directory exists
fs.mkdirSync(DATA_DIR, { recursive: true });

// Active SSE clients: Set<{ res, clientId }>
const sseClients = new Set();

function readStoredRecord() {
  try {
    if (!fs.existsSync(DATA_FILE)) return null;
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.state || !Array.isArray(parsed.state.items)) {
      return null;
    }
    return parsed;
  } catch (err) {
    console.error("[Server] Failed to read data file:", err.message);
    return null;
  }
}

function writeStoredRecord(state) {
  const record = {
    updatedAt: new Date().toISOString(),
    state
  };
  const json = JSON.stringify(record, null, 2);
  const tmpFile = `${DATA_FILE}.tmp`;

  if (fs.existsSync(DATA_FILE)) {
    try {
      fs.copyFileSync(DATA_FILE, BACKUP_FILE);
    } catch (err) {
      console.warn("[Server] Backup copy skipped:", err.message);
    }
  }

  fs.writeFileSync(tmpFile, json, "utf8");
  fs.renameSync(tmpFile, DATA_FILE);
  return record;
}

function broadcastUpdate(updatedAt, sourceClientId) {
  const payload = `event: update\ndata: ${JSON.stringify({ updatedAt, sourceClientId })}\n\n`;
  for (const client of sseClients) {
    if (sourceClientId && client.clientId === sourceClientId) continue;
    try {
      client.res.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(payload);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("BODY_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });
    req.on("error", reject);
  });
}

function getLocalNetworkUrls(port) {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === "IPv4" && !net.internal) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  return urls;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = url.pathname;

  // Health check
  if (req.method === "GET" && pathname === "/api/health") {
    const existing = readStoredRecord();
    return sendJson(res, 200, {
      ok: true,
      backend: "local",
      sse: true,
      serverTime: new Date().toISOString(),
      hasData: Boolean(existing),
      updatedAt: existing ? existing.updatedAt : null
    });
  }

  // Get saved planner state
  if (req.method === "GET" && pathname === "/api/state") {
    const metaOnly = url.searchParams.get("meta") === "1" || url.searchParams.get("meta") === "true";
    const record = readStoredRecord();
    if (!record) {
      return sendJson(res, 200, {
        exists: false,
        updatedAt: null,
        ...(metaOnly ? {} : { state: null })
      });
    }
    if (metaOnly) {
      return sendJson(res, 200, {
        exists: true,
        updatedAt: record.updatedAt
      });
    }
    return sendJson(res, 200, {
      exists: true,
      updatedAt: record.updatedAt,
      state: record.state
    });
  }

  // Save planner state
  if ((req.method === "PUT" || req.method === "POST") && pathname === "/api/state") {
    try {
      const body = await readJsonBody(req);
      const nextState = body && body.state ? body.state : body;
      if (!nextState || !Array.isArray(nextState.items) || !nextState.startDate) {
        return sendJson(res, 400, { ok: false, error: "Invalid state payload" });
      }
      const record = writeStoredRecord(nextState);
      const clientId = req.headers["x-client-id"] || url.searchParams.get("clientId") || "";
      broadcastUpdate(record.updatedAt, String(clientId));
      return sendJson(res, 200, { ok: true, updatedAt: record.updatedAt });
    } catch (err) {
      if (err.message === "BODY_TOO_LARGE") {
        return sendJson(res, 413, { ok: false, error: "Payload too large" });
      }
      return sendJson(res, 400, { ok: false, error: "Invalid JSON body" });
    }
  }

  // Server-Sent Events for multi-device realtime sync
  if (req.method === "GET" && pathname === "/api/events") {
    const clientId = url.searchParams.get("clientId") || "";
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive"
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

    const client = { res, clientId };
    sseClients.add(client);

    const heartbeat = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(client);
      }
    }, 25000);

    req.on("close", () => {
      clearInterval(heartbeat);
      sseClients.delete(client);
    });
    return;
  }

  // Serve index.html
  if (req.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
    try {
      const html = fs.readFileSync(INDEX_FILE, "utf8");
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache"
      });
      res.end(html);
      return;
    } catch (err) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("index.html 파일을 읽을 수 없습니다.");
      return;
    }
  }

  res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ ok: false, error: "Not found" }));
});

server.listen(PORT, HOST, () => {
  console.log("");
  console.log("====================================================");
  console.log("  중1-1 수학 학습 플래너 서버가 실행되었습니다.");
  console.log("====================================================");
  console.log(`  PC 접속 주소      : http://localhost:${PORT}`);
  const lanUrls = getLocalNetworkUrls(PORT);
  if (lanUrls.length > 0) {
    lanUrls.forEach((u) => {
      console.log(`  아이패드/모바일   : ${u}  (같은 와이파이)`);
    });
  }
  console.log(`  데이터 저장 경로  : ${DATA_FILE}`);
  console.log("  종료하려면 Ctrl + C 를 누르세요.");
  console.log("====================================================");
  console.log("");
});
