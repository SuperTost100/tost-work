/** @vitest-environment node */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// The bubblewrap profile's part of the .deb's after-install and after-remove scripts, run against a fake system: the
// system paths point into a temporary folder, and apparmor_parser is a stub that keeps the "kernel" in a file, one
// loaded profile name per line, which the scripts read as /sys/kernel/security/apparmor/profiles.
const linux = join(import.meta.dirname, "../../build/linux");

function section(file: string): string {
  const text = readFileSync(join(linux, file), "utf8");
  const start = text.indexOf("# Tost Work: the AppArmor profile");
  const end = text.indexOf("# Tost Work: the apt source");
  return text.slice(start, end);
}

const PARSER = `#!/bin/bash
kernel="$FAKE_ROOT/sys/kernel/security/apparmor/profiles"
file="\${@: -1}"
names() { sed -nE 's/^[[:space:]]*profile[[:space:]]+([^[:space:]]+).*/\\1/p' "$file"; }
case "$1" in
  -N) names ;;
  --skip-kernel-load) ! grep -q BROKEN "$file" ;;
  --replace)
    grep -q -e BROKEN -e WONTLOAD "$file" && exit 1
    for n in $(names); do grep -qxF "$n (unconfined)" "$kernel" || echo "$n (unconfined)" >> "$kernel"; done ;;
  --remove)
    grep -q NOUNLOAD "$file" && exit 1
    for n in $(names); do
      grep -qxF "$n (unconfined)" "$kernel" || exit 1
      grep -vxF "$n (unconfined)" "$kernel" > "$kernel.new"; mv "$kernel.new" "$kernel"
    done ;;
esac
`;

const OWN = readFileSync(join(linux, "bwrap.apparmor"), "utf8");
const OTHER =
  "abi <abi/4.0>,\nprofile bwrap-userns-restrict /usr/bin/bwrap flags=(attach_disconnected) {\n  userns,\n}\n";

let root: string;
let kernel: string;
let target: string;

async function run(file: string, arg: string): Promise<string> {
  const script = section(file)
    .replaceAll("/etc/apparmor.d", `${root}/etc/apparmor.d`)
    .replaceAll("/usr/share/tost-work", `${root}/usr/share/tost-work`)
    .replaceAll("/proc/sys/kernel", `${root}/proc/sys/kernel`)
    .replaceAll("/sys/kernel/security", `${root}/sys/kernel/security`)
    .replaceAll("/usr/bin/ischroot", `${root}/usr/bin/ischroot`);
  const result = spawnSync("bash", ["-c", script, "script", arg], {
    env: { ...process.env, PATH: `${root}/bin:${process.env.PATH}`, FAKE_ROOT: root },
    encoding: "utf8",
  });
  expect(result.status).toBe(0);
  return result.stdout;
}

