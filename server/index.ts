import { buildServer } from "@server/app";
import type { MetadataLogEntry } from "@server/routes/api";

const PORT = Number(process.env["PORT"] ?? 3001);
const HOST = process.env["HOST"] ?? "0.0.0.0";

const metadataLogs: MetadataLogEntry[] = [];

const app = await buildServer({
  metadataLogSink: metadataLogs
});

// Emit metadata-only summary on startup; never log raw request bodies.
await app.listen({ port: PORT, host: HOST });
console.info(
  JSON.stringify({
    event: "DATASHADOW_SERVER_READY",
    host: HOST,
    port: PORT,
    schemaVersion: "1"
  })
);
