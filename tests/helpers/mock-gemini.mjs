// A tiny fake of the Gemini API, so the whole CLI can be tested end-to-end offline.

import http from "node:http";

export async function startMockGemini({ answer = "Mock answer at 00:05 and 01:10.", backgroundPolls = 0 } = {}) {
  const state = { uploads: 0, deletes: [], interactions: [], files: new Map(), polls: 0 };
  let seq = 0;
  const sessions = new Map();

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const url = new URL(req.url, "http://x");
    const send = (code, body, headers = {}) => {
      res.writeHead(code, { "Content-Type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    const base = `http://127.0.0.1:${server.address().port}`;

    if (req.headers["x-goog-api-key"] !== "test-key" && !url.pathname.startsWith("/upload-session/")) {
      return send(400, { error: { message: "API key not valid. Please pass a valid API key." } });
    }

    if (req.method === "GET" && url.pathname === "/v1beta/models") {
      return send(200, { models: [{ name: "models/gemini-4-hydrogen" }, { name: "models/gemini-3.8-flash" }] });
    }
    if (req.method === "POST" && url.pathname === "/upload/v1beta/files") {
      sessions.set(String(++seq), req.headers["x-goog-upload-header-content-type"]);
      return send(200, {}, { "x-goog-upload-url": `${base}/upload-session/${seq}` });
    }
    if (req.method === "POST" && url.pathname.startsWith("/upload-session/")) {
      state.uploads++;
      const id = url.pathname.split("/").pop();
      const name = `files/f${id}`;
      const file = {
        name, uri: `${base}/v1beta/${name}`, mimeType: sessions.get(id) || "application/octet-stream",
        sizeBytes: String(raw.length), state: "ACTIVE",
        expirationTime: new Date(Date.now() + 48 * 3600_000).toISOString(),
      };
      state.files.set(name, file);
      return send(200, { file });
    }
    if (url.pathname.startsWith("/v1beta/files/")) {
      const name = url.pathname.replace("/v1beta/", "");
      const file = state.files.get(name);
      if (!file) return send(404, { error: { message: "File not found" } });
      if (req.method === "DELETE") { state.files.delete(name); state.deletes.push(name); return send(200, {}); }
      return send(200, file);
    }
    if (req.method === "POST" && url.pathname === "/v1beta/interactions") {
      const body = JSON.parse(raw.toString("utf8"));
      state.interactions.push(body);
      if (body.model === "missing-model") return send(404, { error: { message: "model not found" } });
      return send(200, backgroundPolls > 0 ? { id: "i1", status: "in_progress" } : done());
    }
    if (req.method === "GET" && url.pathname === "/v1beta/interactions/i1") {
      state.polls++;
      return send(200, state.polls >= backgroundPolls ? done() : { id: "i1", status: "in_progress" });
    }
    return send(404, { error: { message: `mock: no route ${req.method} ${url.pathname}` } });
  });

  function done() {
    return {
      id: "i1", status: "completed",
      usage: { total_input_tokens: 1000, total_output_tokens: 50, total_thought_tokens: 10, total_tokens: 1060 },
      steps: [
        { type: "thought", signature: "xyz" },
        { type: "model_output", content: [{ type: "text", text: answer }] },
      ],
    };
  }

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { state, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}
