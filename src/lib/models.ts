export const NVIDIA_MODELS = [
  { id: "nvidia/nemotron-3.5-bolt-e4b", label: "Nemotron 3.5 Bolt E4B" },
  { id: "meta/llama-3.1-8b-instruct", label: "Llama 3.1 8B Instruct (fast)" },
  { id: "deepseek-ai/deepseek-r1", label: "DeepSeek R1 (reasoning)" },
];

export const DEFAULT_MODEL = NVIDIA_MODELS[0].id;
export const NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1";