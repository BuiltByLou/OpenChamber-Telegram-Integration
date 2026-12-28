export const AGENT_HINT_MAX = 72;

const shorten = (text, max = AGENT_HINT_MAX) => {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1).trimEnd()}…`;
};

export function buildAgentOptions({ defaultAgent = null, agents = [] } = {}, current = '') {
  const list = (Array.isArray(agents) ? agents : []).filter((agent) => agent && typeof agent.id === 'string');
  const options = [{
    id: '',
    label: defaultAgent ? `Default agent (${defaultAgent})` : 'Default agent',
    hint: 'Use the OpenCode default agent',
  }];

  for (const agent of list) {
    const hint = shorten(agent.description);
    options.push({
      id: agent.id,
      label: agent.name || agent.id,
      ...(hint ? { hint } : {}),
    });
  }

  if (current && !list.some((agent) => agent.id === current)) {
    options.push({
      id: current,
      label: `${current} (current)`,
      hint: 'Not found in the current OpenCode configuration',
    });
  }

  return options;
}
