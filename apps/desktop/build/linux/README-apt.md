# README text for the apt repository

This is the README's install text for Ubuntu and Debian, to add to `README.md` when the apt repository is first published with 0.2.0-alpha. Until then the README doesn't mention the repository, because its address answers 404. Each part below says where it goes in the README's "Install" section.

## Changes to the existing install text

In the table of downloads, the Linux row becomes:

```markdown
| Linux (64-bit Intel or AMD) | `Tost.Work-<version>.AppImage`, or on Ubuntu and Debian `tost-work_<version>_amd64.deb` ([Install on Ubuntu or Debian](#install-on-ubuntu-or-debian)) |
```

The Linux bullet becomes:

```markdown
- **Linux:** on Ubuntu, Debian and the distributions built on them, install the `.deb` ([Install on Ubuntu or Debian](#install-on-ubuntu-or-debian)), which also sets up the AIs' sandbox and gets new versions through apt. Elsewhere, make the AppImage executable (`chmod +x Tost.Work-*.AppImage`) and open it. AppImages need FUSE 2, which Ubuntu 24.04 and later don't install by default: `sudo apt install libfuse2t64`. The AIs run their commands in a sandbox that needs `bubblewrap`, and `socat` for Claude Code. When something is missing, the app shows the commands to install it.
```

At the end of the paragraph about updates, add:

```markdown
A copy installed from the `.deb` doesn't update itself: new versions arrive with the system's software updates.
```

## New section, after the paragraph about updates

````markdown
### Install on Ubuntu or Debian

From 0.2.0-alpha on, Tost Work comes as a `.deb` package for 64-bit Intel and AMD computers, and it installs and updates like the system's other software. The package also installs `bubblewrap` and `socat`, which the AIs' sandbox needs, and on Ubuntu 24.04 the AppArmor rule that lets `bubblewrap` run. New versions come from Tost Work's apt repository, which carries full releases only, not the `-dev` builds.

Download `tost-work_<version>_amd64.deb` from the [releases page](https://github.com/SuperTost100/tost-work/releases) and install it from the folder you saved it in:

```bash
sudo apt install ./tost-work_*_amd64.deb
```

The package adds the apt repository and its signing key by itself, as `/etc/apt/sources.list.d/tost-work.sources` and `/etc/apt/keyrings/tost-work.gpg`, so the system's software updates bring new versions from then on.

<details>
<summary>Add the repository yourself instead</summary>

If you'd rather install from the repository without downloading the `.deb` first:

1. Add the repository's signing key:

   ```bash
   sudo install -d -m 0755 /etc/apt/keyrings
   wget -qO- https://supertost100.github.io/tost-work/apt/tost-work.gpg | sudo tee /etc/apt/keyrings/tost-work.gpg > /dev/null
   ```

2. Add the repository:

   ```bash
   sudo tee /etc/apt/sources.list.d/tost-work.sources > /dev/null <<'EOF'
   Types: deb
   URIs: https://supertost100.github.io/tost-work/apt
   Suites: stable
   Components: main
   Architectures: amd64
   Signed-By: /etc/apt/keyrings/tost-work.gpg
   EOF
   ```

3. Install Tost Work:

   ```bash
   sudo apt update
   sudo apt install tost-work
   ```

The package sees that a source for the repository exists and doesn't add a second one.

</details>

To remove Tost Work, run `sudo apt remove tost-work`, which keeps the repository so a later install still gets updates. `sudo apt purge tost-work` also deletes the repository and key the package added. If you added them yourself, delete the two files from the steps above.
````
