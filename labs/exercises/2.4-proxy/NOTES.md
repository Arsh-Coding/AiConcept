# Lab 2.4 notes

Fill this in during the Build, with the Nginx container from your Compose stack. The checkpoint review reads it and asks about it.

## Your model against real Nginx

Add `$limit_req_status` and `$request_time` to your access log format, point a test location at a zone such as `rate=10r/s` with `burst=5`, then fire a burst at it:

```bash
seq 1 8 | xargs -P 8 -I{} curl -sk -o /dev/null -w '%{http_code}\n' "https://localhost/limited?i={}"
docker compose logs nginx | tail -n 8
```

| Config                                 | Statuses Nginx logged (PASSED/DELAYED/REJECTED) | Delays it logged | What your `createLimitReq` predicts |
| -------------------------------------- | ----------------------------------------------- | ---------------- | ----------------------------------- |
| `burst=5 nodelay`, 8 at once           |                                                 |                  |                                     |
| `burst=5`, 7 at once                   |                                                 |                  |                                     |
| `burst=12 delay=8` at 5r/s, 14 at once |                                                 |                  |                                     |

If a row differs, explain why (curl start-up spreading the requests over a few milliseconds is a common reason):

## Curl drills

| Drill                                                               | Command | What you saw |
| ------------------------------------------------------------------- | ------- | ------------ |
| `http://` redirects to `https://` with 301                          |         |              |
| `X-Forwarded-For: 1.2.3.4` from the client doesn't become `req.ip`  |         |              |
| A body over `client_max_body_size` gets 413 from Nginx, not Node    |         |              |
| A stopped API gives 502; a hanging API gives 504 after the timeout  |         |              |
| `nginx -s reload` during a 10-second load test drops no requests    |         |              |
| The response carries the same `X-Request-Id` as the access log line |         |              |
