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
# upgrade, whose new after-install decides again. Unloading it drops the profile named "bwrap" from the kernel, so
# another file that defines one, such as the one the app's notice has users write, is loaded again.
BWRAP_PROFILE_TARGET='/etc/apparmor.d/tost-work-bwrap'
case "$1" in
  remove|purge)
    if [ -f "$BWRAP_PROFILE_TARGET" ]; then
      if apparmor_status --enabled > /dev/null 2>&1 && ! { [ -x '/usr/bin/ischroot' ] && /usr/bin/ischroot; } && hash apparmor_parser 2>/dev/null; then
        apparmor_parser --remove "$BWRAP_PROFILE_TARGET" || true
        rm -f "$BWRAP_PROFILE_TARGET"
        for file in /etc/apparmor.d/*; do
          [ -f "$file" ] || continue
          [ -e "/etc/apparmor.d/disable/$(basename "$file")" ] && continue
          if grep -qE '^[[:space:]]*(profile[[:space:]]+[^[:space:]]+[[:space:]]+)?"?/usr/bin/bwrap"?([[:space:]]|[{]|$)' "$file"; then
            apparmor_parser --replace --write-cache --skip-read-cache "$file" || echo "Couldn't reload $file"
            break
          fi
        done
      fi
      rm -f "$BWRAP_PROFILE_TARGET"
    fi
    ;;
esac
