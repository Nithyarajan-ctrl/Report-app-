import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { spawn } from "child_process";

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function localApiPlugin() {
  return {
    name: "local-api",
    configureServer(server) {
      server.middlewares.use("/api/generate-fir", async (req, res) => {
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");

        if (req.method === "OPTIONS") {
          res.statusCode = 204;
          res.end();
          return;
        }

        if (req.method === "GET") {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ status: "ok", local: true }));
          return;
        }

        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end(JSON.stringify({ success: false, error: "Method not allowed" }));
          return;
        }

        try {
          const body = await readRequestBody(req);
          JSON.parse(body);
          const script = path.resolve(__dirname, "api/generate-fir.py");
          const child = spawn("python", [script]);
          let stdout = "";
          let stderr = "";
          child.stdout.on("data", (chunk) => { stdout += chunk; });
          child.stderr.on("data", (chunk) => { stderr += chunk; });
          child.on("close", (code) => {
            res.setHeader("Content-Type", "application/json");
            if (code !== 0) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: stderr || stdout || "Python API failed" }));
              return;
            }
            res.end(stdout);
          });
          child.on("error", (error) => {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ success: false, error: `Python is required for local FIR generation: ${error.message}` }));
          });
          child.stdin.end(body);
        } catch (error) {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ success: false, error: "Invalid JSON request" }));
        }
      });

      server.middlewares.use("/api/send-otp", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        if (req.method === "OPTIONS") {
          res.statusCode = 204;
          res.end();
          return;
        }
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end(JSON.stringify({ success: false, message: "Method not allowed" }));
          return;
        }
        try {
          const body = JSON.parse(await readRequestBody(req));
          if (!body.name || !body.mobile || !body.email || !body.otp) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, message: "name, mobile, email and otp are required" }));
            return;
          }
          res.end(JSON.stringify({
            success: true,
            devMode: true,
            devOtp: String(body.otp),
            devMessage: "Local development mode: no email provider is configured.",
          }));
        } catch {
          res.statusCode = 400;
          res.end(JSON.stringify({ success: false, message: "Invalid JSON request" }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localApiPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: { port: 5173 },
});
