// Tiny local web server to try CableBox on a PC: node serve.js  then open http://localhost:8080
const http = require("http"), fs = require("fs"), path = require("path");
const root = path.join(__dirname, "www");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml" };
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]); if (p === "/") p = "/index.html";
  const f = path.join(root, path.normalize(p));
  if (!f.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream" }); res.end(data);
  });
}).listen(process.env.PORT || 8080, () => console.log("CableBox running at http://localhost:" + (process.env.PORT || 8080)));
