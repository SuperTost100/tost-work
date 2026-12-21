#!/bin/bash

if type update-alternatives >/dev/null 2>&1; then
    # Remove previous link if it doesn't use update-alternatives
    if [ -L '/usr/bin/${executable}' -a -e '/usr/bin/${executable}' -a "`readlink '/usr/bin/${executable}'`" != '/etc/alternatives/${executable}' ]; then
        rm -f '/usr/bin/${executable}'
    fi
    update-alternatives --install '/usr/bin/${executable}' '${executable}' '/opt/${sanitizedProductName}/${executable}' 100 || ln -sf '/opt/${sanitizedProductName}/${executable}' '/usr/bin/${executable}'
else
    ln -sf '/opt/${sanitizedProductName}/${executable}' '/usr/bin/${executable}'
fi

# Check if user namespaces are supported by the kernel and working with a quick test:
if ! { [[ -L /proc/self/ns/user ]] && unshare --user true; }; then
    # Use SUID chrome-sandbox only on systems without user namespaces:
    chmod 4755 '/opt/${sanitizedProductName}/chrome-sandbox' || true
else
    chmod 0755 '/opt/${sanitizedProductName}/chrome-sandbox' || true
fi

if hash update-mime-database 2>/dev/null; then
    update-mime-database /usr/share/mime || true
fi

if hash update-desktop-database 2>/dev/null; then
    update-desktop-database /usr/share/applications || true
fi

# Install apparmor profile. (Ubuntu 24+)
# First check if the version of AppArmor running on the device supports our profile.
# This is in order to keep backwards compatibility with Ubuntu 22.04 which does not support abi/4.0.
# In that case, we just skip installing the profile since the app runs fine without it on 22.04.
#
# Those apparmor_parser flags are akin to performing a dry run of loading a profile.
# https://wiki.debian.org/AppArmor/HowToUse#Dumping_profiles
#
# Unfortunately, at the moment AppArmor doesn't have a good story for backwards compatibility.
# https://askubuntu.com/questions/1517272/writing-a-backwards-compatible-apparmor-profile
if apparmor_status --enabled > /dev/null 2>&1; then
  APPARMOR_PROFILE_SOURCE='/opt/${sanitizedProductName}/resources/apparmor-profile'
  APPARMOR_PROFILE_TARGET='/etc/apparmor.d/${executable}'
  if apparmor_parser --skip-kernel-load --debug "$APPARMOR_PROFILE_SOURCE" > /dev/null 2>&1; then
    cp -f "$APPARMOR_PROFILE_SOURCE" "$APPARMOR_PROFILE_TARGET"

    # Updating the current AppArmor profile is not possible and probably not meaningful in a chroot'ed environment.
    # Use cases are for example environments where images for clients are maintained.
    # There, AppArmor might correctly be installed, but live updating makes no sense.
    if ! { [ -x '/usr/bin/ischroot' ] && /usr/bin/ischroot; } && hash apparmor_parser 2>/dev/null; then
      # Extra flags taken from dh_apparmor:
      # > By using '-W -T' we ensure that any abstraction updates are also pulled in.
      # https://wiki.debian.org/AppArmor/Contribute/FirstTimeProfileImport
      apparmor_parser --replace --write-cache --skip-read-cache "$APPARMOR_PROFILE_TARGET"
    fi
  else
    echo "Skipping the installation of the AppArmor profile as this version of AppArmor does not seem to support the bundled profile"
  fi
fi


# Tost Work: the AppArmor profile that lets bubblewrap create user namespaces, which the AIs' sandboxes need (#281).
# Ubuntu 24.04 blocks them for any program without such a profile and ships none for /usr/bin/bwrap. Ubuntu 25.10 and
# later ship their own (/etc/apparmor.d/bwrap-userns-restrict), and a user who followed the app's notice has written
# /etc/apparmor.d/bwrap. The kernel refuses to start a program two different profiles claim, so this profile goes in
# only when no other file claims /usr/bin/bwrap, and goes away when one appears, as after an upgrade to Ubuntu 26.04.
# Ubuntu's profile and the notice's are named "bwrap", like the package's, so loading one replaces the other in the
# kernel. A profile under another name doesn't, so the package's is unloaded, but only after the kernel has accepted the
# other. The package's file is deleted once the other loaded, even if the unload failed, so the next boot loads only
# the other. Until the other loads, bubblewrap keeps the package's profile, at the next boot too, and the next
# configure (sudo dpkg-reconfigure tost-work) tries the handoff again.
BWRAP_PROFILE_SOURCE='/usr/share/tost-work/apparmor/bwrap'
BWRAP_PROFILE_TARGET='/etc/apparmor.d/tost-work-bwrap'

