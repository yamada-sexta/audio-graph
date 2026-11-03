import { expect, type Page } from "@playwright/test";
export async function mockSpeech(page: Page) {
  await page.addInitScript(() => {
    const speechWindow = window as typeof window & {
      spokenTexts: string[];
      speechCancels: number;
    };
    speechWindow.spokenTexts = [];
    speechWindow.speechCancels = 0;
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: class extends EventTarget {
        voice = null;
        lang = "";
        rate = 1;
        volume = 1;
        onerror = null;
        constructor(public text: string) {
          super();
        }
      },
    });
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        getVoices: () => [{ name: "Test voice", lang: "en-US", default: true }],
        addEventListener() {},
        removeEventListener() {},
        paused: false,
        speak(utterance: SpeechSynthesisUtterance) {
          speechWindow.spokenTexts.push(utterance.text);
        },
        cancel() {
          speechWindow.speechCancels++;
        },
      },
    });
  });
}
// Browser voice is off by default so it never doubles a screen reader.
// Turn it on through the switch and reload so the saved setting applies.
export async function enableBrowserSpeech(page: Page) {
  await page.getByRole("switch", { name: "Browser voice" }).check();
  await expect
    .poll(() =>
      page.evaluate(() =>
        localStorage
          .getItem("soundbranch.graph.v2")
          ?.includes('"browserSpeech":true'),
      ),
    )
    .toBe(true);
  await page.reload();
}
export async function spokenTexts(page: Page) {
  return page.evaluate(
    () => (window as typeof window & { spokenTexts: string[] }).spokenTexts,
  );
}
