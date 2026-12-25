import fs from "fs";
import path from "path";

/** The API's version from package.json, read once at startup. */
function readVersion(): string {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf8"),
    ) as { version?: string };
    if (pkg.version) return pkg.version;
  } catch {
    // Fall through: started from a folder without package.json.
  }
  return process.env.npm_package_version || "unknown";
}

export const APP_VERSION = readVersion();

/** The deployed commit, short form, when the host provides it (Render does). */
export const APP_COMMIT =
  (process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || "").slice(0, 7) ||
  undefined;