# The first other profile file in /etc/apparmor.d that attaches to /usr/bin/bwrap and isn't disabled. Files AppArmor
# itself skips when it loads the folder don't count: the names below, from libapparmor's list, and dot files, which the
# glob leaves out.
other_bwrap_profile() {
  local file
  for file in /etc/apparmor.d/*; do
    [ -f "$file" ] && [ "$file" != "$BWRAP_PROFILE_TARGET" ] || continue
    case "$file" in
      */README|*.dpkg-new|*.dpkg-old|*.dpkg-dist|*.dpkg-bak|*.dpkg-remove|*.pacsave|*.pacnew|*.rpmnew|*.rpmsave|*.orig|*.rej|*~) continue ;;
    esac
    [ -e "/etc/apparmor.d/disable/$(basename "$file")" ] && continue
    if grep -qE '^[[:space:]]*(profile[[:space:]]+[^[:space:]]+[[:space:]]+)?"?/usr/bin/bwrap"?([[:space:]]|[{]|$)' "$file"; then
      echo "$file"
      return
    fi
  done
}

# Loads the other profile file into the kernel, then unloads the package's profile if the other has another name. It
# fails, leaving the package's profile loaded, only when the other file doesn't load (a file that doesn't parse or
# compile changes nothing in the kernel). When the package's profile is still loaded after the unload, it says that a
# restart finishes the handoff. A profile that's already unloaded, as after a handoff that stopped halfway, counts as
# unloaded.
bwrap_hand_over() {
  local names
  names=$(apparmor_parser -N "$1" 2>/dev/null) || return 1
  apparmor_parser --replace --write-cache --skip-read-cache "$1" || return 1
  printf '%s\n' "$names" | grep -qxF bwrap && return 0
  apparmor_parser --remove "$BWRAP_PROFILE_TARGET" && return 0
  [ -r /sys/kernel/security/apparmor/profiles ] && ! grep -q '^bwrap (' /sys/kernel/security/apparmor/profiles && return 0
  echo "The package's AppArmor profile for bubblewrap couldn't be unloaded, so it stays loaded next to $1 until the computer restarts, and bubblewrap may not start until then. Restart the computer to finish."
}

# Only on a kernel that restricts user namespaces through AppArmor: Ubuntu's, from 23.10 on.
if apparmor_status --enabled > /dev/null 2>&1 && [ -e /proc/sys/kernel/apparmor_restrict_unprivileged_userns ]; then
  BWRAP_OTHER_PROFILE=$(other_bwrap_profile)
  BWRAP_LIVE=yes
  if { [ -x '/usr/bin/ischroot' ] && /usr/bin/ischroot; } || ! hash apparmor_parser 2>/dev/null; then
    BWRAP_LIVE=no
  fi
  if [ -z "$BWRAP_OTHER_PROFILE" ]; then
    # Ubuntu 22.04's AppArmor can't read abi/4.0, and it doesn't restrict user namespaces anyway.
    if apparmor_parser --skip-kernel-load --debug "$BWRAP_PROFILE_SOURCE" > /dev/null 2>&1; then
      cp -f "$BWRAP_PROFILE_SOURCE" "$BWRAP_PROFILE_TARGET"
      if [ "$BWRAP_LIVE" = yes ] && ! apparmor_parser --replace --write-cache --skip-read-cache "$BWRAP_PROFILE_TARGET"; then
        echo "Couldn't load the AppArmor profile for bubblewrap, so it wasn't installed. Tost Work shows what to do when a task needs it."
        rm -f "$BWRAP_PROFILE_TARGET"
      fi
    else
      echo "Skipping the AppArmor profile for bubblewrap, as this version of AppArmor can't read it"
    fi
  elif [ -f "$BWRAP_PROFILE_TARGET" ]; then
    # Without a live kernel to load into, the next boot loads the other file on its own.
    if [ "$BWRAP_LIVE" = no ] || bwrap_hand_over "$BWRAP_OTHER_PROFILE"; then
      rm -f "$BWRAP_PROFILE_TARGET"
    else
      echo "Couldn't hand bubblewrap over to $BWRAP_OTHER_PROFILE, so the package's AppArmor profile for it stays. Once that file loads, run: sudo dpkg-reconfigure tost-work"
    fi
  fi
