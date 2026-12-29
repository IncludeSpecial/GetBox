<p align="center">
  <img src="data/logo.svg" alt="GetBox" width="88" height="88" />
</p>

<h1 align="center">GetBox</h1>

<p align="center">
  <b>An app store for Windows.</b> Find apps, install them individually or in bundles, and check for updates.<br/>
  Browse the GetBox catalog, winget, Scoop and Chocolatey in one window.
</p>

<p align="center">
  <a href="https://github.com/IncludeSpecial/GetBox/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/IncludeSpecial/GetBox?color=66c0f4"></a>
  <a href="https://github.com/IncludeSpecial/GetBox/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/IncludeSpecial/GetBox/total"></a>
  <a href="https://github.com/IncludeSpecial/GetBox/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/IncludeSpecial/GetBox/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Windows 10/11 x64" src="https://img.shields.io/badge/Windows-10%20%7C%2011%20x64-0078D4">
</p>

<p align="center">
  <a href="https://github.com/IncludeSpecial/GetBox/releases/latest"><b>⬇ Download GetBox</b></a>
  &nbsp;·&nbsp; <a href="#quick-start">Quick start</a>
  &nbsp;·&nbsp; <a href="#keyboard-shortcuts">Keyboard shortcuts</a>
  &nbsp;·&nbsp; <a href="#faq">FAQ</a>
  &nbsp;·&nbsp; <a href="CHANGELOG.md">Changelog</a>
  &nbsp;·&nbsp; <a href="README.md">Русский</a>
</p>

<p align="center">
  <img src="docs/screenshots/home.webp" alt="GetBox home with the sidebar, recommendations and app bundles" width="900" />
</p>

> The screenshots show the Russian interface. Select **EN** next to the search box to switch to English.

## Why

Setting up a new PC? Add a browser, a file archiver and an editor to the same queue. GetBox downloads and installs them in order.

- **Direct downloads** use links and SHA256 checksums from WinGet manifests or the publisher’s download page. GetBox checks each file before running it.
- **Silent installation** is on by default. Some installers may still ask for confirmation.
- **Update checks** cover the apps reported by your enabled package managers.

## Features

- **Catalog** in the new version has 372 curated apps in 20 categories. Sort by name or put recommended apps first.
- **All packages** filters the local index by source, name or ID. It includes WinGet, active Scoop buckets and up to 1,000 popular Chocolatey packages. The last usable list remains available if a source goes offline.
- **Updates** lets you update apps individually or all at once, browse history by day and roll back supported packages.
- **Bundles** lets you choose individual apps from 24 sets for study, gaming, development and more.
- **Queue** shows installation progress and lets you cancel or retry a job.
- **Appearance** offers five themes (including Windows 11 with Mica), a custom accent color, 90–125% scale and four list views.
- **Self-update** (1.3.0+) downloads new versions of GetBox in the background and verifies the SHA256 checksum.

<p align="center">
  <img src="docs/screenshots/themes.webp" alt="GetBox home in the light theme" width="900" /><br/>
  <sub>Classic · Light · OLED · High contrast · Windows 11</sub>
</p>

## Quick start

GetBox runs on **Windows 10 or 11 (x64)**. You need an internet connection to download apps.

