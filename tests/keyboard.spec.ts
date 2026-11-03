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
  await expect(instructions.getByRole("listitem")).toHaveCount(19);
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
  await page.keyboard.press("Control+a");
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
    page.getByRole("button", { name: "Disable audio", exact: true }),
  ).toBeVisible();
  for (let i = 1; i <= 2; i++) {
    await page.keyboard.press(String(i));
    await expect(
      page.getByRole("combobox", { name: "Sound design" }),
    ).toHaveValue(["pitch", "rhythm"][i - 1]);
    await expect(selected).toBeFocused();
  }
  await tabTo(page, "slider", "Volume");
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("slider", { name: "Volume", exact: true }),
  ).toHaveValue("26");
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
