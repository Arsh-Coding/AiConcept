// Sends 300 requests to the report server, 10 at a time.
// Usage: node labs/exercises/1.3-streams/leak/load.ts [requests]
const total = Number(process.argv[2] ?? 300);
const concurrency = 10;
let sent = 0;

async function workerLoop(): Promise<void> {
  while (sent < total) {
    sent += 1;
    const response = await fetch('http://localhost:3100/report');
    await response.arrayBuffer();
  }
}

await Promise.all(Array.from({ length: concurrency }, () => workerLoop()));
console.log(`Sent ${total} requests.`);
