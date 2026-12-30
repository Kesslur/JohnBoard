# JohnBoard privacy policy

Effective December 30, 2026 · JohnBoard desktop and official voice host v1.9.0

Kesslur maintains JohnBoard, a Windows soundboard for Discord. **Personal sounds stay on your PC unless you play them in Discord or share them.** Uploading to a server makes the clip available to other JohnBoard users in that server. JohnBoard has no advertising or analytics trackers. The bot joins deafened and does not record conversations or read chat messages.

## Delete your data

Open **Settings → Delete my data**. Check the account and the scope, tick the confirmation box and select **Delete permanently**. You can do this outside voice and after leaving a server.

* **This PC and all servers** removes this account’s uploads across every server on the official host and revokes its host logins on all devices. It also clears this account’s data on this PC and signs you out. Other members lose access to those uploads. If the host cannot confirm deletion, the app keeps your local data so you can retry.
* **This PC only** clears this account’s local library, favorites, recent plays, saved logins and local shared board copies, invites and keys. It leaves host uploads and authorizations in place. Guests can clear their current guest profile locally.

Both options reset the saved playback volume. To clear local copies on another PC, repeat the local step there. Original files, other accounts, device startup and update settings, copies others already received, and any separate backups are outside this action. Delete any sounds you want withdrawn from a private shared board **before** clearing your board keys, while peers are online. Offline copies may remain.

**Signing out** keeps the library. It removes this local login and tries to revoke the corresponding host login. Removing JohnBoard from Discord’s authorized apps is a separate action.

## What JohnBoard uses and keeps

| Feature | Data and purpose | Retention |
| --- | --- | --- |
| Discord sign-in | JohnBoard requests [basic Discord identity](https://docs.discord.com/developers/topics/oauth2) using `openid` and `identify`. Your PC uses the profile response to get your user ID and display name or username. It saves a local session cookie and a Windows-protected device key. The host checks a signed Discord identity proof bound to that key. | Linked logins last up to 30 days. The host stores a device public key, Discord ID and expiry. The desktop discards the proof after registration or a short retry window of up to five minutes after linking. Older protected credentials are reduced to the key when opened or removed at expiry. |
| Personal library | This PC stores your sounds, names, tags, audio fingerprints for duplicate checks, waveforms, durations, favorites and last play times. A Discord ID or random guest ID separates profiles. | Library data remains until you delete it. A guest session lasts up to 400 days. Expiring a login does not erase your sound files. |
| Discord voice | Discord supplies server, channel and member IDs, names, artwork references, permissions and voice states, including for people without JohnBoard. The bot uses them to locate your channel, check access, play clips and leave when the caller leaves. | The host uses live Discord state and in-memory playback controls. It keeps no database of conversations, listening history or voice attendance. Playing a personal sound sends the audio to the host for playback without adding it to the server library. |
| Server uploads | The host stores compressed audio, a sound ID, name, tags, duration, waveform, display color, server ID and uploader’s Discord ID. These let members browse and play sounds and let only the uploader edit or remove them. A filename can become the sound name. | Until removed by the uploader or through account deletion. Leaving voice, leaving a server or removing the bot does not erase uploads. Favorites and last play times are local. |
| Optional private boards | Anyone with the invite can sync signed sound records directly with other board members. The PC saves the invite, board name, signing key, shared audio and metadata. | Local copies remain until you leave the board or delete your data. Peers keep signed deletion markers to prevent old copies from coming back. |

JohnBoard does not ask for your Discord password or email. Discord API access and refresh tokens are never sent to the host or saved by JohnBoard. Expired logins stop working immediately. Each running component clears expired records at startup and every minute. To prevent a recently revoked login from being reused, the host may briefly keep a fingerprint of its random device key without an account ID. This protection expires within six minutes and is removed on the next cleanup.

## Network connections and other services

* [Discord](https://discord.com/privacy) handles sign-in, server artwork and voice delivery. People in the channel can hear sounds played there. Private previews play only on your device.
* JohnBoard uses encrypted peer connections for the host and private boards. The operator can access server uploads and the records needed to run the host. The host, connected peers and network discovery services can see network addresses. JohnBoard does not keep an IP address log.
* [GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) hosts the policy, release notes and signed updates. Update checks send the current app version and ordinary network information such as your IP address. You can turn off **Check for updates at startup** in Settings.
* Windows and your browser can keep their own cache, history and backups. JohnBoard stores window and startup preferences on this PC. The host keeps operational status and update information.

## Help and changes

For help with access, corrections or deletion, [contact the maintainer through GitHub Issues](https://github.com/Kesslur/JohnBoard/issues/new). **Issues are public.** Describe the problem in general terms and request a private follow-up if needed. Never post account IDs, tokens, login links, board invites, private audio or databases. If the host is unreachable, retry once it is online. If your login expired, link the same Discord account again.

Updates to this policy appear on this page with a new effective date. Independently operated hosts may have different practices.
