# Lab 2.1 notes

Fill this in during the Build (or keep the same notes in the SaaS repo as `docs/linux-notes.md`). The checkpoint review reads it and asks about it.

## Stop drill (`systemctl stop`)

Run `journalctl -u saas-api -f` in one terminal, then `sudo systemctl stop saas-api` in another.

| Question                                                             | What you saw |
| -------------------------------------------------------------------- | ------------ |
| Which signal reached Node, and which log line shows it?              |              |
| How long from the stop command to the last log line?                 |              |
| Exit status in `systemctl status saas-api` (code and signal, if any) |              |
| Did systemd restart it? Why or why not?                              |              |

## Crash drill (`kill -9`)

Find the main PID (`systemctl show -p MainPID saas-api`) and run `sudo kill -9 <pid>`.

| Question                                                                                         | What you saw |
| ------------------------------------------------------------------------------------------------ | ------------ |
| What `systemctl status` reported as the reason                                                   |              |
| How long until the restart (compare with your `RestartSec=`)                                     |              |
| The exit code a shell would report for a SIGKILL (128 + n)                                       |              |
| With `RestartSec=100ms`, kill it 6 times within 10 seconds: the unit's state, and what clears it |              |

## journalctl queries you used

| Goal                                       | Command |
| ------------------------------------------ | ------- |
| Errors from the API since the last boot    |         |
| The worker's logs from the last 10 minutes |         |
| One request's lines, by request ID         |         |
| Raw JSON with journald's metadata fields   |         |

## SSH

| Check                                                               | Result |
| ------------------------------------------------------------------- | ------ |
| `ssh saas-wsl` from Windows lands in Ubuntu on port 2222            |        |
| Password login is refused (`ssh -o PubkeyAuthentication=no ...`)    |        |
| `psql` through `ssh -L 15432:localhost:5432 saas-wsl` works         |        |
| Fingerprint in `known_hosts` matches `ssh-keygen -lf` on the server |        |

## A permission problem you hit

What failed, what `namei -l <path>` showed, and the smallest change that fixed it (2–4 sentences):

`systemd-analyze security saas-api` exposure score before and after hardening:
