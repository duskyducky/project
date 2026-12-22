# Project: D_D

Copies a Google Drive folder to an external volume you choose. Never deletes from the volume.
Targets: Windows 10, Windows 11, macOS 10.15+ (Electron 33).

## Easiest: get the Windows .exe
**On a Windows PC:** double-click `build-windows.bat`. It downloads rclone, builds everything and opens the
folder containing `ProjectDD-Setup.exe` (needs Node.js, it will open the download page if missing).

**No Windows PC?** Upload this folder to a GitHub repository. In the Actions tab, run "Build apps".
When it finishes, download `Windows-installer` (the .exe), `Mac-arm64-installer` and `Mac-x64-installer` (the .dmg files) from the run page.

## Manual build (once, ON the OS you want the app for)
1. Install Node.js (https://nodejs.org).
2. Download rclone for that OS (https://rclone.org/downloads/) and put `rclone.exe` (Windows)
   or `rclone` (Mac) in `bin/`. On Mac pick the build matching your chip (Apple Silicon = arm64,
   Intel = amd64). Or skip this and just install rclone on the machine.
3. In this folder run:

    npm install
    npm run dist

Installer appears in `dist/`: .exe (Windows) or .dmg (Mac). A Windows installer can't be built
on a Mac and vice versa, so run the build on each OS.

## First launch notes
- Windows: SmartScreen may warn about an unsigned app. Click "More info" > "Run anyway".
- Windows local build error "Cannot create symbolic link": right-click `build-windows.bat` > Run as administrator
  (or turn on Developer Mode). The GitHub build doesn't have this problem.
- Mac: first time, right-click the app > Open > Open (the app is unsigned). Allow access to removable volumes if asked.
  The GitHub build makes two dmg files: `arm64` for Apple Silicon (M1 and newer) and `x64` for Intel Macs.
- "Run at startup" only works from the installed app, not `npm start`.

## The two sync buttons
- **Add files only**: adds new and changed files into `<volume>/DriveBackup/<Drive folder>/`. Everything already there stays.
  If a file was changed in Drive, the old version is kept in `<volume>/DriveBackup_versions/<Drive folder>/<date>/`.
  (This is also what "Run at startup" does.)
- **Create new copy**: makes a brand-new folder `<volume>/DriveBackup_Snapshots/<Drive folder>/<date and time>/`
  containing all the current files. Nothing existing is touched.

Nothing is ever deleted from the volume in either mode.

## Settings (gear icon)
Language (English / العربية, with right-to-left layout), appearance (system / light / dark), six accent colors,
run at startup, and how long to wait for the drive at startup.

## Google sign-in key (needed once)
rclone's shared Google key is rate-limited and is being retired by Google during 2026, so the app needs **your own free key**.
Open **Settings** (gear) > **Google sign-in key**, which has the steps built in (English and Arabic):
1. Google Cloud Console: create a project and enable the **Google Drive API**.
2. Google Auth Platform: app name + your email, Audience **External**, then set publishing status to **In production**
   (otherwise sign-in expires every 7 days).
3. Create an **OAuth client** of type **Desktop app**, then paste the **Client ID** and **Client secret** into the app.
4. Press **Connect Google Drive**. If Google says the app isn't verified: Advanced > Go to the app > Allow (normal for your own key).
The key belongs to your own Google account and is stored only on your computer.

## Use
1. Connect Google Drive (opens your browser to sign in).
2. Load folders, pick the Drive folder.
3. Choose the external volume for this job.
4. Sync now, or tick "Run at startup". At login it waits up to 5 minutes for the volume,
   syncs silently, then quits.

## Logo / name
The icon is `build/icon.svg` (rendered to `build/icon.png`, used for the .exe/.dmg). The on-screen name is set in
`index.html` (`app_title`); the installer name is `productName` in `package.json` (colons aren't allowed in file names).

## Troubleshooting
- The app keeps its own Google login (`rclone.conf`), separate from any rclone setup you already have, so it never touches your other remotes.
- Silent startup runs have no window, so they write a log: `sync.log` in the app's data folder
  (Windows: `%APPDATA%\Project D_D`, Mac: `~/Library/Application Support/Project D_D`).
- If you open the app while a startup sync is running, the window appears and shows the sync continuing.
