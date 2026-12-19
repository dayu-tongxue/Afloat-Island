export const agentProviders = {
  codex: { name: "Codex", mark: "Cx" },
  claudeCode: { name: "Claude Code", mark: "CC" },
  dsh: { name: "DeepSeek（DSH）", mark: "DS" },
  workbuddy: { name: "WorkBuddy", mark: "WB" },
} as const;

export function AgentProviderIcon({provider}:{provider:keyof typeof agentProviders}) {
  const {name,mark}=agentProviders[provider];
  const label="AI 来源："+name;
  return <span className="agentProviderIcon" role="img" aria-label={label} title={label}>{mark}</span>;
}