1. Download **`GetBox-<version>-portable.exe`** from the [latest release](https://github.com/IncludeSpecial/GetBox/releases/latest). See the [FAQ](#faq) to check the file against the release checksum.
2. Open the file as a regular user. GetBox itself needs no installation.
3. On first launch GetBox checks winget and Scoop and starts setup if needed. For Chocolatey, choose **Allow install (UAC)** or **Skip**.
4. Open **Catalog**, choose an app and click **Install**. Watch its progress in **Queue**.

> This guide describes the `main` branch. Navigation and shortcuts may differ in the published release.

## Using GetBox

### Navigation and search

Use the sidebar to browse the **Catalog** by category, open **Favorites** or see the apps GetBox detected under **Installed**. Expand **Providers** at the bottom to check which package managers are available.

Search by name, keyword or package ID such as `Microsoft.VisualStudioCode`. Local matches appear first, followed by results from enabled package managers. Press **Enter** to search immediately. A **from cache** label indicates saved results. If a search fails, choose **Retry**.

### Keyboard shortcuts

| Keys | Action |
|---|---|
| <kbd>Ctrl</kbd> + <kbd>K</kbd> or <kbd>Ctrl</kbd> + <kbd>F</kbd> | Focus the search box and select its contents. Both shortcuts work on Russian and English keyboard layouts. |
| <kbd>Esc</kbd> in the search box | Clear the query and return to the previous section. |
| <kbd>Tab</kbd> or <kbd>Shift</kbd> + <kbd>Tab</kbd> | Move to the next or previous control. |
| <kbd>Enter</kbd> on an app name | Open the app details. |
| <kbd>Esc</kbd> in app details or the queue | Close the panel. Queued jobs keep running. |

### Installing and updating apps

- Select an **app name** to read its description and check its source. Explore **Often installed together** and **Alternatives**, then choose **Back** to return. Closing the dialog returns keyboard focus to the control that opened it.
- Click **Install** for each app. Open **Queue** at the top right to monitor progress, cancel a job or retry a failed installation. In a narrow window the queue opens over the catalog.
- Open **Bundles** in the sidebar and search by app or bundle name. For example, Developer starter includes Git, Node.js LTS and Visual Studio Code. Clear any apps you don’t need and click **Install**. GetBox skips installed and queued apps.
- In **All packages**, filter by name or package ID and switch to **Table** to compare versions and sources. Choose **Refresh index** if the list is empty or out of date.
- The number next to **Updates** shows how many updates are available. Choose **Check**, then **Update** or **Update all**. When **Roll back to …** appears in the history, GetBox can request the previous version from the same package manager. Rollback depends on that version still being available.

<p align="center"><img src="docs/screenshots/updates.webp" alt="Updates with history and rollback" width="760" /></p>

### Appearance and accessibility

Open **Settings → Appearance** at the bottom of the sidebar to select a theme, accent color and scale from 90% to 125%. Try **High contrast** for greater visibility. GetBox outlines the control with keyboard focus and respects the system preference for reduced motion.

Use the buttons next to a list heading to switch between **Cards**, **List**, **Table** and **Tiles**.

### Automatic updates

Under **Updates → Automatic updates**, choose whether to check at launch and every six hours. Background installation is a separate option.

For GetBox itself, open **Settings → GetBox** to check manually, enable background downloads or choose the **Stable** or **Beta** channel. When the portable app has downloaded and verified an update, click **Update to …** in the title bar and choose **Restart** or **On exit**.

> If you're running 1.2.x, update once manually. Close GetBox and replace the old executable with the new release. Your settings and favorites are preserved.

## FAQ

<details>
<summary><b>Is it safe? Where do programs come from?</b></summary>

For direct catalog downloads, GetBox uses HTTPS and compares the SHA256 checksum against the winget manifest. If the checksums differ, GetBox refuses to run that file and may try installing through a package manager. In “All packages” the listed package manager handles installation and verification.
</details>

<details>
<summary><b>How do I verify the download?</b></summary>

Download the matching `.sha256` file next to the executable on the release page. Open PowerShell in your download folder and run the following command.

```powershell
Get-FileHash -Path .\GetBox-*-portable.exe -Algorithm SHA256
```

Compare the `Hash` for the downloaded executable with the first value in the `.sha256` file. Letter case does not matter. If they differ, do not run the file.
</details>

<details>
<summary><b>Do I need administrator rights?</b></summary>

Run GetBox as a regular user. Running it as an administrator can prevent Scoop from installing. Windows may ask for approval when you install Chocolatey or individual apps.
</details>

<details>
<summary><b>What if an installation fails?</b></summary>

Read the error in **Queue** and choose **Retry**. If the source is unavailable, look for another source under **All packages**. If the issue persists, [open an issue](https://github.com/IncludeSpecial/GetBox/issues/new). You can copy a report from **Settings → GetBox → Diagnostics**. Review it before posting.
</details>

<details>
<summary><b>Where is data stored and how do I uninstall?</b></summary>

Close GetBox and delete the portable executable. The cache, package index, update history and `runtime` folder remain under `%LOCALAPPDATA%\GetBox\`. Check the contents of `runtime` before cleaning up, as it can contain Scoop and apps installed through it. Settings and favorites live in the Electron profile, usually under `%APPDATA%\GetBox\`.
</details>

## Feedback and development

- Bugs and catalog requests — [open an issue](https://github.com/IncludeSpecial/GetBox/issues/new).
- Changes — [CHANGELOG.md](CHANGELOG.md) and [Releases](https://github.com/IncludeSpecial/GetBox/releases).
- To run from source on Windows, install Node.js with npm. CI uses Node.js 22. In the repository root, run `npm ci`, then `npm run dev`. For building and adding apps, see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) (Russian).
