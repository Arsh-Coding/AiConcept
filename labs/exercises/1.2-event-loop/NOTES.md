# Lab 1.2 notes

Fill this in as you work. The checkpoint review reads it and asks about it.

## Prediction surprises

For each scenario where your first prediction was wrong, write what you expected, what happened, and why.

| Scenario | What surprised you | Why it happens |
| -------- | ------------------ | -------------- |
|          |                    |                |

## Threadpool experiment

Run [experiments/threadpool.ts](experiments/threadpool.ts) with each pool size and record when the hashes finish.

| UV_THREADPOOL_SIZE | When hashes 1–4 finished | When hashes 5–8 finished | Did main thread ticks keep printing? |
| ------------------ | ------------------------ | ------------------------ | ------------------------------------ |
| 1                  |                          |                          |                                      |
| 4 (default)        |                          |                          |                                      |
| 8                  |                          |                          |                                      |

Your CPU core count:

What the numbers show (2–4 sentences): which Node APIs use the threadpool, why the finish times come in batches, and what you would check before raising `UV_THREADPOOL_SIZE` in production.

## Blocking experiment

Wrap a 2-second busy loop with your lag monitor, then wrap a 2-second `await setTimeout(2000)` instead. Record `maxMs` for each and explain the difference.

| Work                         | maxMs |
| ---------------------------- | ----- |
| 2 s busy loop                |       |
| 2 s `await setTimeout(2000)` |       |
