#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const os = require("os");
const { program } = require("commander");
const simpleGit = require("simple-git");
const ejs = require("ejs");

const GIT_REPO_URL = "https://github.com/mojaloop/ml-reference-connectors.git";
const validModes = ["fxp", "dfsp"];

program
  .option("-m, --mode <mode>", "Mode: fxp or dfsp")
  .option("-n, --name <name>", "Name of the connector project")
  .option("-s, --source <pathOrUrl>", "Template source: a local checkout of this repo (uncommitted changes included) or a git URL. Defaults to the official GitHub repo")
  .option("-b, --branch <branch>", "Branch to clone when --source is a git URL", "main");

program.parse(process.argv);
const { mode, name, source, branch } = program.opts();

if (!mode || !name) {
  console.error("Both --mode and --name options are required.");
  process.exit(1);
}

if (!validModes.includes(mode)) {
  console.error(`Invalid mode. Must be one of: ${validModes.join(", ")}`);
  process.exit(1);
}

const destDir = path.resolve(process.cwd(), name);
if (fs.existsSync(destDir)) {
  console.error(`Folder "${name}" already exists in this directory.`);
  process.exit(1);
}

// A local directory is used as-is (no clone); anything else is treated as a git URL.
const localSource = source && fs.existsSync(source) && fs.statSync(source).isDirectory() ? path.resolve(source) : null;
const repoUrl = source && !localSource ? source : GIT_REPO_URL;
const tmpDir = path.join(os.tmpdir(), `core-connector-templates-${Date.now()}`);
const examplePath = `examples/${mode}`;

function renderTemplateDir(src, dest, data) {
  fs.mkdirSync(dest, { recursive: true });

  for (const entry of fs.readdirSync(src)) {
    const srcPath = path.join(src, entry);
    const destPath = path.join(dest, entry);
    const stat = fs.statSync(srcPath);

    if (stat.isDirectory()) {
      renderTemplateDir(srcPath, destPath, data);
    } else {
      const content = fs.readFileSync(srcPath, "utf-8");
      const rendered = ejs.render(content, data);
      fs.writeFileSync(destPath, rendered);
    }
  }
}

(async () => {
  const git = simpleGit();

  try {
    let templateRoot;
    if (localSource) {
      console.log(`Using local template source ${localSource}`);
      templateRoot = localSource;
    } else {
      console.log(`Cloning template repository ${repoUrl} (${branch})...`);
      await git.clone(repoUrl, tmpDir, ["--branch", branch, "--single-branch"]);
      templateRoot = tmpDir;
    }

    const templatePath = path.join(templateRoot, examplePath);
    if (!fs.existsSync(templatePath)) {
      throw new Error(`Template "${mode}" not found in repo.`);
    }

    console.log(`Rendering ${mode} template with project name "${name}"...`);
    renderTemplateDir(templatePath, destDir, { projectName: name });

    console.log(`✅ Connector project created at ${destDir}`);
  } catch (err) {
    console.error("❌ Error:", err.message);
    process.exitCode = 1;
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch (cleanupErr) {
      console.warn("⚠️ Could not remove temp directory:", cleanupErr.message);
    }
  }
})();

process.on("SIGINT", () => {
  try {
    if (fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      console.log("\n🧹 Temp directory cleaned up after Ctrl+C");
    }
  } catch (err) {
    console.warn("\n⚠️ Failed to cleanup temp directory:", err.message);
  } finally {
    process.exit(130); // Exit with code for SIGINT
  }
});
