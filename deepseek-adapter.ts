/// <reference lib="dom" />
// deepseek-adapter.ts - Playwright automation for DeepSeek

import { Browser, BrowserContext, Page } from "npm:playwright@1.56.1";

import {
  closeBrowser,
  ensureBrowser,
  setUseDefaultProfile,
} from "./browser.ts";

import TurndownService from "npm:turndown@7.2.2";
import { basename } from "node:path";

const turndown = new TurndownService({
  codeBlockStyle: "fenced",
  headingStyle: "atx",
  bulletListMarker: "-",
});

// Поле ввода не зависит от языка интерфейса.
const SELECTORS = {
  input: "textarea[placeholder]:visible",
  fileInput: 'input[type="file"][multiple]',
  response: ".ds-markdown.ds-assistant-message-main-content",
  sendButton: '[role="button"].ds-button--primary.ds-button--circle',
};

const DEFAULT_BASE_URL = Deno.env.get("DEEPSEEK_BASE_URL") ??
  "https://chat.deepseek.com/";

export class DeepSeekAdapter {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private isReady = false;
  private baseUrl: string;

  constructor(baseUrl = DEFAULT_BASE_URL) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  async ensureReady(
    options: {
      port?: number;
      newTab?: boolean;
      defaultProfile?: boolean;
      ensureSignedIn?: boolean;
    } = {},
  ): Promise<void> {
    if (this.isReady && this.page) return;

    if (options.defaultProfile !== undefined) {
      setUseDefaultProfile(options.defaultProfile);
    }

    const port = options.port || 9222;

    this.browser = await ensureBrowser(port);

    const contexts = this.browser.contexts();

    if (contexts.length === 0) {
      throw new Error("No browser context found");
    }

    this.context = contexts[0];

    const pages = this.context.pages();

    const existingPage = options.newTab
      ? null
      : pages.find((page) => page.url().startsWith(this.baseUrl));

    if (existingPage) {
      console.log("[DeepSeek] Found existing tab.");
      this.page = existingPage;
    } else {
      console.log("[DeepSeek] Opening new tab...");
      this.page = await this.context.newPage();
    }

    this.page.setDefaultTimeout(30_000);

    if (!this.page.url().startsWith(this.baseUrl)) {
      console.log(`[DeepSeek] Opening ${this.baseUrl}...`);

      await this.page.goto(this.baseUrl, {
        waitUntil: "domcontentloaded",
      });
    }

    console.log("[DeepSeek] Waiting for chat interface...");

    await this.page.locator(SELECTORS.input).waitFor({
      state: "visible",
      timeout: 30_000,
    });

    console.log("[DeepSeek] ✓ Connected and ready!\n");

    this.isReady = true;
  }

  async sendMessage(
    prompt: string,
    files: string[] = [],
  ): Promise<string> {
    if (!this.page) {
      throw new Error("Browser not initialized. Call ensureReady() first.");
    }

    const input = this.page.locator(SELECTORS.input);
    // Общий контейнер поля, кнопки отправки и карточек вложений.
    const composer = input.locator("xpath=../../..");
    const responses = this.page.locator(SELECTORS.response);

    // В длинных чатах DeepSeek удаляет старые сообщения из DOM, поэтому
    // число ответов может не расти. Сравниваем последний элемент, а не счётчик.
    const previousResponse = await responses.count()
      ? await responses.last().elementHandle()
      : null;

    // Загрузка файлов.
    if (files.length > 0) {
      console.log(`[DeepSeek] Uploading ${files.length} file(s)...`);

      const fileInput = this.page.locator(SELECTORS.fileInput);

      await fileInput.setInputFiles(files);

      for (const file of files) {
        await composer.getByText(basename(file), { exact: true }).first()
          .waitFor({
            state: "visible",
            timeout: 30_000,
          });
      }
      await composer.locator(".ds-loading").first().waitFor({
        state: "hidden",
        timeout: 120_000,
      });
      console.log("[DeepSeek] Files uploaded and processed.");
    }

    // Ввод сообщения.
    console.log(`[DeepSeek] Sending message (${prompt.length} chars)...`);

    await input.fill(prompt);
    // В отличие от Enter, ожидание кнопки учитывает загрузку файлов.
    await composer.locator(`${SELECTORS.sendButton}:not(.ds-button--disabled)`)
      .waitFor({
        state: "visible",
        timeout: 120_000,
      });
    await input.press("Enter");

    // Ждём появления нового ответа.
    console.log("[DeepSeek] Waiting for response...");

    try {
      await this.page.waitForFunction(
        ({ selector, previousResponse }) => {
          const current = Array.from(document.querySelectorAll(selector)).at(
            -1,
          );
          return current != null && current !== previousResponse;
        },
        {
          selector: SELECTORS.response,
          previousResponse,
        },
        { timeout: 120_000 },
      );
    } catch {
      throw new Error(
        `New response not found using selector: ${SELECTORS.response}. ` +
          "Check the response selector in deepseek-adapter.ts.",
      );
    } finally {
      await previousResponse?.dispose();
    }

    const response = responses.last();

    await response.waitFor({ state: "visible" });

    // Во время генерации здесь активна кнопка остановки. После завершения
    // возвращается отключённая кнопка отправки (поле после отправки пустое).
    // Это не позволяет принять паузу в потоке за законченный ответ.
    await composer.locator(`${SELECTORS.sendButton}.ds-button--disabled`)
      .waitFor({
        state: "visible",
        timeout: 120_000,
      });

    // Ждём, пока последние обновления разметки применятся.
    let previousText = "";
    let stableChecks = 0;
    const startedAt = Date.now();
    const timeout = 120_000;

    while (Date.now() - startedAt < timeout) {
      const currentText = (await response.textContent().catch(() =>
        ""
      ))?.trim() ?? "";

      if (currentText && currentText === previousText) {
        stableChecks++;
      } else {
        stableChecks = 0;
      }

      if (stableChecks >= 4) {
        const html = await response.evaluate(
          (element) => element.innerHTML,
        );

        const result = turndown.turndown(html);

        console.log(
          `[DeepSeek] ✓ Response received (${result.length} chars)\n`,
        );

        return result;
      }

      previousText = currentText;

      await new Promise((resolve) => setTimeout(resolve, 500));
    }

    throw new Error("DeepSeek response timed out.");
  }

  async close(): Promise<void> {
    console.log("[DeepSeek] Disconnecting adapter...");

    await closeBrowser(this.browser);

    this.browser = null;
    this.context = null;
    this.page = null;
    this.isReady = false;
  }

  async disconnect(): Promise<void> {
    // Для подключения через CDP browser.close() разрывает соединение,
    // оставляя запущенный отдельно Chrome и его вкладки открытыми.
    await this.browser?.close();
    this.browser = null;
    this.context = null;
    this.page = null;
    this.isReady = false;
  }
}
