#!/bin/bash

# Delete the link to the binary
# update-alternatives --remove <name> <path>: 'path' must be the registered alternative binary,
# not the generic symlink — see https://man7.org/linux/man-pages/man1/update-alternatives.1.html
if type update-alternatives >/dev/null 2>&1; then
    update-alternatives --remove '${executable}' '/opt/${sanitizedProductName}/${executable}'
else
    rm -f '/usr/bin/${executable}'
fi

APPARMOR_PROFILE_DEST='/etc/apparmor.d/${executable}'

# Remove and unload apparmor profile.
if [ -f "$APPARMOR_PROFILE_DEST" ]; then
  # Unload the profile from the running kernel before deleting the file so the
  # policy is not left enforced until the next reboot.  Mirror the chroot guard
  # used in the after-install script — live AppArmor operations are not
  # meaningful inside a chroot.
  # https://wiki.debian.org/AppArmor/HowToUse
  if apparmor_status --enabled > /dev/null 2>&1; then
    if ! { [ -x '/usr/bin/ischroot' ] && /usr/bin/ischroot; } && hash apparmor_parser 2>/dev/null; then
      apparmor_parser --remove "$APPARMOR_PROFILE_DEST" || true
    fi
  fi
  rm -f "$APPARMOR_PROFILE_DEST"
fi

# Tost Work: the AppArmor profile for bubblewrap that after-install.tpl adds, removed with the app but kept through an
# upgrade, whose new after-install decides again. When another file defines a profile named "bwrap", as Ubuntu's and the
# one the app's notice has users write do, loading it replaces the package's in the kernel and nothing is unloaded: if
# the load fails, the package's profile stays live until the next boot loads the other. Otherwise the package's profile
# is unloaded, and the other file's, under whatever name, is loaded after it. When the other file doesn't parse or
# compile, nothing is unloaded or loaded, so the package's profile stays live until the next boot.
BWRAP_PROFILE_TARGET='/etc/apparmor.d/tost-work-bwrap'
case "$1" in
  remove|purge)
    if [ -f "$BWRAP_PROFILE_TARGET" ]; then
      BWRAP_OTHER_PROFILE=
      for file in /etc/apparmor.d/*; do
        [ -f "$file" ] && [ "$file" != "$BWRAP_PROFILE_TARGET" ] || continue
        # The files AppArmor skips when it loads the folder, as in after-install.tpl.
        case "$file" in
          */README|*.dpkg-new|*.dpkg-old|*.dpkg-dist|*.dpkg-bak|*.dpkg-remove|*.pacsave|*.pacnew|*.rpmnew|*.rpmsave|*.orig|*.rej|*~) continue ;;
        esac
        [ -e "/etc/apparmor.d/disable/$(basename "$file")" ] && continue
        if grep -qE '^[[:space:]]*(profile[[:space:]]+[^[:space:]]+[[:space:]]+)?"?/usr/bin/bwrap"?([[:space:]]|[{]|$)' "$file"; then
          BWRAP_OTHER_PROFILE=$file
          break
        fi
      done
      if apparmor_status --enabled > /dev/null 2>&1 && ! { [ -x '/usr/bin/ischroot' ] && /usr/bin/ischroot; } && hash apparmor_parser 2>/dev/null; then
        if [ -z "$BWRAP_OTHER_PROFILE" ]; then
          apparmor_parser --remove "$BWRAP_PROFILE_TARGET" || true
        elif BWRAP_OTHER_NAMES=$(apparmor_parser -N "$BWRAP_OTHER_PROFILE" 2>/dev/null) &&
          apparmor_parser --skip-kernel-load --skip-cache "$BWRAP_OTHER_PROFILE" > /dev/null 2>&1; then
          if ! printf '%s\n' "$BWRAP_OTHER_NAMES" | grep -qxF bwrap; then
            apparmor_parser --remove "$BWRAP_PROFILE_TARGET" || true
          fi
          apparmor_parser --replace --write-cache --skip-read-cache "$BWRAP_OTHER_PROFILE" || echo "Couldn't reload $BWRAP_OTHER_PROFILE"
        else
          echo "Couldn't read $BWRAP_OTHER_PROFILE, so the AppArmor profile for bubblewrap stays loaded until the next boot"
        fi
      fi
      rm -f "$BWRAP_PROFILE_TARGET"
    fi
    ;;
esac

# Tost Work: the apt source and key after-install.tpl adds, deleted on purge and kept on remove, as apt keeps other
# configuration. Only a source file the package wrote goes (its first line is the marker), and the key goes with it
# unless another source still names the keyring, such as one the user wrote by hand.
TOST_APT_KEYRING='/etc/apt/keyrings/tost-work.gpg'
TOST_APT_SOURCES='/etc/apt/sources.list.d/tost-work.sources'
TOST_APT_MARKER='# Added by the tost-work package. "apt purge tost-work" removes this file and its key.'
if [ "$1" = purge ] && [ -f "$TOST_APT_SOURCES" ] && [ "$(head -n 1 "$TOST_APT_SOURCES")" = "$TOST_APT_MARKER" ]; then
  rm -f "$TOST_APT_SOURCES"
  if ! grep -qsF "$TOST_APT_KEYRING" /etc/apt/sources.list /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources; then
    rm -f "$TOST_APT_KEYRING"
  fi
fi
