# Lab 1.3 notes

Fill this in as you work. The checkpoint review reads it and asks about it.

## Memory leak hunt (exercise 6)

Follow the steps in the header of [leak/server.ts](leak/server.ts).

| Measurement                                             | Before the fix | After the fix |
| ------------------------------------------------------- | -------------- | ------------- |
| `external (Buffers)` after 300 requests (from `run.ts`) |                |               |
| Heap snapshot size before load                          |                |               |
| Heap snapshot size after load                           |                |               |

What grew between the two snapshots (object type and count):

The retainer path from that object to a GC root, as DevTools showed it:

Why the objects were never freed, in your own words:

Your fix, and why you chose it over the alternatives:

## CPU profile (exercise 7)

| Measurement                                | Before | After |
| ------------------------------------------ | ------ | ----- |
| `profile-dedupe.ts` time for 60,000 emails |        |       |

The function with the most self time in the profile:

Why it was slow (time complexity), and why your change fixes it:

## Streaming vs. loading (optional)

Compare peak memory (`process.memoryUsage().rss`) of your `summarizeLog` against a version that reads the whole file with `readFile` and splits it, on a large generated log.

| Version    | Peak RSS |
| ---------- | -------- |
| Streaming  |          |
| `readFile` |          |