fi

# Tost Work: the apt source for the repository on GitHub Pages (#281), added the way Google Chrome's package adds its own,
# so a .deb downloaded from a release gets new versions with the system's updates too, as Settings says. It's added only
# when no source for the repository exists yet: apt refuses two sources for the same address with different Signed-By
# keyrings, and a user who followed the manual steps already has one. It's also added only when neither of its two files
# exists, so the package never takes over a file it didn't write. The first line marks the source file as the package's,
# so after-remove.tpl deletes it on purge and leaves a source the user wrote alone. On every upgrade the keyring of the
# package's own source is copied again from the package, so a new signing key, shipped next to the old one while the key
# is replaced (apt-repository.yml), arrives with a package update.
TOST_APT_ADDRESS='supertost100\.github\.io/tost-work/apt'
TOST_APT_KEY_SOURCE='/usr/share/tost-work/apt/tost-work.gpg'
TOST_APT_KEYRING='/etc/apt/keyrings/tost-work.gpg'
TOST_APT_SOURCES='/etc/apt/sources.list.d/tost-work.sources'
TOST_APT_MARKER='# Added by the tost-work package. "apt purge tost-work" removes this file and its key.'

tost_apt_source_is_ours() {
  [ -f "$TOST_APT_SOURCES" ] && [ "$(head -n 1 "$TOST_APT_SOURCES")" = "$TOST_APT_MARKER" ]
}

# Whether a source the package didn't write already points at the repository, in either format, outside a comment.
tost_apt_other_source() {
  local file
  for file in /etc/apt/sources.list /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources; do
    [ -f "$file" ] || continue
    if [ "$file" = "$TOST_APT_SOURCES" ] && tost_apt_source_is_ours; then
      continue
    fi
    if grep -qiE "^[^#]*$TOST_APT_ADDRESS" "$file"; then
      return 0
    fi
  done
  return 1
}

# The key in /etc/apt/keyrings and the deb822 source, written to a temporary file first so apt never reads half of it.
# A key left without its source is taken away again, or the next configure would take it for someone else's.
tost_apt_add_source() {
  install -d -m 0755 /etc/apt/keyrings || return 1
  install -m 0644 "$TOST_APT_KEY_SOURCE" "$TOST_APT_KEYRING" || return 1
  if ! printf '%s\n' "$TOST_APT_MARKER" \
    'Types: deb' \
    'URIs: https://supertost100.github.io/tost-work/apt' \
    'Suites: stable' \
    'Components: main' \
    'Architectures: amd64' \
    "Signed-By: $TOST_APT_KEYRING" > "$TOST_APT_SOURCES.tmp" \
    || ! chmod 0644 "$TOST_APT_SOURCES.tmp" || ! mv -f "$TOST_APT_SOURCES.tmp" "$TOST_APT_SOURCES"; then
    rm -f "$TOST_APT_SOURCES.tmp" "$TOST_APT_KEYRING"
    return 1
  fi
}

if [ "$1" = configure ] && [ -f "$TOST_APT_KEY_SOURCE" ]; then
  if tost_apt_source_is_ours; then
    install -m 0644 "$TOST_APT_KEY_SOURCE" "$TOST_APT_KEYRING" || echo "Couldn't update $TOST_APT_KEYRING"
  elif ! tost_apt_other_source; then
    if [ -e "$TOST_APT_SOURCES" ] || [ -e "$TOST_APT_KEYRING" ]; then
      echo "Didn't add the apt source for Tost Work: $TOST_APT_SOURCES or $TOST_APT_KEYRING exists and isn't the package's."
    elif ! tost_apt_add_source; then
      echo "Couldn't add the apt source for Tost Work, so it won't get updates through apt."
    fi
  fi
fi
