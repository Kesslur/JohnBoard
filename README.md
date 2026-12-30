# JohnBoard for Windows x64

Extract the entire ZIP and launch JohnBoard.exe. Requires Microsoft Edge WebView2. Exit any previous JohnBoard session from the tray before starting a different build. The app uses localhost port 3847. Link Discord opens the browser for approval and returns control to the desktop app. You can also use a local guest profile.

![JohnBoard with an example server and sample sounds](docs/johnboard.png)

## Privacy

Read the [privacy policy](https://github.com/Kesslur/JohnBoard/blob/main/PRIVACY.md) here, in Settings or before linking Discord. Both apps reject expired logins immediately and clear them on startup and every minute while running.

With both apps on v1.9.0 or later, **Settings → Delete my data → This PC and all servers** removes your local account data, your uploads across the host and your host logins on all devices. **This PC only** works offline. Deletion is permanent. Your original files, other accounts and copies on other devices are separate. Signing out preserves your library.

## Bot host

See [Windows host setup](HOST.md) for the separate automatic background service. [Get the Windows desktop app](https://github.com/Kesslur/JohnBoard-Desktop/releases/latest/download/JohnBoard-Windows.zip) to use an existing bot. Only the operator needs the [keyless host package](https://github.com/Kesslur/JohnBoard/releases/latest/download/JohnBoard-Host-Windows.zip).

## Play in Discord voice

1. Link Discord and join a regular voice channel on your server using the linked account. JohnBoard detects the channel automatically. Select **Open** to see the server’s sounds.
2. If the server needs the bot, a server manager can expand **Is JohnBoard missing from your server?** and invite it once with View Channel, Connect and Speak. You can keep your mic muted. Undeafen to play. The bot joins deafened when you play the first sound. Pause and Resume in Discord require desktop and host v1.7.0 or newer.
3. Upload sounds to share them with JohnBoard users in that server. The host stores up to 1,000 clips per server. All eligible voice channels in a server share one library. Only uploaders can edit or remove their clips. Stars and recent plays stay on your device. Headphones preview privately.
4. Close the picker for your private library and existing peer boards. Personal clips stay private. Upload files while a server is selected to share them.

**In voice** means JohnBoard is in your channel. There is no idle timeout. Whoever brought the bot in can click **Leave** beside the channel picker. This disconnects only JohnBoard and keeps the library open. The next Play brings it back if needed.

JohnBoard leaves automatically when that first caller disconnects from Discord voice or switches channels. Friends can play sounds without taking over the call. Minimizing or closing the desktop app does not disconnect the bot.

One channel per server at a time. The private host must be online. Voice mode sends your Discord user ID and chosen clip over an encrypted peer connection to the bot host. It can see your network address. During sign-in the pinned host verifies a signed Discord ID token bound to this device. API access and refresh tokens stay on your PC. Sign out to remove the local voice credential.

## Add sounds

Drop one or more audio files onto **Drop sounds here** for an immediate import. The highlighted area shows which library will receive them. Each sound uses its filename without the extension and starts with no tags, even when you have a tag filter selected.

Click anywhere in the same area to open the file picker. Choose one or more tags to apply to every file in the batch, then select **Import**. Each file can be up to 30 seconds and 15 MB. **Cancel** stops the rest of a batch and keeps completed uploads.

To tag an existing sound, choose **Edit**. Its current tags are highlighted. Click a tag to add or remove it, or choose **Clear** to remove them all. Click **Save** to apply the changes. In either dialog, **New tag** lets you add a new name or several separated by commas.

## Duplicate checks

JohnBoard skips audio that already matches a sound in the selected library, including other people's uploads to the same Discord server. The original sound keeps its name, tags, uploader and favorites. Different sounds can share a filename. The same sound can also be added to separate servers.

Import a batch normally. New sounds use the remaining slots. The report lists duplicates and unreadable files separately. Select **Show** to find a matching sound without playing it. Edited or re-encoded audio can count as a different sound.

The desktop checks private boards against their synced copies. For Discord servers, host v1.4.1 checks uploads again when saving, including uploads from older desktops. Existing records are preserved.

## Playback and server artwork

The top card shows your current library. The player stays visible as you scroll. Select the channel button to switch servers or **Personal library** to go back to your own sounds. The volume slider and Mute control the sound sent to Discord. This device remembers the volume.

Use **Pause** and **Resume** at the top right of the player for private previews and sounds you play in Discord. A new sound replaces the paused one. Press **Esc** or click the square on the active sound to stop it without disconnecting the bot.

The middle panel groups **All sounds**, **Favorites**, **Recently played**, search, tags and sorting. Press **/** to search by name or tag. Click a tag to add or remove it from the filter. **Tags** opens the complete list. Select **All sounds** to clear filters and return to the default order.

Select **Untagged** beside **Tags** to see only sounds without tags. The count reflects your current view and search. This clears any selected tags. Click **Untagged** again to turn it off. You can also find this filter in **Tags → Untagged → Apply**.

Rows show the sound name, duration, tags and waveform. Play sends the clip to the selected voice channel. Headphones let you preview it privately. Star a favorite or choose **Edit** to change your uploads. Open the gear to manage your Discord account, see sound slots and check for updates.

With desktop and host v1.5.0 or newer, the library checks for updated icon and banner hashes during its regular refresh. The desktop loads images from [Discord’s CDN](https://docs.discord.com/developers/reference#image-formatting), tries PNG if WebP fails and uses a waveform when there is no banner. **Settings → Server artwork** shows the host version when available and offers a manual refresh. If the host sends neither artwork nor a version, use **Check for updates** on the bot PC. Keep the server open in JohnBoard. No new sign-in or bot invite is needed.

If the host restarts, **Reconnecting…** appears in the top card. The app keeps your selected channel, search and filters during brief outages. Wait for **Ready for Discord** before playing or uploading. A missed play is never queued. Losing access to the channel sends you back to the picker.

## Share sounds

1. Open Boards and choose Create board. Send the private code only to trusted friends. Anyone with the code can join, download, redistribute and add sounds. Direct connections can reveal network addresses.
2. Friends choose Boards and Join with code. Each new device needs the invite once, even with the same Discord account.
3. Select the board at the top left and use Add sounds. To copy a personal clip, open Edit and select Share copy.
4. Boards synchronize files only. Use Discord voice to play a clip to your call.

## How synchronization works

Every joined board connects while your profile is open, even when browsing the personal library. Audio is compressed to mono Opus and cached under %LOCALAPPDATA%\JohnBoard\library.db. Keep this file private. It includes invitations, editing keys and local sessions. Back it up with the app closed. Favorites and history stay local. Only the original device can edit or delete its uploads. Deletions propagate on reconnection and cannot revoke copies already saved elsewhere. Leaving removes your local board and editing key.

Each board supports 1,000 clips up to 30 seconds each. Up to six boards and eight simultaneous peer connections per board. Avoid concurrent imports near the limit. If two offline members independently fill the board, they may need to remove clips to make room before reconnecting.

No dedicated host or cloud storage account is needed. Public Hyperswarm discovery uses UDP. Firewalls or restrictive networks may prevent connections. To receive a clip, overlap online with someone who has it. Keep the first computer open until another member has synced. If every copy is lost, the invite cannot restore the audio.



## Startup and tray

Launch JohnBoard.exe once from its permanent folder. **Settings → Start with Windows** opens JohnBoard quietly in the tray at sign-in. This defaults to on for new users and stays in sync with the same option in the tray menu.

Open the gear to change settings. JohnBoard dims the library and saves changes automatically for your Windows account. Click the dimmed area, press **Esc** or select **Done** to return to the library.

Minimize and Close both hide the window in the system tray. Click the JohnBoard icon once, choose **Open JohnBoard** from its menu or launch the app again to return to the same view. If you disconnect a monitor, JohnBoard moves an unreachable window back onto a connected display.

Drag the top bar to move the window or double-click it to maximize and restore. JohnBoard remembers the last window size and maximized state. Older WebView2 runtimes can use the standard Windows caption.

At sign-in, a valid profile with joined boards resumes peer sync. The desktop viewer loads only when opened. While minimized, shared boards stay connected. Idle windows request suspension and stop refreshing. An expired session may require signing in again.

## Automatic updates

No GitHub login or token is needed. If GitHub is offline or the signature is invalid, the current version stays installed.

* **Desktop** — JohnBoard checks [JohnBoard-Desktop releases](https://github.com/Kesslur/JohnBoard-Desktop/releases/latest) once, 30 seconds after launch, including when it starts in the tray. Turn off **Settings → Check for updates at startup** to skip this check. You can check anytime from Settings or the tray. The **What’s new** panel summarizes the release and links to the full notes. Choose **Later** to dismiss it until the next launch or manual check. **Update & restart** downloads the reviewed version, verifies its signature and restarts the desktop. You can cancel during the download.
* **Host** — The Windows service checks [JohnBoard releases](https://github.com/Kesslur/JohnBoard/releases/latest) automatically after 30 seconds and every six hours. You can also select **Check for updates** at the top of the host setup window. It switches versions once JohnBoard has left every voice channel. The service wrapper picks up the verified version on the next service start.

For older host installations, see the [one-time setup for manual checks](HOST.md#service-updates). Keep the launcher folder. The automatic updater stores versions separately and leaves libraries and credentials in place.

### Publishing a release

Start the GitHub release notes with short, user-facing bullets. A line containing only `---` separates the in-app summary from the full installation details on GitHub. Run `python test-update-ui.py` to check the review panel and `python test-privacy.py` to check deletion in an isolated library.

1. Increase the three-part version in package.json, package-lock.json and the assembly attributes in Updates.cs. Keep release-public.xml unchanged.
2. Build both apps with build.ps1 and build-host.ps1. Run python test-window.py for the isolated Windows frame test, python test-layout.py for the library and artwork, node test-call.cjs for the voice connection lifecycle and node test-voice.cjs for the bot. Run python host-pack.py --public-only followed by python pack.py and sign-release.ps1 on the signing PC. This keeps the private operator backup out of the release build. The non-exportable signing key belongs to the Windows account that created it. Losing the key requires a manual upgrade to establish a new signing key.
3. Run test-updates.ps1. Create a draft GitHub release tagged vMAJOR.MINOR.PATCH with JohnBoard-Windows.zip, JohnBoard-Host-Windows.zip and both corresponding .zip.sig files. Verify all four assets and publish as the latest stable release. Repeat for Kesslur/JohnBoard-Desktop using only JohnBoard-Windows.zip and its signature. Never publish JohnBoard-Host-PRIVATE.zip.

For a desktop-only update, skip the host build and packaging, use `./sign-release.ps1 -DesktopOnly` and publish just the desktop ZIP and signature on Kesslur/JohnBoard-Desktop. Keep the existing host release in place.
