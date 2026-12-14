export interface AiProviderDef {
  id: string;
  name: string;
  baseUrl: string;
  /** 备注（如是否无需 API Key） */
  note?: string;
}

/** 常见 OpenAI 兼容服务商预设（Base URL 可一键填入，也可手动修改为自定义地址） */
export const AI_PROVIDERS: AiProviderDef[] = [
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1' },
  { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1' },
  { id: 'qwen', name: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
  { id: 'kimi', name: 'Kimi', baseUrl: 'https://api.moonshot.cn/v1' },
  { id: 'zhipu', name: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4' },
  { id: 'siliconflow', name: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1' },
  { id: 'ark', name: '火山方舟', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3' },
  { id: 'ollama', name: 'Ollama 本地', baseUrl: 'http://127.0.0.1:11434/v1', note: '本地运行，无需 API Key' },
];

function norm(u: string): string {
  return String(u || '')
    .trim()
    .replace(/\/+$/, '')
    .toLowerCase();
}

export function matchProvider(baseUrl: string): AiProviderDef | null {
  const n = norm(baseUrl);
  if (!n) return null;
  return AI_PROVIDERS.find((p) => norm(p.baseUrl) === n) || null;
}
