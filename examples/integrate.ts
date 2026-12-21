import { DeepSeekAdapter } from "../deepseek-adapter.ts";
import { resolve } from "node:path";

// Requires a running project Chrome and a manually authenticated DeepSeek session.
export async function askDeepSeek(
  prompt: string,
  files: string[] = [],
  port = 9222,
): Promise<string> {
  const adapter = new DeepSeekAdapter();
  try {
    await adapter.ensureReady({ port, newTab: true });
    return await adapter.sendMessage(
      prompt,
      files.map((file) => resolve(file)),
    );
  } finally {
    await adapter.disconnect();
  }
}

if (import.meta.main) {
  const [prompt, ...files] = Deno.args;
  if (!prompt) {
    console.log('Usage: deno run -A examples/integrate.ts "Prompt" [file ...]');
  } else {
    console.log(await askDeepSeek(prompt, files));
  }
}
