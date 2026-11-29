/**
 * LLM 配置单一来源（只读服务端环境变量，绝不进入前端）。
 */
const RAW_KEY = process.env.ANTHROPIC_AUTH_TOKEN || '';

export const LLM_MODEL = process.env.LLM_MODEL || 'deepseek-chat';
export const LLM_BASE_URL = (process.env.ANTHROPIC_BASE_URL || 'https://api.deepseek.com/anthropic').replace(/\/+$/, '');
export const LLM_KEY = RAW_KEY;

// 占位符视为未配置，避免拿假 key 去请求
export const keyLoaded = !!RAW_KEY && !/你的真实key|YOUR_KEY|placeholder|xxx/i.test(RAW_KEY);
export const llmConfigured = () => keyLoaded && !!LLM_BASE_URL;
