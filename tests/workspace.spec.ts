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

test("audio plays on the first keypress by default and changes every design", async ({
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
  for (const value of ["pitch", "rhythm", "separator"]) {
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

test("audio icons preview, play before counts, undo and persist on nodes", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const audioWindow = window as typeof window & { iconSounds: string[] };
    audioWindow.iconSounds = [];
    const createOscillator = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const oscillator = createOscillator.call(this);
      const start = oscillator.start.bind(oscillator);
      oscillator.start = (when) => {
        audioWindow.iconSounds.push(oscillator.type);
        start(when);
      };
      return oscillator;
    };
  });
  await page.goto("/");
  await enableBrowserSpeech(page);
  const chooser = page.getByRole("combobox", {
    name: "Audio icon",
    exact: true,
  });
  await expect(chooser).toHaveValue("");
  await expect(chooser.getByRole("option")).toHaveCount(7);
  await chooser.focus();
  await chooser.selectOption("pluck");
  await expect(chooser).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as typeof window & { iconSounds: string[] }).iconSounds,
      ),
    )
    .toEqual(["triangle", "sine"]);
  await page.evaluate(() => {
    (window as typeof window & { iconSounds: string[] }).iconSounds = [];
  });
  await page.getByRole("button", { name: "Preview icon", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as typeof window & { iconSounds: string[] }).iconSounds,
      ),
    )
    .toEqual(["triangle", "sine"]);
  await page.evaluate(() => {
    (window as typeof window & { iconSounds: string[] }).iconSounds = [];
  });
  await page.keyboard.press("F6");
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as typeof window & { iconSounds: string[] }).iconSounds,
      ),
    )
    .toEqual(["triangle", "sine", "sine", "sine"]);
  await page.keyboard.press("Control+z");
  await expect(chooser).toHaveValue("");
  await page.keyboard.press("Control+Shift+z");
  await expect(chooser).toHaveValue("pluck");
  await expect(page.getByText("Saved locally", { exact: true })).toBeVisible();
  await page.reload();
  await expect(chooser).toHaveValue("pluck");
  await page.keyboard.press("F6");
  await page.keyboard.press("i");
  await expect
    .poll(async () => (await spokenTexts(page)).at(-1))
    .toContain("Plucked string");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  const download = await downloadPromise;
  await page
    .getByLabel("Import graph JSON")
    .setInputFiles((await download.path())!);
  await expect(chooser).toHaveValue("pluck");
  await chooser.selectOption("");
  await expect(
    page.getByRole("button", { name: "Preview icon", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Quiet corner", exact: true }).click();
  await expect(chooser).toHaveValue("bell");
  expect(errors).toEqual([]);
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
  await enableBrowserSpeech(page);
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await spokenTexts(page)).at(-1))
    .toContain("Quick instructions");
  expect(
    (await spokenTexts(page)).filter((text) =>
      text.includes("Quick instructions"),
    ),
  ).toHaveLength(2);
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