const loaded = async () => (await readFile(kernel, "utf8")).split("\n").filter(Boolean);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "bwrap-scripts-"));
  for (const dir of ["bin", "etc/apparmor.d/disable", "usr/share/tost-work/apparmor", "proc/sys/kernel"]) {
    await mkdir(join(root, dir), { recursive: true });
  }
  await mkdir(join(root, "sys/kernel/security/apparmor"), { recursive: true });
  kernel = join(root, "sys/kernel/security/apparmor/profiles");
  target = join(root, "etc/apparmor.d/tost-work-bwrap");
  await writeFile(join(root, "bin/apparmor_parser"), PARSER);
  await writeFile(join(root, "bin/apparmor_status"), "#!/bin/sh\nexit 0\n");
  await chmod(join(root, "bin/apparmor_parser"), 0o755);
  await chmod(join(root, "bin/apparmor_status"), 0o755);
  await writeFile(join(root, "proc/sys/kernel/apparmor_restrict_unprivileged_userns"), "1\n");
  await writeFile(join(root, "usr/share/tost-work/apparmor/bwrap"), OWN);
  // The package's profile is installed and loaded, and then another profile for /usr/bin/bwrap appears.
  await writeFile(target, OWN);
  await writeFile(kernel, "bwrap (unconfined)\n");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe.skipIf(process.platform === "win32")("handing bubblewrap over to another AppArmor profile", () => {
  for (const [file, arg] of [
    ["after-install.tpl", "configure"],
    ["after-remove.tpl", "remove"],
  ] as const) {
    describe(file, () => {
      it("loads the other profile, then unloads and deletes the package's", async () => {
        await writeFile(join(root, "etc/apparmor.d/bwrap-userns-restrict"), OTHER);
        await run(file, arg);
        expect(await loaded()).toEqual(["bwrap-userns-restrict (unconfined)"]);
        expect(existsSync(target)).toBe(false);
      });

      it("keeps the package's profile loaded and on disk when the kernel refuses the other, and a rerun recovers", async () => {
        const other = join(root, "etc/apparmor.d/bwrap-userns-restrict");
        await writeFile(other, `# WONTLOAD\n${OTHER}`);
        await run(file, arg);
        expect(await loaded()).toEqual(["bwrap (unconfined)"]);
        expect(existsSync(target)).toBe(true);

        await writeFile(other, OTHER);
        await run(file, arg);
        expect(await loaded()).toEqual(["bwrap-userns-restrict (unconfined)"]);
        expect(existsSync(target)).toBe(false);
      });

      it("keeps the package's profile when the other file doesn't parse", async () => {
        await writeFile(join(root, "etc/apparmor.d/bwrap-userns-restrict"), `# BROKEN\n${OTHER}`);
        await run(file, arg);
        expect(await loaded()).toEqual(["bwrap (unconfined)"]);
        expect(existsSync(target)).toBe(true);
      });

      it("deletes the package's file once the other profile loaded, even when its own can't be unloaded", async () => {
        await writeFile(join(root, "etc/apparmor.d/bwrap-userns-restrict"), OTHER);
        await writeFile(target, `# NOUNLOAD\n${OWN}`);
        const said = await run(file, arg);
        // Both stay loaded until a restart, which loads only the other.
        expect(await loaded()).toEqual(["bwrap (unconfined)", "bwrap-userns-restrict (unconfined)"]);
        expect(existsSync(target)).toBe(false);
        expect(said).toMatch(/Restart the computer/);
      });

      it("finishes a handoff that stopped after the package's profile was unloaded", async () => {
        await writeFile(join(root, "etc/apparmor.d/bwrap-userns-restrict"), OTHER);
        await writeFile(kernel, "bwrap-userns-restrict (unconfined)\n");
        await run(file, arg);
        expect(await loaded()).toEqual(["bwrap-userns-restrict (unconfined)"]);
        expect(existsSync(target)).toBe(false);
      });

      it("lets a profile named bwrap replace the package's in the kernel, with nothing unloaded", async () => {
        await writeFile(join(root, "etc/apparmor.d/bwrap"), "profile bwrap /usr/bin/bwrap {\n  userns,\n}\n");
        await run(file, arg);
        expect(await loaded()).toEqual(["bwrap (unconfined)"]);
        expect(existsSync(target)).toBe(false);
      });
    });
  }
});

describe.skipIf(process.platform === "win32")("a handoff that fails as the package goes", () => {
  it("offers apt purge again after a remove, and steps that work without the package after a purge", async () => {
    await writeFile(join(root, "etc/apparmor.d/bwrap-userns-restrict"), `# WONTLOAD\n${OTHER}`);
    expect(await run("after-remove.tpl", "remove")).toContain("sudo apt purge tost-work");
    const said = await run("after-remove.tpl", "purge");
    expect(existsSync(target)).toBe(true);
    // dpkg runs no hook of a purged package again, so the steps are the user's own.
    expect(said).not.toContain("apt purge");
    expect(said).toContain(`sudo apparmor_parser -r ${join(root, "etc/apparmor.d/bwrap-userns-restrict")}`);
    expect(said).toContain(`sudo rm ${target}`);
  });
});
