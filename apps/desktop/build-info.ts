import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** The commit a build comes from, so two builds of one version can be told apart. */
function commit(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync("git rev-parse --short HEAD", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "dev";
  }
}

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

/**
 * A build for testing the updater: with TOST_WORK_UPDATE_TEST_BUILD=1 at build time, the packaged app looks for releases
 * at the address in TOST_WORK_UPDATE_FEED instead of GitHub. Any other build leaves that code out and ignores the
 * variable, and CI refuses to make one, so no release can carry it.
 */
const updateTestBuild = process.env.TOST_WORK_UPDATE_TEST_BUILD === "1";
if (updateTestBuild && process.env.CI) throw new Error("TOST_WORK_UPDATE_TEST_BUILD is for local builds only, not CI");

/** Constants the build writes into the app: its version and commit, and whether it's a build for testing the updater. */
export const buildInfo = {
  __APP_VERSION__: JSON.stringify(version),
  __APP_BUILD__: JSON.stringify(commit()),
  __UPDATE_TEST_BUILD__: JSON.stringify(updateTestBuild),
};
