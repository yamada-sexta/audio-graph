import { enableBrowserSpeech, mockSpeech, spokenTexts } from "./speech";
import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await mockSpeech(page);
});
import AxeBuilder from "@axe-core/playwright";

const graphFile = {
  version: 2,
  selectedId: "a",
  graph: {
    nodes: [
      { id: "a", label: "Alpha", x: 100, y: 100, voice: 0 },
      { id: "b", label: "Beta", x: 380, y: 100, voice: 1 },
      { id: "c", label: "Gamma", x: 380, y: 260, voice: 2 },
      { id: "d", label: "Disconnected", x: 100, y: 420, voice: 3 },
    ],
    edges: [
      { id: "ab", source: "a", target: "b", label: "First", directed: true },
      { id: "bc", source: "b", target: "c", label: "Second", directed: true },
      { id: "ca", source: "c", target: "a", label: "Cycle", directed: true },
      { id: "aa", source: "a", target: "a", label: "Self", directed: false },
    ],
  },
};

test("cyclic graph import/export, disconnected navigation, connection traversal and validation", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByLabel("Import graph JSON").setInputFiles({
    name: "cycle.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(graphFile)),
  });
  await expect(
    page.getByRole("button", { name: "Alpha", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("l");
  await page
    .getByRole("combobox", { name: "Connection", exact: true })
    .selectOption("ca");
  await page.getByRole("button", { name: "Go to connected node" }).click();
  await expect(
    page.getByRole("button", { name: "Gamma", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("PageDown");
  await expect(
    page.getByRole("button", { name: "Disconnected", exact: true }),
  ).toBeFocused();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("soundbranch-graph.json");
  await page.getByLabel("Import graph JSON").setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":99}'),
  });
  await expect(page.getByRole("alert")).toContainText("version 2");
  await expect(
    page.getByRole("group", { name: "Graph canvas" }).getByRole("button"),
  ).toHaveCount(4);
  await page
    .getByLabel("Import graph JSON")
    .setInputFiles((await download.path())!);
  await expect(
    page.getByRole("button", { name: "Disconnected", exact: true }),
  ).toBeFocused();
  await expect(page.getByText("Saved locally", { exact: true })).toBeVisible();
  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem("soundbranch.graph.v2")!).document,
  );
  expect(saved.graph).toEqual(graphFile.graph);
  expect(errors).toEqual([]);
});

test("legacy saved data migrates into independent nodes and edges", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "soundbranch.workspace.v1",
      JSON.stringify({
        map: {
          version: 1,
          root: {
            id: "old",
            label: "Old idea",
            children: [{ id: "child", label: "Second idea", children: [] }],
          },
          selectedId: "child",
          expanded: ["old"],
        },
      }),
    ),
  );
  await page.goto("/");
  await page.keyboard.press("F6");
  await expect(
    page.getByRole("button", { name: "Second idea", exact: true }),
  ).toBeFocused();
  await expect(page.getByText("2 nodes · 1 connections")).toBeVisible();
  await page.keyboard.press("c");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(page.getByText("2 nodes · 2 connections")).toBeVisible();
  await expect(page.getByText("Saved locally", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () => !!localStorage.getItem("soundbranch.workspace.v1"),
    ),
  ).toBe(true);
});

test("audio starts off, F8 enables it, and every design plays", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.addInitScript(() => {
    const audioWindow = window as typeof window & { playedTones: number };
    audioWindow.playedTones = 0;
    const createOscillator = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const oscillator = createOscillator.call(this);
      const start = oscillator.start.bind(oscillator);
      oscillator.start = (when) => {
        audioWindow.playedTones++;
        start(when);
      };
      return oscillator;
    };
  });
  await page.reload();
  await expect(
    page.getByRole("switch", { name: "Browser voice" }),
  ).not.toBeChecked();
  await page.keyboard.press("F6");
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(500);
  expect(
    await page.evaluate(
      () => (window as typeof window & { playedTones: number }).playedTones,
    ),
  ).toBe(0);
  await page.keyboard.press("F8");
  await expect(page.getByRole("status", { name: "Editor status" })).toHaveText(
    "Audio enabled.",
  );
  await page.keyboard.press("F6");
  await page.keyboard.press("ArrowLeft");
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as typeof window & { playedTones: number }).playedTones,
      ),
    )
    .toBeGreaterThan(0);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("F6");
  const design = page.getByRole("combobox", { name: "Sound design" });
  for (const value of ["pitch", "rhythm", "timbre", "movement", "quiet"]) {
    await design.selectOption(value);
    await expect(design).toHaveValue(value);
    await page.keyboard.press("F6");
    await page.keyboard.press("Space");
    await expect(
      page.getByRole("status", { name: "Editor status" }),
    ).toContainText("Neighborhood gathering");
  }
  expect(errors).toEqual([]);
});

test("arrow navigation plays one position tone for the newly focused node", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const audioWindow = window as typeof window & { playedTones: number };
    audioWindow.playedTones = 0;
    const createOscillator = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const oscillator = createOscillator.call(this);
      const start = oscillator.start.bind(oscillator);
      oscillator.start = (when) => {
        audioWindow.playedTones++;
        start(when);
      };
      return oscillator;
    };
  });
  await page.goto("/");
  const played = () =>
    page.evaluate(
      () => (window as typeof window & { playedTones: number }).playedTones,
    );
  await page.keyboard.press("F8");
  await page.keyboard.press("F6");
  await page.waitForTimeout(500);
  expect(await played()).toBe(0);
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByRole("button", { name: "Community table", exact: true }),
  ).toBeFocused();
  await expect.poll(played).toBe(1);
  await page.waitForTimeout(500);
  expect(await played()).toBe(1);
});

