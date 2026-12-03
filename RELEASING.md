# Windows releases

The [Windows workflow](.github/workflows/windows.yml) verifies each push and pull request. A stable version tag runs the same checks before packaging and publishing a GitHub Release.

## Configure signing

Generate a Tauri updater signing key on a trusted machine outside the repository. The command prompts for a private-key password.

```powershell
npm run tauri signer generate -- --write-keys '<protected path outside the repo>/botcord-updater.key'
```

In **Settings → Secrets and variables → Actions** for the public BotCord repository, set the following values.

| Kind | Name | Value |
| --- | --- | --- |
| Repository variable | `BOTCORD_UPDATER_PUBLIC_KEY` | Contents of the generated `.pub` file |
| Repository secret | `TAURI_SIGNING_PRIVATE_KEY` | Contents of the private key file |
| Repository secret | `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Private-key password |

Use the same key across versions. Protect any offline recovery copy. Keep keys, passwords, bot credentials, and profile data outside Git. The workflow expects public releases and stops if the source repository is private. A private-source deployment needs an authorized public distribution repository and an upload credential scoped to that repository.

## Publish a version

1. Update the version in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json`.
2. Add a matching version section to `CHANGELOG.md` and push the verified changes.
3. Push a stable semantic version tag such as `v0.1.0`.

The workflow publishes the per-user NSIS installer, an x64 MSI, an installer-free ZIP, both installer signatures, `latest.json`, and `checksums.sha256`. Each signed update entry points to its corresponding public installer. The update plugin selects the appropriate installer format. Redo a failed job from the same tag after addressing its failure. Published releases are immutable from this workflow.

## Upgrade smoke test

The 0.1.1 release job installs the 0.1.0 NSIS build and verifies that the updated build preserves appearance settings, saved bot accounts, and the associated Windows credentials. Install 0.1.1 manually over an unsigned 0.1.0 installation to enroll it in signed updates.

Install the previous signed version, change a setting, and save a staging bot account. Open **Settings → About**, check for updates, and install the new version. Reopen BotCord and verify the setting, saved account, and reported version. Perform a separate pass with the MSI if that installer is published. Use a disposable Windows profile when testing a clean installation and uninstallation.
