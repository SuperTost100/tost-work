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
# upgrade, whose new after-install decides again. When another file claims /usr/bin/bwrap, the handoff is the one in
# after-install.tpl: the other file is loaded first, the package's profile is unloaded only after the kernel accepted
# it (when the other isn't named "bwrap" and so didn't replace it), and the package's file goes once the other loaded.
# When the other doesn't load, the file stays, so bubblewrap keeps a profile at the next boot. After a remove,
# "apt purge tost-work" tries again. After a purge dpkg runs none of the package's scripts again, so the message gives
# the user's own steps.
BWRAP_PROFILE_TARGET='/etc/apparmor.d/tost-work-bwrap'

# The same as in after-install.tpl.
bwrap_hand_over() {
  local names
  names=$(apparmor_parser -N "$1" 2>/dev/null) || return 1
  apparmor_parser --replace --write-cache --skip-read-cache "$1" || return 1
  printf '%s\n' "$names" | grep -qxF bwrap && return 0
  apparmor_parser --remove "$BWRAP_PROFILE_TARGET" && return 0
  [ -r /sys/kernel/security/apparmor/profiles ] && ! grep -q '^bwrap (' /sys/kernel/security/apparmor/profiles && return 0
  echo "The package's AppArmor profile for bubblewrap couldn't be unloaded, so it stays loaded next to $1 until the computer restarts, and bubblewrap may not start until then. Restart the computer to finish."
}

case "$1" in
  remove|purge)
    if [ -f "$BWRAP_PROFILE_TARGET" ]; then
      BWRAP_OTHER_PROFILE=
      BWRAP_KEEP=no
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
        elif ! bwrap_hand_over "$BWRAP_OTHER_PROFILE"; then
          BWRAP_KEEP=yes
        fi
      fi
      if [ "$BWRAP_KEEP" = yes ] && [ "$1" = purge ]; then
        echo "Couldn't hand bubblewrap over to $BWRAP_OTHER_PROFILE, so $BWRAP_PROFILE_TARGET stays. Once \"sudo apparmor_parser -r $BWRAP_OTHER_PROFILE\" works, run \"sudo rm $BWRAP_PROFILE_TARGET\" and restart the computer."
      elif [ "$BWRAP_KEEP" = yes ]; then
        echo "Couldn't hand bubblewrap over to $BWRAP_OTHER_PROFILE, so $BWRAP_PROFILE_TARGET stays. Once that file loads, run \"sudo apt purge tost-work\"."
      else
        rm -f "$BWRAP_PROFILE_TARGET"
      fi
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
