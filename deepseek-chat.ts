import { DeepSeekAdapter } from "./deepseek-adapter.ts";
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import process from "node:process";

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: {
    prompt: { type: "string", short: "p" },
    file: { type: "string", short: "f", multiple: true },
    help: { type: "boolean", short: "h" },
    quiet: { type: "boolean", short: "q" },
    interactive: { type: "boolean", short: "i" },
    url: { type: "string" },
    port: { type: "string" },
    "keep-alive": { type: "boolean", short: "k" },
    "default-profile": { type: "boolean" },
    "new-tab": { type: "boolean", short: "n" },
  },
  allowPositionals: true,
});

if (values.help) {
  console.log(`
DeepSeek Chat

Usage:
  deno run -A deepseek-chat.ts [options] [prompt]

Options:
  -p, --prompt <text>  Prompt
  -f, --file <path>    Attach file (repeatable)
  -i, --interactive    Interactive chat
  -q, --quiet          Only output model response
  -n, --new-tab        Open a new browser tab
  -k, --keep-alive     Keep Chrome open after execution
      --url <url>      Website URL
      --port <number>  Chrome CDP port (default: 9222)
      --default-profile Use default Chrome profile
  -h, --help           Show help

Interactive commands:
  /file <path>   Attach file to next message
  /clear-files   Remove queued files
  /exit          Exit chat
`);
  process.exit(0);
}

if (values.quiet) {
  console.log = () => {};
}

const prompt = values.prompt || positionals[0] || "";

let files: string[] = [];

if (values.file) {
  files = Array.isArray(values.file) ? values.file : [values.file];
}

if (!values.prompt && positionals.length > 0) {
  files.push(...positionals.slice(1));
} else {
  files.push(...positionals);
}

const absFiles = files.map((f) => resolve(process.cwd(), f));

const baseUrl = values.url ??
  process.env.DEEPSEEK_BASE_URL ??
  "https://chat.deepseek.com/";

const adapter = new DeepSeekAdapter(baseUrl);

try {
  await adapter.ensureReady({
    port: values.port ? parseInt(values.port) : undefined,
    newTab: values["new-tab"],
    defaultProfile: values["default-profile"],
  });

  if (values.interactive) {
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    const queuedFiles: string[] = [];

    console.log("\nDeepSeek Interactive Mode");
    console.log("Type /exit to quit.\n");

    try {
      for await (const line of rl) {
        const message = line.trim();

        if (!message) continue;

        if (message === "/exit") {
          break;
        }

        if (message === "/clear-files") {
          queuedFiles.length = 0;
          console.log("Queued files cleared.");
          continue;
        }

        if (message.startsWith("/file ")) {
          const path = resolve(
            process.cwd(),
            message.slice(6).trim().replace(/^["']|["']$/g, ""),
          );

          queuedFiles.push(path);
          console.log(`File queued: ${path}`);
          continue;
        }

        const response = await adapter.sendMessage(
          message,
          [...queuedFiles],
        );

        queuedFiles.length = 0;

        console.log("\n--- DeepSeek ---\n");
        console.log(response);
        console.log("\n----------------\n");
      }
    } finally {
      rl.close();
    }
  } else {
    const finalPrompt = prompt || "Hello";

    const response = await adapter.sendMessage(
      finalPrompt,
      absFiles,
    );

    if (values.quiet) {
      process.stdout.write(response + "\n");
    } else {
      process.stdout.write("\n--- Response ---\n\n");
      process.stdout.write(response + "\n");
    }
  }
} catch (error) {
  process.stderr.write(`Error: ${error}\n`);
  process.exitCode = 1;
} finally {
  await adapter.disconnect();
  console.log("[DeepSeek] Chrome оставлен открытым.");
}
