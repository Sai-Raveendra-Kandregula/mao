# Mao webOS TV Client

A webOS TV client application for the **Mao** personal media server, running in hosted mode for LG Smart TVs (webOS 3.0+ through webOS 24+).

---

## Architecture (Hosted Mode)

In hosted mode, the lightweight webOS application is installed on the TV and acts as the smart launcher for your hosted `mao-ui` instance:

1. **Instant OLED Black Launch**: Launches directly in pure `#000000` pitch black without bright flashes.
2. **Auto-Reconnection**: Reads your configured Mao server URL from TV storage (`localStorage`) and auto-connects on launch.
3. **Server Configuration**: If no server is configured or if the server is unreachable, presents a remote-friendly setup card to set or test the server address (e.g. `http://192.168.1.100:5173`).
4. **Magic Remote & D-pad Navigation**: Full support for the Magic Remote air mouse, arrow keys, and OK button.
5. **Back & Reset Shortcuts**:
   - **Back Button**: Returns to server setup or exits the app (`webOS.platformBack()`).
   - **Red Color Button**: Clears saved server address to reconfigure the server.

---

## Project Structure

```
mao-webos/
├── appinfo.json          # webOS application manifest
├── index.html            # Hosted launcher entry point
├── css/
│   └── style.css         # OLED dark theme and spatial navigation styles
├── js/
│   ├── webOSTV.js        # LG webOS TV platform bridge
│   └── app.js            # Connection manager and remote navigation
├── icon.png              # 80x80 app tile icon
├── largeIcon.png         # 130x130 launcher icon
├── bgImage.png           # 1920x1080 background
├── splashBackground.png  # 1920x1080 splash screen
├── package.json          # Build and ares-cli scripts
└── com.mao.app_1.0.0_all.ipk  # Packaged webOS application
```

---

## Building the `.ipk` Package

Build using `ares-package` (`@webos-tools/cli`):

```bash
cd mao-webos
ares-package .
# or
npm run build
```

This packages the application into `com.mao.app_1.0.0_all.ipk`.

---

## Installing on LG webOS TV

### Option A: Using WebOS Dev Manager (GUI - Recommended)

1. Enable **Developer Mode** on your LG TV via the *Developer Mode* app from the LG Content Store.
2. Download [webos-dev-manager](https://github.com/webosbrew/dev-manager-desktop) on your computer.
3. Connect to your TV using the IP and Passphrase displayed in the Dev Mode app.
4. Click **Install .ipk** and select `mao-webos/com.mao.app_1.0.0_all.ipk`.

### Option B: Using `ares-cli`

```bash
# Add TV device
ares-setup-device

# Install the IPK
ares-install --device <device-name> com.mao.app_1.0.0_all.ipk

# Launch the app
ares-launch --device <device-name> com.mao.app
```
