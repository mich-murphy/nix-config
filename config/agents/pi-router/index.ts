import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import { getAgentDir, parseFrontmatter, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

const roles = ["build", "review", "Explore", "task"];

function matchingDefinition(role: string) {
  const filename = role + ".md";
  const project = join(process.cwd(), ".pi", "agents", filename);
  const active = existsSync(project) ? project : join(getAgentDir(), "agents", filename);
  const expected = readFileSync(join(import.meta.dirname, "agents", filename), "utf8");
  if (!existsSync(active) || readFileSync(active, "utf8") !== expected) {
    return undefined;
  }
  return parseFrontmatter<{ model: string; thinking: string }>(expected).frontmatter;
}

export default function guard(pi: ExtensionAPI) {
  pi.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "subagent") return;
    const input = event.input;
    const name = String(input.subagent_type).toLowerCase();
    const role = roles.find((candidate) => candidate.toLowerCase() === name);
    if (!role) return;

    const refuse = (reason: string) => ({
      block: true,
      reason: `${role}: ${reason}. No agent started. Return control to the parent; do not substitute a model.`,
    });
    if (input.resume) return refuse("use a new session for this role");
    const defaults = matchingDefinition(role);
    if (!defaults) return refuse("the role file is missing or differs from the staged definition");

    const pin = input.model ?? defaults.model;
    const effort = input.thinking ?? defaults.thinking;
    const model = ctx.modelRegistry.getAvailable().find((m) => `${m.provider}/${m.id}` === pin);
    if (
      !model ||
      model.api === "pi-virtual" ||
      ctx.modelRegistry.find(model.provider, model.id) !== model
    ) {
      return refuse(`${pin} is not an available exact physical model`);
    }
    if (model.provider !== "openai" && model.provider !== "claude") {
      return refuse(`${pin} is outside the configured providers`);
    }
    if (model.provider === "openai" && !ctx.modelRegistry.isUsingOAuth(model)) {
      return refuse(`${pin} requires the OpenAI subscription login`);
    }
    if (!getSupportedThinkingLevels(model).some((level) => level === effort)) {
      return refuse(`${pin} does not support ${effort} effort`);
    }
    if (pin !== defaults.model || effort !== defaults.thinking) {
      const approved =
        ctx.hasUI &&
        (await ctx.ui.confirm(
          `Override ${role} for this call?`,
          `Use ${pin} (${effort}) instead of ${defaults.model} (${defaults.thinking})?`,
        ));
      if (!approved) return refuse(`${pin} (${effort}) needs operator approval`);
      if (
        !ctx.modelRegistry.getAvailable().includes(model) ||
        ctx.modelRegistry.find(model.provider, model.id) !== model ||
        (model.provider === "openai" && !ctx.modelRegistry.isUsingOAuth(model)) ||
        !matchingDefinition(role)
      ) {
        return refuse("the role or model changed during approval");
      }
    }
    input.subagent_type = role;
    input.model = pin;
    input.thinking = effort;
    input.inherit_context = false;
  });
}
