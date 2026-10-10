import { expect, test } from "@playwright/test";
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

test("audio activates and previews every design without browser errors", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Enable audio", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Disable audio", exact: true }),
  ).toBeVisible();
  for (const radio of await page.getByRole("radio").all()) {
    await radio.check();
    for (const name of ["Position", "Movement", "Boundary", "Edit"]) {
      await page.getByRole("button", { name, exact: true }).click();
      await expect(
        page.getByRole("status", { name: "Editor status" }),
      ).toContainText("Preview:");
    }
  }
  await page.getByRole("switch", { name: "Non-speech cues" }).uncheck();
  await expect(
    page.getByRole("button", { name: "Position", exact: true }),
  ).toBeDisabled();
  expect(errors).toEqual([]);
});

test("desktop, narrow layout and modal accessibility", async ({ page }) => {
  await page.goto("/");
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
