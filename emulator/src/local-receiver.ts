import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const PORT = Number(process.env.PORT ?? 8080);
const API_KEY = process.env.API_KEY ?? "local-key";
let received = 0;

const server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "PUT") return reply(200, {});
    if (req.headers["x-api-key"] !== API_KEY) return reply(403, { message: "Forbidden" });
    if (req.url === "/uploads") {
      const key = `camera/local/${randomUUID()}.png`;
      return reply(200, { upload_url: `http://localhost:${PORT}/blob/${key}`, object_key: key });
    }
    if (req.url === "/ingest") {
      received++;
      if (received % 200 === 1) console.log(Buffer.concat(chunks).toString());
      return reply(202, { message_id: randomUUID() });
    }
    reply(404, { message: "Not found" });
  });
});

server.listen(PORT, () => console.log(`local receiver on http://localhost:${PORT}, key ${API_KEY}`));
process.on("SIGINT", () => {
  console.log(`received ${received}`);
  process.exit(0);
});