test("browser TTS reads instructions, controls, nodes, dialogs and results", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("switch", { name: "Browser voice" }),
  ).not.toBeChecked();
  // With browser voice off, focus and the status region are left to the
  // screen reader; nothing goes to browser speech.
  await page.keyboard.press("Enter");
  await page.keyboard.press("F6");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".graph-node:focus")).toHaveCount(1);
  await page.waitForTimeout(500);
  expect(await spokenTexts(page)).toEqual([]);
  // Audio starts off on each load, so even with browser voice on nothing is
  // spoken until F8 enables it.
  await enableBrowserSpeech(page);
  await page.waitForTimeout(500);
  expect(await spokenTexts(page)).toEqual([]);
  await page.keyboard.press("F8");
  await expect
    .poll(async () => (await spokenTexts(page)).at(-1))
    .toBe("Audio enabled.");
  await page.keyboard.press("F8");
  await expect(page.getByRole("status", { name: "Editor status" })).toHaveText(
    "Audio disabled. Press F8 to enable it.",
  );
  const mutedCount = (await spokenTexts(page)).length;
  await page.keyboard.press("F6");
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(500);
  expect(await spokenTexts(page)).toHaveLength(mutedCount);
  await page.keyboard.press("F8");
  await expect
    .poll(async () => (await spokenTexts(page)).at(-1))
    .toBe("Audio enabled.");
  await page.getByRole("region", { name: "Quick instructions" }).focus();
  await expect
    .poll(async () => (await spokenTexts(page)).at(-1))
    .toContain("Quick instructions");
  await page.keyboard.press("Enter");
  await expect
    .poll(
      async () =>
        (await spokenTexts(page)).filter((text) =>
          text.includes("Quick instructions"),
        ).length,
    )
    .toBe(2);
  await page.keyboard.press("Tab");
  await expect
    .poll(async () => (await spokenTexts(page)).at(-1))
    .toContain("Start editing");
  await page.keyboard.press("F6");
  await expect
    .poll(async () => (await spokenTexts(page)).at(-1))
    .toContain("incoming");
  await page.keyboard.press("n");
  await expect
    .poll(async () => (await spokenTexts(page)).at(-1))
    .toContain("Add node");
  await page.getByLabel("Node label", { exact: true }).fill("Spoken idea");
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await spokenTexts(page)).at(-1))
    .toContain("Added Spoken idea");
  await page.keyboard.press("?");
  await expect
    .poll(async () => (await spokenTexts(page)).at(-1))
    .toContain("Quick instructions");
  await page.getByRole("button", { name: "Test voice", exact: true }).click();
  await expect
    .poll(async () => (await spokenTexts(page)).at(-1))
    .toContain("Speech is working");
  await page.keyboard.press("Escape");
  await page.keyboard.press("PageUp");
  await expect
    .poll(async () => (await spokenTexts(page)).at(-1))
    .toContain("incoming");
});

test("native inputs retain arrow keys and connection buttons work on the graph", async ({
  page,
}) => {
  await page.goto("/");
  const volume = page.getByRole("slider", { name: "Volume", exact: true });
  await volume.focus();
  await page.keyboard.press("ArrowRight");
  await expect(volume).toHaveValue("71");
  await expect(volume).toBeFocused();
  const design = page.getByRole("combobox", { name: "Sound design" });
  await design.focus();
  await page.keyboard.press("ArrowDown");
  await expect(design).toBeFocused();
  // Native type-ahead commits the choice on platforms where ArrowDown alone
  // leaves a closed select unchanged (including headless Chromium on macOS).
  await page.keyboard.press("c"); // Connection rhythm.
  await page.keyboard.press("Enter");
  await expect(design).toHaveValue("rhythm");
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  const label = page.getByRole("textbox", { name: "Node label", exact: true });
  await page.keyboard.press("ArrowLeft");
  await expect(label).toBeFocused();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await page
    .getByRole("button", { name: "Community table", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Selected node" }),
  ).toContainText("Community table");
  await page
    .getByRole("button", { name: "Connect nodes", exact: true })
    .click();
  await expect(
    page.getByRole("status", { name: "Editor status" }),
  ).toContainText("Connected");
});

test.describe("Nearest node selection", () => {
  test.use({ hasTouch: true });
  test("clicking or tapping empty canvas selects the nearest node after zoom and scroll", async ({
    page,
  }) => {
    await page.goto("/");
    const canvas = page.getByRole("group", { name: "Graph canvas" });
    const stories = page.getByRole("button", {
      name: "Share stories",
      exact: true,
    });
    await canvas.scrollIntoViewIfNeeded();
    const box = (await stories.boundingBox())!;
    await page.mouse.click(box.x + box.width + 20, box.y + box.height / 2);
    await expect(stories).toHaveAttribute("aria-pressed", "true");
    await expect(stories).toBeFocused();
    await page.getByRole("button", { name: "Zoom in graph" }).click();
    await page.getByRole("button", { name: "Zoom in graph" }).click();
    await canvas.evaluate((element) => element.scrollTo(250, 120));
    const mural = page.getByRole("button", {
      name: "Community mural",
      exact: true,
    });
    await canvas.scrollIntoViewIfNeeded();
    const zoomedBox = (await mural.boundingBox())!;
    await page.touchscreen.tap(
      zoomedBox.x - 18,
      zoomedBox.y + zoomedBox.height / 2,
    );
    await expect(mural).toHaveAttribute("aria-pressed", "true");
    await expect(mural).toBeFocused();
  });
});

test("desktop, narrow layout and modal accessibility", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("F6");
  await expect(
    page.getByRole("button", { name: "Neighborhood gathering", exact: true }),
  ).toBeFocused();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({ path: "test-results/desktop.png", fullPage: true });
  await page.keyboard.press("l");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "test-results/mobile.png", fullPage: true });
});
