const https = require("https");
const http = require("http");

const PORT = process.env.PORT || 3001;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

const server = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  // Health check
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "PromptCraft API running", model: MODEL }));
    return;
  }

  if (req.method === "POST" && req.url === "/api/claude") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {

      if (!GEMINI_API_KEY) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "GEMINI_API_KEY not set on server." }));
        return;
      }

      let parsed;
      try {
        parsed = JSON.parse(body);
      } catch (e) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Invalid JSON." }));
        return;
      }

      const systemText = parsed.system || "";
      const userMessage = parsed.messages?.[0]?.content || "";
      const combinedText = systemText
        ? systemText + "\n\n" + userMessage
        : userMessage;

      const geminiBody = JSON.stringify({
        contents: [{ role: "user", parts: [{ text: combinedText }] }],
        generationConfig: {
          maxOutputTokens: 8192,
          temperature: 0.7,
        },
      });

      const geminiPath = `/v1beta/models/${MODEL}:generateContent?key=${GEMINI_API_KEY}`;
      const payload = Buffer.from(geminiBody, "utf8");

      console.log(`[${new Date().toISOString()}] Request → ${MODEL}`);

      const options = {
        hostname: "generativelanguage.googleapis.com",
        path: geminiPath,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": payload.length,
        },
      };

      const proxyReq = https.request(options, (proxyRes) => {
        const chunks = [];
        proxyRes.on("data", (chunk) => chunks.push(chunk));
        proxyRes.on("end", () => {
          const rawBody = Buffer.concat(chunks).toString("utf8");

          console.log(`[${new Date().toISOString()}] Response status: ${proxyRes.statusCode}`);

          if (proxyRes.statusCode !== 200) {
            let errMsg = `Gemini Error ${proxyRes.statusCode}`;
            try {
              const errJson = JSON.parse(rawBody);
              errMsg = errJson.error?.message || errMsg;
            } catch (_) {}
            res.writeHead(proxyRes.statusCode, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: errMsg }));
            return;
          }

          let geminiJson;
          try {
            geminiJson = JSON.parse(rawBody);
          } catch (e) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Gemini returned invalid JSON." }));
            return;
          }

          const text =
            geminiJson.candidates?.[0]?.content?.parts?.[0]?.text || "";

          // Return in Anthropic-style format so frontend works unchanged
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ content: [{ type: "text", text }] }));
        });
      });

      proxyReq.on("error", (e) => {
        console.error("Proxy error:", e.message);
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Network error: " + e.message }));
      });

      proxyReq.write(payload);
      proxyReq.end();
    });
  } else {
    res.writeHead(404);
    res.end();
  }
});

server.listen(PORT, () => {
  console.log(`✓ PromptCraft API running on port ${PORT}`);
  console.log(`  Model: ${MODEL}`);
});
