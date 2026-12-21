# Private JohnBoard host for Windows x64

Keep this entire ZIP private. The operator.key file identifies the host to all paired clients. Back up this ZIP securely. Anyone with the key could impersonate the host. Never send it to users.

1. Extract the full ZIP on one trusted Windows machine. Allow outbound Discord traffic and UDP for HyperDHT. No public web server or Oracle account is required. Restrictive NAT may prevent connections.
2. In the [Discord Developer Portal](https://discord.com/developers/applications/1584252580127711346/bot) use application 1584252580127711346. Check its display name, public bot setting and guild installation support. Keep the existing public desktop PKCE login and localhost callback. Allow bot installs with View Channel, Connect and Speak. No privileged intents are needed.
3. For a first install use the private ZIP. The GitHub host build omits operator.key. For a fresh installation from GitHub, copy the matching operator.key from your private backup beside JohnBoardHost.exe. Updates reuse the previously installed key.
4. Close the old console host first. Run JohnBoardHost.exe on the host PC and approve Windows elevation. Paste the bot token once or leave the field blank to reuse the saved token. Choose Install or update and start. Wait for Online, then close the setup window.
5. Keep the machine powered on and awake. The JohnBoard Voice Host service starts at boot before sign-in. If Discord is unavailable, the worker retries with delays from 10 seconds up to five minutes. Test in a voice channel and restart the host machine when convenient to verify boot behavior.

## Local network access

If the host is online but PCs on the same trusted network cannot connect, open JohnBoardHost.exe on the host and click Allow LAN. This adds a Windows Firewall rule named JohnBoard Host LAN for inbound UDP from the local subnet to the installed worker only. Reapply if a worker update changes its executable path. Remove the rule in Windows Defender Firewall if you stop hosting or move to an untrusted network.

## Maintenance

Reopen JohnBoardHost.exe to check status, replace the bot token or remove the service. Use Windows Services for manual stops and restarts. The service runs as NT SERVICE\JohnBoardHost. The restricted installation folder under Program Files stores the operator key and a machine-protected token. The state folder contains a timestamped status file and verified device sessions. Removing the service retains these files for reinstallation. Update the host first. Clients need version 1.2 or newer and a fresh Discord sign-in. The host checks Discord signatures and remembers a verified device for up to 30 days.

The host checks verified device sessions and Discord voice membership. Version 1.3 stores shared server uploads in the service state database devices.db. Back up that database with the service stopped. Uploads pause below 5 GB of free space. Initial limits are 64 control connections and 12 active voice servers. One channel per server at a time.

## Building

Use build-host.ps1 on Windows x64 with the bundled Node runtime beside it. For the paired host run python host-pack.py with the original private ZIP present. It preserves the key, verifies it against discord.json, and creates both the private and keyless host ZIPs. Never commit or upload the private ZIP.

## Service updates

Start with version 1.1.0 or newer. For an older installation, run the new installer once and choose Install or update and start. Leave the bot token blank to reuse the saved one. The keyless release preserves your installed operator.key, token and state. The installed Windows service checks the public GitHub release feed at startup and every six hours. Downloads are verified before staging in state\updates. The worker changes when idle, followed by the service wrapper on the next service start. While the repo is private, the service keeps the installed build.
