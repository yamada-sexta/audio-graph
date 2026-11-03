import { expect, test, type Page } from "@playwright/test";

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

test("opens focused and navigates in all four spatial directions", async ({
  page,
}) => {
  await page.goto("/");
  const node = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(node("Neighborhood gathering")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(node("Community table")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(node("Quiet corner")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(node("Welcome new neighbors")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(node("Neighborhood gathering")).toBeFocused();
  await expect(page.getByRole("tree")).toHaveCount(0);
});

test("creates, renames, connects, edits an edge, deletes and undoes using only keys", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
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
  await expect(node).toBeFocused();
  expect(errors).toEqual([]);
});

test("keyboard controls reach audio settings, help, and a new empty graph", async ({
  page,
}) => {
  await page.goto("/");
  const selected = page.getByRole("button", {
    name: "Neighborhood gathering",
    exact: true,
  });
  await expect(selected).toBeFocused();
  await page.keyboard.press("F8");
  await expect(
    page.getByRole("button", { name: "Disable audio", exact: true }),
  ).toBeVisible();
  for (let i = 1; i <= 5; i++) {
    await page.keyboard.press(String(i));
    await expect(page.getByRole("radio").nth(i - 1)).toBeChecked();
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
    page.getByRole("dialog", { name: "Keyboard commands" }),
  ).toBeVisible();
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
