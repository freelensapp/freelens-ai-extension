import { DEFAULT_BASE_PROMPT } from "../../common/agent/base-prompt";
import { PreferencesStore } from "../../common/store";
import { appendCustomAgentRules } from "./agent-rules";

/**
 * The instructions of the Freelens agent, from the preferences: the base prompt,
 * the user's own only while it is turned on, and the custom agent rules after it.
 * Read for every run, so a change applies from the next message.
 */
export const agentInstructions = (): string => {
  const { basePromptEnabled, basePrompt, customAgentRules } = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
  const base = (basePromptEnabled && basePrompt.trim()) || DEFAULT_BASE_PROMPT;
  return appendCustomAgentRules(base, customAgentRules);
};
