import { mockSpeech, spokenTexts } from "./speech";
import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await mockSpeech(page);
});

// Interactions in this suite use keyboard events only. Locators assert state;
// they never click, fill, select an option, or programmatically focus controls.
async function tabTo(
  page: Page,
  role: "button" | "radio" | "switch" | "combobox" | "slider",
  name: string | RegExp,
) {
  const target = page.getByRole(role, {
    name,
    exact: typeof name === "string",
  });
  for (let i = 0; i < 60; i++) {
    if (
      await target.evaluateAll((elements) =>
        elements.some((el) => el === document.activeElement),
      )
    )
      return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Could not reach ${String(name)} with Tab`);
}

test("starts with instructions and navigates the graph with all four arrows outside the canvas", async ({
  page,
}) => {
  await page.goto("/");
  const instructions = page.getByRole("region", { name: "Quick instructions" });
  await expect(instructions).toBeFocused();
  await expect(instructions.getByRole("listitem")).toHaveCount(30);
  await expect(instructions).toContainText(
    "Drag one finger to select nodes continuously",
  );
  await expect(page.getByRole("status", { name: "Editor status" })).toBeEmpty();
  await expect(page.getByRole("button", { name: "Keyboard help" })).toHaveCount(
    0,
  );
  await expect(
    page.getByText("More node actions", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator("details")).toHaveCount(0);
  await expect(page.locator(".graph-edges")).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByRole("button", { name: "Community table", exact: true }),
  ).toBeFocused();
  for (const [key, name] of [
    ["ArrowDown", "Quiet corner"],
    ["ArrowRight", "Welcome new neighbors"],
    ["ArrowUp", "Neighborhood gathering"],
  ]) {
    await tabTo(page, "button", "Add node");
    await page.keyboard.press(key);
    const node = page.getByRole("button", { name, exact: true });
    await expect(node).toBeFocused();
    await expect(node).toHaveAttribute("aria-pressed", "true");
  }
  await page.keyboard.press("?");
  await expect(instructions).toBeFocused();
  await tabTo(page, "button", "Start editing");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Neighborhood gathering", exact: true }),
  ).toBeFocused();
});

test("creates, renames, connects, edits an edge, deletes and undoes using only keys", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.keyboard.press("F6");
  await expect(
    page.getByRole("button", { name: "Neighborhood gathering", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("n");
  await expect(page.getByLabel("Node label", { exact: true })).toBeFocused();
  await page.keyboard.type("Independent node");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Independent node", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("ncl123 renamed");
  await page.keyboard.press("Enter");
  const node = page.getByRole("button", {
    name: "ncl123 renamed",
    exact: true,
  });
  await expect(node).toBeFocused();
  await page.keyboard.press("c");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("status", { name: "Editor status" }),
  ).toContainText("Connected");
  await page.keyboard.press("End");
  await page.keyboard.press("l");
  await expect(
    page.getByRole("combobox", { name: "Connection", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.type("Supports");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await tabTo(page, "button", "Save connection");
  await page.keyboard.press("Enter");
  await expect(node).toBeFocused();
  await page.keyboard.press("Space");
  await expect(
    page.getByRole("status", { name: "Editor status" }),
  ).toContainText("Supports");
  await page.keyboard.press("Delete");
  await expect(
    page.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(node).toHaveCount(0);
  await expect(
    page.getByRole("group", { name: "Graph canvas" }).getByRole("button"),
  ).toHaveCount(9);
  await page.keyboard.press("Control+z");
  await expect(node).toBeFocused();
  await page.keyboard.press("Control+Shift+z");
  await expect(node).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(node).toBeFocused();
  await expect(page.getByText("Saved locally", { exact: true })).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("region", { name: "Quick instructions" }),
  ).toBeFocused();
  await page.keyboard.press("F6");
  await expect(node).toBeFocused();
  expect(errors).toEqual([]);
});

test("V toggles browser voice without interfering with typing or other shortcuts", async ({
  page,
}) => {
  await page.goto("/");
  const voice = page.getByRole("switch", { name: "Browser voice" });
  const status = page.getByRole("status", { name: "Editor status" });
  await expect(voice).toHaveAttribute("aria-keyshortcuts", "v");
  await page.keyboard.down("v");
  await expect(voice).toBeChecked();
  await page.keyboard.down("v");
  await page.keyboard.up("v");
  await expect(voice).toBeChecked();
  await expect(status).toHaveText("Browser voice enabled.");
  await expect(
    page.getByRole("button", { name: /enable audio/i }),
  ).toBeVisible();
  expect(await spokenTexts(page)).toEqual([]);

  await page.keyboard.press("F8");
  await expect
    .poll(async () => (await spokenTexts(page)).at(-1))
    .toBe("Audio enabled.");
  await page.keyboard.press("F6");
  await expect
    .poll(async () => (await spokenTexts(page)).at(-1))
    .toContain("Neighborhood gathering");
  const cancels = () =>
    page.evaluate(
      () => (window as typeof window & { speechCancels: number }).speechCancels,
    );
  const before = await cancels();
  const spokenCount = (await spokenTexts(page)).length;
  await page.keyboard.press("v");
  await expect(voice).not.toBeChecked();
  await expect(status).toHaveText("Browser voice disabled.");
  expect(await cancels()).toBeGreaterThan(before);
  expect(await spokenTexts(page)).toHaveLength(spokenCount);
  await expect(
    page.getByRole("button", { name: /disable audio/i }),
  ).toBeVisible();

  for (const key of ["Control+v", "Meta+v", "Alt+v"]) {
    await page.keyboard.press(key);
    await expect(voice).not.toBeChecked();
  }
  await tabTo(page, "combobox", "Sound design");
  await page.keyboard.press("v");
  await expect(voice).not.toBeChecked();
  await page.keyboard.press("F6");
  await page.keyboard.press("n");
  await page.keyboard.type("v");
  await expect(page.getByLabel("Node label", { exact: true })).toHaveValue("v");
  await expect(voice).not.toBeChecked();
  await page.keyboard.press("Tab");
  await page.keyboard.press("v");
  await expect(voice).not.toBeChecked();
  await page.keyboard.press("Escape");

  await page.keyboard.press("Shift+v");
  await expect(voice).toBeChecked();
  await expect
    .poll(async () => (await spokenTexts(page)).at(-1))
    .toBe("Browser voice enabled.");
  await expect(page.getByText("Saved locally", { exact: true })).toBeVisible();
  await page.reload();
  await expect(voice).toBeChecked();
});

test("keyboard controls reach audio settings, instructions, and a new empty graph", async ({
  page,
}) => {
  await page.goto("/");
  await page.keyboard.press("F6");
  const selected = page.getByRole("button", {
    name: "Neighborhood gathering",
    exact: true,
  });
  await expect(selected).toBeFocused();
  await expect(
    page.getByRole("switch", { name: "Browser voice" }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("button", { name: /enable audio/i }),
  ).toHaveAttribute("aria-keyshortcuts", "F8");
  for (let i = 1; i <= 5; i++) {
    await page.keyboard.press(String(i));
    await expect(
      page.getByRole("combobox", { name: "Sound design" }),
    ).toHaveValue(["pitch", "rhythm", "timbre", "movement", "quiet"][i - 1]);
    await expect(selected).toBeFocused();
  }
  await tabTo(page, "slider", "Volume");
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("slider", { name: "Volume", exact: true }),
  ).toHaveValue("71");
  await page.keyboard.press("F6");
  await expect(selected).toBeFocused();
  await page.keyboard.press("?");
  await expect(
    page.getByRole("region", { name: "Quick instructions" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(selected).toBeFocused();
  await tabTo(page, "button", "New graph");
  await page.keyboard.press("Enter");
  await tabTo(page, "button", "Create empty graph");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("group", { name: "Graph canvas" })).toBeFocused();
  await page.keyboard.press("n");
  await page.keyboard.type("Only node");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Only node", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("c");
  await page.keyboard.press("Enter");
  await expect(page.getByText("1 nodes · 1 connections")).toBeVisible();
  await page.keyboard.press("Delete");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("group", { name: "Graph canvas" })).toBeFocused();
});

test("layout check, look around, move feedback and split warnings stay short", async ({
  page,
}) => {
  await page.goto("/");
  await page.keyboard.press("F6");
  const status = page.getByRole("status", { name: "Editor status" });
  await expect(
    page.getByRole("button", { name: "Neighborhood gathering", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("a");
  await expect(status).toHaveText("4 crossings. Most at Accessible spaces.");
  await page.keyboard.press("o");
  await expect(status).toHaveText(
    "Music circle at 12, from Community mural at 2, Welcome new neighbors at 6, Community table at 9, Share stories at 10.",
  );
  await page.keyboard.press("Alt+Shift+ArrowUp");
  await expect(status).toHaveText("Moved up.");
  await page.keyboard.press("Alt+Shift+ArrowUp");
  await expect(status).toHaveText(/^Moved up\. Overlaps Music circle\./);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByRole("button", { name: "Share stories", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("l");
  await tabTo(page, "button", "Remove connection");
  await page.keyboard.press("Enter");
  await expect(status).toHaveText(
    "Connection removed. Share stories is cut off.",
  );
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("PageDown");
  await page.keyboard.press("PageUp");
  await page.keyboard.press("Home");
  await page.keyboard.press("Delete");
  await expect(page.getByRole("dialog")).toContainText(
    "This would split the group into",
  );
});

test("Ctrl and Command arrows move the selected node and support undo and redo", async ({
  page,
}) => {
  await page.goto("/");
  await page.keyboard.press("F6");
  const node = page.getByRole("button", {
    name: "Neighborhood gathering",
    exact: true,
  });
  const position = () =>
    node.evaluate((element) => ({
      x: parseFloat(element.style.left),
      y: parseFloat(element.style.top),
    }));
  const start = await position();
  for (const modifier of ["Control", "Meta"]) {
    await page.keyboard.press(`${modifier}+ArrowRight`);
    expect(await position()).toEqual({ x: start.x + 20, y: start.y });
    await page.keyboard.press(`${modifier}+Shift+ArrowDown`);
    expect(await position()).toEqual({ x: start.x + 20, y: start.y + 80 });
    await expect(node).toBeFocused();
    await expect(node).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press(`${modifier}+z`);
    expect(await position()).toEqual({ x: start.x + 20, y: start.y });
    await page.keyboard.press(`${modifier}+Shift+z`);
    expect(await position()).toEqual({ x: start.x + 20, y: start.y + 80 });
    await page.keyboard.press(`${modifier}+Shift+ArrowUp`);
    await page.keyboard.press(`${modifier}+ArrowLeft`);
    expect(await position()).toEqual(start);
  }
});

test("grid mode reaches unaligned nodes through empty cells", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const node = (id: string, x: number, y: number) => ({
      id,
      label: id,
      x,
      y,
      voice: 0,
    });
    localStorage.setItem(
      "soundbranch.graph.v2",
      JSON.stringify({
        document: {
          version: 2,
          graph: {
            nodes: [
              node("Top left", 0, 0),
              node("Top right", 600, 0),
              node("Center", 300, 200),
              node("Bottom left", 0, 400),
              node("Bottom right", 600, 400),
            ],
            edges: [],
          },
          selectedId: "Top left",
        },
      }),
    );
  });
  await page.goto("/");
  await page.keyboard.press("F6");
  const status = page.getByRole("status", { name: "Editor status" });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.keyboard.press("g");
  await expect(status).toHaveText(/Grid mode on/);
  await expect(page.locator(".grid-lines line")).toHaveCount(6);

  await page.keyboard.press("ArrowRight");
  await expect(status).toHaveText(
    "Empty. Column 2 of 3, row 1 of 3. Center below. Top left to the left. Top right to the right.",
  );
  await expect(page.locator(".grid-cursor")).toBeVisible();
  await expect(button("Top left")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowDown");
  await expect(button("Center")).toBeFocused();
  await expect(page.locator(".grid-cursor")).toHaveCount(0);

  await page.keyboard.press("ArrowLeft");
  await expect(status).toHaveText(/^Empty\. Column 1 of 3, row 2 of 3\./);
  await page.keyboard.press("ArrowUp");
  await expect(button("Top left")).toBeFocused();

  // Out to an empty cell and back to the node that stayed selected and
  // focused, so the status region names it.
  await page.keyboard.press("ArrowRight");
  await expect(status).toHaveText(/^Empty\. Column 2 of 3, row 1 of 3\./);
  await page.keyboard.press("ArrowLeft");
  await expect(status).toHaveText(/^Top left\./);
  await page.keyboard.press("ArrowUp");
  await expect(status).toHaveText("No row above.");

  // N places a node at an empty cell.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("n");
  await page.keyboard.type("Top middle");
  await page.keyboard.press("Enter");
  await expect(button("Top middle")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(button("Center")).toBeFocused();

  await page.keyboard.press("g");
  await expect(status).toHaveText("Grid mode off.");
  await expect(page.locator(".grid-lines line")).toHaveCount(0);
});

test("F toggles full screen for the graph area", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("F6");
  const status = page.getByRole("status", { name: "Editor status" });
  const toggle = page.getByRole("button", { name: "Full screen", exact: true });
  await page.keyboard.press("f");
  await expect(status).toHaveText("Full screen on. Press F or Escape to exit.");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.fullscreenElement?.className)).toBe(
    "graph-stage",
  );
  await expect(
    page.getByRole("button", { name: "Exit full screen" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Neighborhood gathering", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("f");
  await expect(status).toHaveText("Full screen off.");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
  await toggle.click();
  await expect(status).toHaveText("Full screen on. Press F or Escape to exit.");
  await page.getByRole("button", { name: "Exit full screen" }).click();
  await expect(status).toHaveText("Full screen off.");
  expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
});

test("the example fills and centres the full-screen graph area", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await page.keyboard.press("F6");
  await page.keyboard.press("f");
  await expect(
    page.getByRole("button", { name: "Exit full screen" }),
  ).toBeVisible();
  await expect(page.locator(".zoom-controls output")).not.toHaveText("100%");
  const box = await page.evaluate(() => {
    const view = document
      .querySelector(".graph-viewport")!
      .getBoundingClientRect();
    const nodes = [...document.querySelectorAll(".graph-node")].map((n) =>
      n.getBoundingClientRect(),
    );
    return {
      left: Math.min(...nodes.map((n) => n.left)) - view.left,
      right: view.right - Math.max(...nodes.map((n) => n.right)),
      top: Math.min(...nodes.map((n) => n.top)) - view.top,
      bottom: view.bottom - Math.max(...nodes.map((n) => n.bottom)),
      width: view.width,
    };
  });
  expect(Math.abs(box.left - box.right)).toBeLessThan(4);
  expect(Math.abs(box.top - box.bottom)).toBeLessThan(4);
  expect(box.width - box.left - box.right).toBeGreaterThan(box.width * 0.7);
});
