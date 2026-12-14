// Windows executable counterpart of fixtures/fake-claude, built with Node SEA.
const { appendFileSync, existsSync, rmSync, writeFileSync } = require("node:fs");
const { dirname, join } = require("node:path");
const { createInterface } = require("node:readline");

const bin = dirname(process.execPath);
appendFileSync(join(bin, "claude.env-names"), `${Object.keys(process.env).join("\n")}\n`);
const profile = process.env.CLAUDE_CONFIG_DIR;
const mark = profile ? join(profile, ".fake-signed-out") : join(bin, "native-signed-out");
const [command, verb] = process.argv.slice(2);

function status() {
  if (existsSync(join(bin, "status-hold"))) {
    setTimeout(status, 50);
    return;
  }
  console.log(
    JSON.stringify(
      existsSync(mark)
        ? { loggedIn: false }
        : {
            loggedIn: true,
            authMethod: "claude.ai",
            apiProvider: "firstParty",
            email: "persona@example.test",
            orgName: "Example Org",
            subscriptionType: "max",
          },
    ),
  );
}

if (command === "--version") console.log("2.1.0 (Claude Code)");
else if (command === "update") console.log("fake claude: nothing to update");
else if (command === "auth") {
  if (verb === "status") status();
  if (verb === "login") {
    rmSync(mark, { force: true });
    console.log("fake claude: logged in");
  }
  if (verb === "logout") {
    writeFileSync(mark, "");
    console.log("fake claude: logged out");
  }
} else if (command === "--print") {
  const input = createInterface({ input: process.stdin });
  input.once("line", (line) => {
    input.close();
    const request = JSON.parse(line);
    if (request.request?.subtype !== "initialize") return;
    const models = [
      {
        value: "fake-model-a",
        displayName: "Fake Model A",
        description: "The fake picker's first model",
        supportedEffortLevels: ["low", "high"],
        supportsEffort: true,
      },
      { value: "fake-model-b", displayName: "Fake Model B", supportsEffort: false },
    ];
    console.log(
      JSON.stringify({
        type: "control_response",
        response: { subtype: "success", request_id: request.request_id, response: { models } },
      }),
    );
  });
}
