# Lab 2.2 notes

Run these in Ubuntu (WSL) against the SaaS API (`npm run dev` in the project, or the API from 2.1's systemd unit) and against one public HTTPS site. The checkpoint review reads this and asks about it.

## Where a request spends its time (`curl -w`)

```bash
curl -s -o /dev/null -w 'dns %{time_namelookup}\nconnect %{time_connect}\ntls %{time_appconnect}\nfirst byte %{time_starttransfer}\ntotal %{time_total}\n' <url>
```

Each value is seconds since the start, so subtract neighbors to get one phase.

| Target                           | DNS | TCP connect | TLS | Server (first byte − TLS or connect) | Total |
| -------------------------------- | --- | ----------- | --- | ------------------------------------ | ----- |
| `http://localhost:3000/healthz`  |     |             | n/a |                                      |       |
| `http://localhost:3000/readyz`   |     |             | n/a |                                      |       |
| A public HTTPS site, first run   |     |             |     |                                      |       |
| The same site, immediately again |     |             |     |                                      |       |

Why `/readyz` is slower than `/healthz`, and why the second public run had a faster DNS phase (2–3 sentences):

## DNS from the root down (`dig +trace`)

Run `dig +trace` for your own domain (or any domain) and list each step.

| Step | Server that answered (name) | What it returned (referral or answer, record types) |
| ---- | --------------------------- | --------------------------------------------------- |
| 1    |                             |                                                     |
| 2    |                             |                                                     |
| 3    |                             |                                                     |

The TTL of the final answer, and what `dig <name>` shows for the TTL when you run it twice 10 seconds apart:

## One request on the wire (`tcpdump`)

```bash
sudo tcpdump -i lo -nn -S port 3000
curl -s localhost:3000/healthz   # in a second terminal
```

Paste the packets for one request and annotate each line: SYN, SYN-ACK, ACK, request, response, FIN from which side, final ACK.

```text

```

Which side sent the first FIN, and so which side holds the TIME_WAIT entry:

## TIME_WAIT after a burst

```bash
for i in $(seq 1 500); do curl -s -o /dev/null localhost:3000/healthz; done
ss -tan state time-wait '( sport = :3000 or dport = :3000 )' | wc -l
```

| Measurement                                                                                                                          | Value |
| ------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| TIME_WAIT sockets right after 500 `curl` runs                                                                                        |       |
| The same count 70 seconds later                                                                                                      |       |
| The same 500 requests from one `curl` process, which reuses its connection: `curl -s "localhost:3000/healthz?n=[1-500]" > /dev/null` |       |

What the numbers show about connection reuse and ephemeral ports (2–3 sentences):

## TLS by hand (`openssl s_client`)

```bash
openssl s_client -connect <host>:443 -servername <host> -showcerts </dev/null
```

| Question                                                  | Answer |
| --------------------------------------------------------- | ------ |
| Protocol and cipher negotiated                            |        |
| How many certificates the server sent, and their subjects |        |
| The verify result line                                    |        |
| What changes without `-servername` on a shared host       |        |
