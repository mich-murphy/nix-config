import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import { getAgentDir, parseFrontmatter, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

const roles = ["build", "review", "Explore", "task", "research"];
const providers = ["openai", "claude"];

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
    if (event.toolName !== "subagent" || event.input.resume) return;
    const input = event.input;
    const name = String(input.subagent_type).toLowerCase();
    const role = roles.find((candidate) => candidate.toLowerCase() === name);
    if (!role) return;

    // pi-feedback groups failures by their first 96 characters, so the cause leads and details trail.
    const refuse = (cause: string, detail: string) => ({
      block: true,
      reason: `pi-router refused this role: ${cause}. No agent started. Return control to the parent; do not substitute a model. ${role}: ${detail}.`,
    });
    const defaults = matchingDefinition(role);
    if (!defaults) {
      return refuse("role file changed", "the role file is missing or differs from the staged definition");
    }

    const requested = input.model ?? defaults.model;
    const effort = input.thinking ?? defaults.thinking;
    const matches = ctx.modelRegistry
      .getAvailable()
      .filter(
        (m) =>
          providers.includes(m.provider) &&
          (`${m.provider}/${m.id}` === requested || m.id === requested),
      );
    if (matches.length > 1) {
      const pins = matches.map((m) => `${m.provider}/${m.id}`).join(" or ");
      return refuse("ambiguous model", `${requested} is ambiguous; name ${pins}`);
    }
    const model = matches[0] && ctx.modelRegistry.find(matches[0].provider, matches[0].id);
    if (!model || model.api === "pi-virtual") {
      return refuse(
        "model not available",
        `${requested} is not an available physical ${providers.join(" or ")} model`,
      );
    }
    const pin = `${model.provider}/${model.id}`;
    if (model.provider === "openai" && !ctx.modelRegistry.isUsingOAuth(model)) {
      return refuse("login required", `${pin} requires the OpenAI subscription login`);
    }
    const levels = getSupportedThinkingLevels(model);
    if (!levels.some((level) => level === effort)) {
      return refuse(
        "effort not supported",
        `${pin} does not support ${effort} effort; it supports ${levels.join(", ")}`,
      );
    }
    input.subagent_type = role;
    input.model = pin;
    input.thinking = effort;
    input.inherit_context = false;
  });
}
