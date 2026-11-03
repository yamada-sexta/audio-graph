import type { Page } from "@playwright/test";
export async function mockSpeech(page: Page) {
  await page.addInitScript(() => {
    const speechWindow = window as typeof window & {
      spokenTexts: string[];
      speechCancels: number;
    };
    speechWindow.spokenTexts = [];
    speechWindow.speechCancels = 0;
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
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
export async function spokenTexts(page: Page) {
  return page.evaluate(
    () => (window as typeof window & { spokenTexts: string[] }).spokenTexts,
  );
}
