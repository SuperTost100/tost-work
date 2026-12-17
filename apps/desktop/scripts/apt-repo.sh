#!/usr/bin/env bash
# Builds the apt repository for Tost Work's .deb packages (#281): the tree under <out>, which GitHub Pages serves at
# https://supertost100.github.io/tost-work/apt (.github/workflows/apt-repository.yml).
#
#   apps/desktop/scripts/apt-repo.sh <out> <file.deb>...
#
# It signs the index with the only secret key in gpg's keyring (GNUPGHOME), or with APT_KEY_ID when that's set, and
# writes the key's public half as <out>/tost-work.gpg, the file users put in /etc/apt/keyrings. The repository has one
# suite, "stable", with one component, "main", and holds exactly the packages it's given: the workflow builds it from
# scratch each time, from the release it publishes.
#
# Needs apt-ftparchive (apt-utils), dpkg-deb and gpg, which ubuntu-latest runners have.
set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "Usage: $0 <out> <file.deb>..." >&2
  exit 2
fi
out=$1
shift

suite=stable
component=main
key=${APT_KEY_ID:-}
if [ -z "$key" ]; then
  # The fingerprint of each secret key: field 10 of gpg's "fpr" lines that follow a "sec" line.
  keys=$(gpg --batch --with-colons --list-secret-keys | awk -F: '$1 == "sec" { want = 1; next } $1 == "fpr" && want { print $10; want = 0 }')
  if [ "$(printf '%s\n' "$keys" | grep -c .)" -ne 1 ]; then
    echo "Expected exactly one secret key in gpg's keyring, or APT_KEY_ID to pick one." >&2
    exit 1
  fi
  key=$keys
fi

if [ -e "$out" ] && [ -n "$(ls -A "$out")" ]; then
  echo "$out isn't empty. The repository is built from scratch, into an empty folder." >&2
  exit 1
fi
mkdir -p "$out/pool/$component"

# Each package goes to pool/main/<first letter>/<name>/, as Debian's own archive lays them out.
arches=()
for deb in "$@"; do
  name=$(dpkg-deb --field "$deb" Package)
  arch=$(dpkg-deb --field "$deb" Architecture)
  if [ -z "$name" ] || [ -z "$arch" ]; then
    echo "$deb has no Package or Architecture field." >&2
    exit 1
  fi
  mkdir -p "$out/pool/$component/${name:0:1}/$name"
  cp "$deb" "$out/pool/$component/${name:0:1}/$name/"
  [[ " ${arches[*]} " == *" $arch "* ]] || arches+=("$arch")
done

cd "$out"
for arch in "${arches[@]}"; do
  dir="dists/$suite/$component/binary-$arch"
  mkdir -p "$dir"
  # Paths in Packages are relative to the repository's root, which is the current folder.
  apt-ftparchive --arch "$arch" packages "pool/$component" > "$dir/Packages"
  gzip -9 --keep --no-name "$dir/Packages"
done

# The Release file lists every index with its hashes. It's written outside dists/ first, so it doesn't list itself.
apt-ftparchive \
  -o "APT::FTPArchive::Release::Origin=Tost Work" \
  -o "APT::FTPArchive::Release::Label=Tost Work" \
  -o "APT::FTPArchive::Release::Suite=$suite" \
  -o "APT::FTPArchive::Release::Codename=$suite" \
  -o "APT::FTPArchive::Release::Architectures=${arches[*]}" \
  -o "APT::FTPArchive::Release::Components=$component" \
  -o "APT::FTPArchive::Release::Description=Tost Work for Debian and Ubuntu" \
  release "dists/$suite" > Release.tmp
mv Release.tmp "dists/$suite/Release"

# InRelease is the signed Release in one file, which apt reads first. Release.gpg is the detached signature that
# older apt versions read instead.
gpg --batch --yes --local-user "$key" --digest-algo SHA512 --clearsign \
  --output "dists/$suite/InRelease" "dists/$suite/Release"
gpg --batch --yes --local-user "$key" --digest-algo SHA512 --armor --detach-sign \
  --output "dists/$suite/Release.gpg" "dists/$suite/Release"
gpg --batch --yes --export "$key" > tost-work.gpg
if [ ! -s tost-work.gpg ]; then
  echo "gpg exported no public key for $key." >&2
  exit 1
fi

# A check that the signature verifies with the key users download, as apt does.
check=$(mktemp -d)
trap 'rm -rf "$check"' EXIT
gpgv --keyring "$PWD/tost-work.gpg" "dists/$suite/InRelease" 2> "$check/gpgv.log" || {
  cat "$check/gpgv.log" >&2
  echo "InRelease doesn't verify with tost-work.gpg." >&2
  exit 1
}

echo "Built the apt repository in $PWD for ${arches[*]}, signed with $key:"
find . -type f | sort
