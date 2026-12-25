// Starts the report server on port 3100 and prints memory usage every 2 seconds.
// Run with the inspector to take heap snapshots: node --inspect labs/exercises/1.3-streams/leak/run.ts
import { createReportServer } from '#impl/1.3-streams/leak/server.ts';

const PORT = 3100;
const mb = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const server = createReportServer();
server.listen(PORT, () => {
  console.log(
    `Report server on http://localhost:${PORT}. Send traffic with: node labs/exercises/1.3-streams/leak/load.ts`,
  );
});

setInterval(() => {
  const { heapUsed, external, rss } = process.memoryUsage();
  console.log(`heapUsed ${mb(heapUsed)}  external (Buffers) ${mb(external)}  rss ${mb(rss)}`);
}, 2_000);
