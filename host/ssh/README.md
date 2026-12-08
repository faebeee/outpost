# SSH switch (host helper)

Lets an Outpost admin turn SSH (OpenSSH's server) on and off from the web
app (System screen) and the TUI (Admin > System). Core runs without root,
so it only writes the choice to `<CORE_DATA_DIR>/ssh/ssh.request`; a
systemd path unit runs `outpost-ssh.sh` as root, which switches the server
and reports in `ssh.json` next to it.

| File | Installed as |
|---|---|
| `outpost-ssh.sh` | `/usr/local/bin/outpost-ssh.sh` |
| `outpost-ssh.service` | `/etc/systemd/system/outpost-ssh.service` (also at boot: the report) |
| `outpost-ssh.path.in` | `/etc/systemd/system/outpost-ssh.path` (watches `ssh.request`) |
| | `/etc/outpost-ssh.env` (`DATA_DIR=`) |

```sh
sudo host/ssh/install-ssh.sh     # or ./manage.sh ssh setup / ./manage.sh ssh on
sudo host/ssh/uninstall-ssh.sh   # SSH itself stays as it is
```

`install-ssh.sh` installs `openssh-server` when it is missing (apt or dnf,
needs internet once). The helper accepts only `on` and `off`, ignores a
symlink and never installs anything. Re-run the installer after moving
`CORE_DATA_DIR`. `./install.sh` offers it on a first run, `./manage.sh ssh
on|off` goes through it once installed, and the Outpost OS image installs
it at its first start.
