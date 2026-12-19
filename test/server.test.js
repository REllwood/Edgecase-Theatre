import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { request } from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

let server;
let port;

before(async () => {
  server = spawn(process.execPath, ["src/server.js"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, HOST: "127.0.0.1", PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"]
  });
  port = await new Promise((resolve, reject) => {
    let output = "";
    server.stdout.on("data", (chunk) => {
      output += chunk;
      const match = output.match(/listening at http:\/\/[^\s]+:(\d+)/);
      if (match) {
        resolve(Number(match[1]));
      }
    });
    server.once("exit", (code) => reject(new Error(`Server exited early with code ${code}`)));
  });
});

after(() => {
  server?.kill();
});

function statusOf(path, headers = {}) {
  return new Promise((resolve, reject) => {
    const outgoing = request({ host: "127.0.0.1", port, path, headers }, (response) => {
      response.resume();
      response.on("end", () => resolve(response.statusCode));
    });
    outgoing.on("error", reject);
    outgoing.end();
  });
}

test("the workbench and its modules are served", async () => {
  for (const path of ["/", "/app.js", "/styles.css", "/src/case-engine.js", "/examples/flight-status.scene.json"]) {
    assert.equal(await statusOf(path), 200, path);
  }
  assert.equal(await statusOf("/missing.js"), 404);
});

test("paths outside the served folders are refused", async () => {
  for (const path of ["/src/..%2F..%2Fpackage.json", "/..%2Fpackage.json"]) {
    assert.equal(await statusOf(path), 400, path);
  }
});

test("malformed request paths return 400 rather than a server error", async () => {
  for (const path of ["/%", "/%E0%A4%A", "/%00", "/src/%00.js"]) {
    assert.equal(await statusOf(path), 400, path);
  }
  assert.equal(await statusOf("/", { host: "exa mple" }), 400, "malformed Host header");
});

test("paths named after built-in object members are treated as missing files", async () => {
  for (const path of ["/constructor", "/toString", "/hasOwnProperty/a", "/__proto__/x"]) {
    assert.equal(await statusOf(path), 404, path);
  }
});

test("folders and paths below a file return 404", async () => {
  for (const path of ["/src", "/src/", "/examples/", "/public", "/app.js/extra"]) {
    assert.equal(await statusOf(path), 404, path);
  }
});
