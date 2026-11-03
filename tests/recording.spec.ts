import { expect, test } from "@playwright/test";
import { mockSpeech } from "./speech";

test.use({
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
    ],
  },
});
test.beforeEach(async ({ page }) => {
  await mockSpeech(page);
});

test("records while holding R, saves to the starting node, persists and supports undo and playback", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const audioWindow = window as typeof window & { clipPlays: number };
    audioWindow.clipPlays = 0;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      audioWindow.clipPlays++;
      return play.call(this);
    };
  });
  await page.goto("/");
  await page.keyboard.press("F8");
  await expect(
    page.getByRole("status", { name: "Editor status" }),
  ).toHaveText("Audio enabled.");
  await page.getByRole("button", { name: "Start editing" }).click();
  await page.keyboard.down("r");
  const stop = page.getByRole("button", {
    name: "Release to save recording",
    exact: true,
  });
  await expect(stop).toBeVisible();
  await page.waitForTimeout(400);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.up("r");
  await expect(stop).toHaveCount(0);
  await expect(
    page.getByRole("status", { name: "Editor status" }),
  ).toContainText("Recording saved to Neighborhood gathering");
  await expect(
    page.getByRole("button", { name: "Play recording", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Neighborhood gathering", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Play recording", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("o");
  await expect(page.getByRole("status", { name: "Editor status" })).toHaveText(
    "Music circle at 12, from Community mural at 2, Welcome new neighbors at 6, Community table at 9, Share stories at 10.",
  );
  await page.keyboard.press("p");
  const played = () =>
    page.evaluate(
      () => (window as typeof window & { clipPlays: number }).clipPlays,
    );
  await expect.poll(played).toBeGreaterThan(0);
  await page.keyboard.press("F8");
  const mutedPlays = await played();
  await page.keyboard.press("p");
  expect(await played()).toBe(mutedPlays);
  await page.keyboard.press("F8");
  await page.keyboard.press("Escape");
  await expect(page.getByText("Saved locally", { exact: true })).toBeVisible();
  await page.reload();
  const play = page.getByRole("button", {
    name: "Play recording",
    exact: true,
  });
  await expect(play).toBeEnabled();
  await page
    .getByRole("button", { name: "Remove recording", exact: true })
    .click();
  await expect(play).toBeDisabled();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(play).toBeEnabled();
  await page.keyboard.press("d");
  await expect(play).toBeDisabled();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(play).toBeEnabled();
  await page.keyboard.down("r");
  await expect(stop).toBeVisible();
  await page.waitForTimeout(300);
  await page.keyboard.up("r");
  await expect(
    page.getByRole("button", {
      name: "Hold to replace recording",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.down("r");
  await expect(stop).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.up("r");
  await expect(play).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("permission failure leaves editing available and R does not record in text inputs", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: () =>
        Promise.reject(new DOMException("Denied", "NotAllowedError")),
    });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Hold to record audio", exact: true })
    .focus();
  await page.keyboard.down("r");
  await expect(page.getByRole("alert")).toContainText(
    "Microphone permission was denied",
  );
  await page.keyboard.up("r");
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Node label", exact: true })
    .fill("R recording test");
  await page.keyboard.down("r");
  await expect(
    page.getByRole("button", {
      name: "Release to save recording",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "New graph", exact: true }).click();
  await page
    .getByRole("button", { name: "Create empty graph", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Hold to record audio", exact: true }),
  ).toBeDisabled();
});
