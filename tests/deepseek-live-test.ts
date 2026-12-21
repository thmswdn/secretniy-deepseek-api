// Requires the project Chrome on port 9222 and an authenticated DeepSeek tab.
// Creates one test chat and uploads only the synthetic fixture alongside this file.
import { DeepSeekAdapter } from "../deepseek-adapter.ts";
import { fileURLToPath } from "node:url";

const adapter = new DeepSeekAdapter();
try {
  await adapter.ensureReady({ newTab: true });
  const text = await adapter.sendMessage("Ответь только словом TEXTOK20261211");
  if (!text.includes("TEXTOK20261211")) {
    throw new Error(`Text check failed: ${text}`);
  }
  console.log("PASS: text message and parsed response");

  const fixture = fileURLToPath(
    new URL("./fixtures/deepseek-upload.txt", import.meta.url),
  );
  const attachment = await adapter.sendMessage(
    "Прочитай прикрепленный файл. Ответь только кодом проверки из файла и суммой двух чисел из файла.",
    [fixture],
  );
  if (!attachment.includes("AMBER-9472-ORBIT") || !attachment.includes("42")) {
    throw new Error(`Attachment check failed: ${attachment}`);
  }
  console.log("PASS: uploaded file content read by DeepSeek");

  const followup = await adapter.sendMessage(
    "Ответь только словом FOLLOWUPOK20261211",
  );
  if (!followup.includes("FOLLOWUPOK20261211")) {
    throw new Error(`Follow-up check failed: ${followup}`);
  }
  console.log("PASS: repeated message in the same chat");
} finally {
  await adapter.disconnect();
}
