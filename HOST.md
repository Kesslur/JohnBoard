# JohnBoard Host for Windows x64

This repository publishes signed updates for the JohnBoard voice service. The [public host ZIP](https://github.com/Kesslur/JohnBoard/releases/latest/download/JohnBoard-Host-Windows.zip) contains no operator key or Discord bot token. It can update an existing installation. New installations of the official host require the operator's private backup. Most users only need the [desktop app](https://github.com/Kesslur/JohnBoard-Desktop).

Keep the private ZIP and operator.key offline and backed up securely. Anyone with the key could impersonate the host.

1. Extract the full ZIP on one trusted Windows machine. Allow outbound Discord traffic and UDP for HyperDHT. No public web server or Oracle account is required. Restrictive NAT may prevent connections.
2. In the [Discord Developer Portal](https://discord.com/developers/applications/1584252580127711346/bot) use application 1584252580127711346. Check its display name, public bot setting and guild installation support. Keep the existing public desktop PKCE login and localhost callback. Allow bot installs with View Channel, Connect and Speak. No privileged intents are needed.
3. For a first install use the private ZIP. The GitHub host build omits operator.key. For a fresh installation from GitHub, copy the matching operator.key from your private backup beside JohnBoardHost.exe. Updates reuse the previously installed key.
4. Close the old console host first. Run JohnBoardHost.exe on the host PC and approve Windows elevation. Paste the bot token once or leave the field blank to reuse the saved token. Choose Install and start. Wait for Online, then close the setup window.
5. Keep the machine powered on and awake. The JohnBoard Voice Host service starts at boot before sign-in. If Discord is unavailable, the worker retries with delays from 10 seconds up to five minutes. Test in a voice channel and restart the host machine when convenient to verify boot behavior.

## Local network access

If the host is online but PCs on the same trusted network cannot connect, open JohnBoardHost.exe on the host and click Allow LAN. This adds a Windows Firewall rule named JohnBoard Host LAN for inbound UDP from the local subnet to the installed worker only. Reapply if a worker update changes its executable path. Remove the rule in Windows Defender Firewall if you stop hosting or move to an untrusted network.

## Privacy and account deletion

Link the [JohnBoard privacy policy](https://github.com/Kesslur/JohnBoard/blob/main/PRIVACY.md) in the Discord application’s Developer Portal profile. Keep any independently operated host’s policy accurate for that installation.

Host v1.9.0 clears expired device logins on startup and every minute. It also removes retired DM approval records. Update the host before the desktop so **Settings → Delete my data** can remove the signed-in user’s uploads across all servers and revoke their host logins. The host verifies the device without requiring the user to be in voice. A deletion stops affected playback and ends calls owned by that user.

Keep any backups protected and short-lived. Deletion covers the live database. Avoid restoring deleted uploads or revoked sessions from older backups.

## Maintenance

Reopen JohnBoardHost.exe to check status, replace the bot token or remove the service. Use Windows Services for manual stops and restarts. The service runs as NT SERVICE\JohnBoardHost. The restricted installation folder under Program Files stores the operator key and a machine-protected token. The state folder contains a timestamped status file and verified device sessions. Removing the service retains these files for reinstallation. Update the host first. Shared libraries require version 1.3 or newer and a fresh Discord sign-in. The host checks Discord signatures and remembers a verified device for up to 30 days.

The host checks verified device sessions and Discord voice membership. Version 1.3 stores shared server uploads in the service state database devices.db. Back up that database with the service stopped. Uploads pause below 5 GB of free space. Initial limits are 64 control connections and 12 active voice servers. One channel per server at a time.

## Voice connections

The bot joins deafened on the first Play and stays connected through silence. The first caller can disconnect the bot with **Leave** beside their channel picker. The bot also leaves when that caller leaves Discord voice or switches channels. Playing a sound from another account does not transfer control of the connection. A desktop or network session ending on its own does not disconnect the bot.

Update the host and desktop to v1.7.0 or later for **Pause** and **Resume** in Discord. Only the device that played a sound can pause and resume it. Starting another sound replaces the paused one. Pausing keeps the bot connected and preserves the original caller's **Leave** button. Older desktops can still play sounds.

## Server artwork

Version 1.5.0 sends the server’s icon and banner hashes with the library to eligible voice members. When the Discord gateway omits an image, the host checks the server through Discord’s API in the background. Clients download images directly from Discord. The bot needs no extra permissions. If an old host sends no images, use **Check for updates** here and keep the desktop library open.

## Duplicate uploads

Host v1.4.1 checks audio across all channels of the same Discord server. Updated clients send the size and fingerprint of the compressed clip first. The host also checks the actual bytes before saving, including when two people upload at once or an older client skips the first check. No existing records are removed. The same clip can be added to a different server or uploaded again after its last copy is deleted.

## Building

Use build-host.ps1 on Windows x64 with the bundled Node runtime beside it. For the paired host run python host-pack.py with the original private ZIP present. It preserves the key, verifies it against discord.json, and creates both the private and keyless host ZIPs. Never commit or upload the private ZIP.

## Service updates

Open JohnBoardHost.exe and click **Check for updates**. The installed service contacts GitHub, fetches the host ZIP and its signature, then checks the signature, version and file hash. It switches workers after JohnBoard leaves all voice channels. A silent connection still counts. You may close the setup window. The status line shows the running worker version. The service wrapper uses the new build at its next start.

Version 1.1 and newer also check automatically 30 seconds after service startup and every six hours. The server needs outbound HTTPS access to GitHub. A GitHub account is unnecessary.

### If the service stops

Open **JohnBoard Host** and look at the first status line. In the v1.6.0 setup window, choose **Start service** to reconnect using the existing installation. If Windows cannot start it, extract the latest host ZIP, leave the token blank and choose **Reinstall and start**. This reuses the installed token, key and shared library. An older setup window may display a previous Online timestamp beside Stopped. The Windows service state takes precedence.

The v1.6.0 bot worker checks the existing service pipe every ten seconds. If Windows ends the service unexpectedly, the worker exits so a replacement can reconnect. This check works with older launchers. To see the new service controls, open the setup window from the latest host ZIP.

### Upgrading an older setup window

The older **Install or update and start** button copies the files next to that launcher. It does not check GitHub. For the new manual button:

1. Extract the [latest host ZIP](https://github.com/Kesslur/JohnBoard/releases/latest/download/JohnBoard-Host-Windows.zip) into a new folder on the host PC. Do not overwrite the private backup.
2. Run the new JohnBoardHost.exe. If the window asks you to install this version, wait for the bot to leave all channels, leave the token blank and click **Install v1.7.0 and start**. This restarts the service and reuses the existing key, token and database.
3. When the status shows **Online**, use **Check for updates** for future releases. Keep this setup window's launcher folder. If the host already updated in the background, restarting its service once can load the new wrapper.

Use **Allow LAN** only on a trusted network if the worker runtime path changed and local connections are blocked.
