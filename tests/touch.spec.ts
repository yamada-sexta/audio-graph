import { expect, test, type Page } from "@playwright/test";
import { mockSpeech } from "./speech";

test.use({ hasTouch: true, viewport: { width: 900, height: 1100 } });

const graph = {
  version: 2,
  selectedId: "a",
  graph: {
    nodes: [
      { id: "a", label: "Alpha", x: 100, y: 100, voice: 0 },
      { id: "b", label: "Beta", x: 380, y: 100, voice: 1 },
      { id: "c", label: "Gamma", x: 380, y: 260, voice: 2 },
      { id: "d", label: "Delta", x: 100, y: 420, voice: 3 },
      { id: "far", label: "Far away", x: 1300, y: 1000, voice: 0 },
    ],
    edges: [
      { id: "ab", source: "a", target: "b", label: "Link", directed: true },
    ],
  },
};

type Point = { x: number; y: number; id: number };
const canvasFor = (page: Page) =>
  page.getByRole("group", { name: "Graph canvas" });
const nodeFor = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function center(page: Page, name: string, id = 1): Promise<Point> {
  const box = (await nodeFor(page, name).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, id };
}
async function view(page: Page) {
  return canvasFor(page).evaluate((element) => ({
    left: element.scrollLeft,
    top: element.scrollTop,
    pageY: window.scrollY,
  }));
}
async function touchInput(page: Page) {
  const session = await page.context().newCDPSession(page);
  return async (
    type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
    points: Point[],
    modifiers = 0,
  ) => {
    await session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points,
      modifiers,
    });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
  };
}

test.beforeEach(async ({ page }) => {
  await mockSpeech(page);
  await page.goto("/");
  await page.getByLabel("Import graph JSON").setInputFiles({
    name: "touch.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(graph)),
  });
  await expect(nodeFor(page, "Alpha")).toBeFocused();
  await canvasFor(page).scrollIntoViewIfNeeded();
});

test("one finger continuously selects through empty space without scrolling or duplicate cues", async ({
  page,
}) => {
  await page.evaluate(() => {
    const audioWindow = window as typeof window & { playedTones: number };
    audioWindow.playedTones = 0;
    const create = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const oscillator = create.call(this);
      const start = oscillator.start.bind(oscillator);
      oscillator.start = (when) => {
        audioWindow.playedTones++;
        start(when);
      };
      return oscillator;
    };
  });
  await page.keyboard.press("F8");
  const played = () =>
    page.evaluate(
      () => (window as typeof window & { playedTones: number }).playedTones,
    );
  const touch = await touchInput(page);
  const initial = await view(page);
  const alpha = await center(page, "Alpha");
  const beta = await center(page, "Beta");
  const gamma = await center(page, "Gamma");
  await touch("touchStart", [alpha]);
  expect(await played()).toBe(0);
  // Between the two node buttons, but nearer Beta.
  await touch("touchMove", [{ ...beta, x: beta.x - 125 }]);
  await expect(nodeFor(page, "Beta")).toHaveAttribute("aria-pressed", "true");
  await expect(nodeFor(page, "Beta")).toBeFocused();
  await expect.poll(played).toBe(1);
  await touch("touchMove", [beta]);
  await touch("touchMove", [{ ...beta, x: beta.x + 5 }]);
  expect(await played()).toBe(1);
  await touch("touchMove", [gamma]);
  await expect(nodeFor(page, "Gamma")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(played).toBe(2);
  await touch("touchEnd", []);
  await expect(nodeFor(page, "Gamma")).toBeFocused();
  expect(await played()).toBe(2);
  expect(await view(page)).toEqual(initial);
  // Touch click suppression must not swallow mouse or keyboard activation.
  await nodeFor(page, "Alpha").click();
  await expect(nodeFor(page, "Alpha")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowRight");
  await expect(nodeFor(page, "Beta")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("drag selection works after zoom and scroll and pauses outside the canvas", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Zoom in graph" }).click();
  await page.getByRole("button", { name: "Zoom in graph" }).click();
  await canvasFor(page).scrollIntoViewIfNeeded();
  await canvasFor(page).evaluate((element) => element.scrollTo(200, 120));
  const initial = await view(page);
  const touch = await touchInput(page);
  await touch("touchStart", [await center(page, "Beta")]);
  await expect(nodeFor(page, "Beta")).toBeFocused();
  await touch("touchMove", [await center(page, "Gamma")]);
  await expect(nodeFor(page, "Gamma")).toBeFocused();
  const box = (await canvasFor(page).boundingBox())!;
  await touch("touchMove", [{ id: 1, x: box.x + 10, y: box.y - 10 }]);
  await expect(nodeFor(page, "Gamma")).toHaveAttribute("aria-pressed", "true");
  await touch("touchMove", [await center(page, "Beta")]);
  await expect(nodeFor(page, "Beta")).toBeFocused();
  await touch("touchEnd", []);
  expect(await view(page)).toEqual(initial);
});

test("two fingers zoom around their midpoint, pan, and leave selection unchanged", async ({
  page,
}) => {
  const touch = await touchInput(page);
  const a = await center(page, "Alpha");
  const b = { ...a, x: a.x + 200, id: 2 };
  await touch("touchStart", [a]);
  await touch("touchStart", [a, b]);
  const before = await view(page);
  const box = (await canvasFor(page).boundingBox())!;
  const mid = { x: (a.x + b.x) / 2 - box.x, y: a.y - box.y };
  const anchor = { x: before.left + mid.x, y: before.top + mid.y };
  const widerA = { ...a, x: a.x - 50 };
  const widerB = { ...b, x: b.x + 50 };
  await touch("touchMove", [widerA, widerB]);
  await expect(page.locator(".zoom-controls output")).toHaveText("150%");
  const zoomed = await view(page);
  expect((zoomed.left + mid.x) / 1.5).toBeCloseTo(anchor.x, 0);
  expect((zoomed.top + mid.y) / 1.5).toBeCloseTo(anchor.y, 0);
  const panA = { ...widerA, x: widerA.x - 50, y: widerA.y - 40 };
  const panB = { ...widerB, x: widerB.x - 50, y: widerB.y - 40 };
  await touch("touchMove", [panA, panB]);
  await expect(page.locator(".zoom-controls output")).toHaveText("150%");
  const panned = await view(page);
  expect(panned.left - zoomed.left).toBeCloseTo(50, 0);
  expect(panned.top - zoomed.top).toBeCloseTo(40, 0);
  expect(panned.pageY).toBe(before.pageY);
  await expect(nodeFor(page, "Alpha")).toHaveAttribute("aria-pressed", "true");
  await touch("touchEnd", [panA]);
  await touch("touchMove", [await center(page, "Gamma", 2)]);
  await expect(nodeFor(page, "Alpha")).toHaveAttribute("aria-pressed", "true");
  await touch("touchEnd", []);
  expect(await view(page)).toEqual(panned);
  await expect(nodeFor(page, "Alpha")).toHaveAttribute("aria-pressed", "true");
  await touch("touchStart", [await center(page, "Gamma")]);
  await expect(nodeFor(page, "Gamma")).toBeFocused();
  await touch("touchEnd", []);
  await page.getByRole("button", { name: "Zoom out graph" }).click();
  await expect(page.locator(".zoom-controls output")).toHaveText("140%");
});

test("pinch limits, extra fingers, and cancellation do not leave gestures stuck", async ({
  page,
}) => {
  const touch = await touchInput(page);
  const a = await center(page, "Alpha");
  const b = { ...a, x: a.x + 100, id: 2 };
  await touch("touchStart", [a, b]);
  const farB = { ...b, x: a.x + 400 };
  await touch("touchMove", [a, farB]);
  await expect(page.locator(".zoom-controls output")).toHaveText("180%");
  await expect(
    page.getByRole("button", { name: "Zoom in graph" }),
  ).toBeDisabled();
  const extra = { ...a, id: 3, y: a.y + 100 };
  await touch("touchStart", [a, farB, extra]);
  await touch("touchMove", [a, farB, { ...extra, y: extra.y + 100 }]);
  await expect(page.locator(".zoom-controls output")).toHaveText("180%");
  // CDP touchEnd lists fingers to lift; an empty list lifts all fingers.
  await touch("touchEnd", [{ ...extra, y: extra.y + 100 }]);
  await touch("touchMove", [a, { ...b, x: a.x + 20 }]);
  await expect(page.locator(".zoom-controls output")).toHaveText("50%");
  await expect(
    page.getByRole("button", { name: "Zoom out graph" }),
  ).toBeDisabled();
  await touch("touchCancel", []);
  await touch("touchStart", [await center(page, "Gamma")]);
  await expect(nodeFor(page, "Gamma")).toBeFocused();
  await touch("touchCancel", []);
  await touch("touchStart", [await center(page, "Beta")]);
  await expect(nodeFor(page, "Beta")).toBeFocused();
  await touch("touchEnd", []);
});

test("lost capture and window blur release gesture state for the next drag", async ({
  page,
}) => {
  const touch = await touchInput(page);
  await canvasFor(page).evaluate((element) => {
    element.addEventListener("pointerdown", (event) => {
      (element as HTMLElement).dataset.touchPointer = String(
        (event as PointerEvent).pointerId,
      );
    });
  });
  for (const interrupt of ["capture", "blur"]) {
    const alpha = await center(page, "Alpha");
    await touch("touchStart", [alpha]);
    // Process pending pointer capture before deliberately releasing it.
    await touch("touchMove", [{ ...alpha, x: alpha.x + 1 }]);
    if (interrupt === "capture") {
      await canvasFor(page).evaluate((element) => {
        element.releasePointerCapture(
          Number((element as HTMLElement).dataset.touchPointer),
        );
      });
    } else {
      await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    }
    await touch("touchMove", [await center(page, "Beta")]);
    await expect(nodeFor(page, "Alpha")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await touch("touchEnd", []);
    await touch("touchStart", [await center(page, "Beta")]);
    await expect(nodeFor(page, "Beta")).toBeFocused();
    await touch("touchEnd", []);
  }
});

test("an empty graph accepts touch and pinch gestures without errors", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.getByLabel("Import graph JSON").setInputFiles({
    name: "empty.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        ...graph,
        selectedId: "",
        graph: { nodes: [], edges: [] },
      }),
    ),
  });
  await canvasFor(page).scrollIntoViewIfNeeded();
  const box = (await canvasFor(page).boundingBox())!;
  const a = { x: box.x + 100, y: box.y + 100, id: 1 };
  const b = { ...a, x: a.x + 100, id: 2 };
  const touch = await touchInput(page);
  await touch("touchStart", [a]);
  await expect(canvasFor(page)).toBeFocused();
  await touch("touchStart", [a, b]);
  await touch("touchMove", [a, { ...b, x: b.x + 50 }]);
  await expect(page.locator(".zoom-controls output")).toHaveText("150%");
  await touch("touchEnd", []);
  await expect(canvasFor(page).getByRole("button")).toHaveCount(0);
  expect(errors).toEqual([]);
});

async function savedPosition(page: Page, id = "a") {
  return page.evaluate((nodeId) => {
    const raw = localStorage.getItem("soundbranch.graph.v2");
    if (!raw) return null;
    const graph = JSON.parse(raw).document.graph;
    const node = graph.nodes.find((node: { id: string }) => node.id === nodeId);
    return { x: node.x, y: node.y };
  }, id);
}

for (const modifier of ["Control", "Meta"]) {
  test(`${modifier}+mouse drag previews a move after zoom and scroll, then commits one undoable edit`, async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Zoom in graph" }).click();
    await page.getByRole("button", { name: "Zoom in graph" }).click();
    await canvasFor(page).scrollIntoViewIfNeeded();
    await canvasFor(page).evaluate((element) => element.scrollTo(100, 80));
    await expect.poll(() => savedPosition(page)).toEqual({ x: 100, y: 100 });
    const point = await center(page, "Alpha");
    const edge = page.locator(".graph-edges g > path");
    const beforeEdge = await edge.getAttribute("d");
    await page.keyboard.down(modifier);
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + 60, point.y + 36, { steps: 5 });
    await expect(nodeFor(page, "Alpha")).toHaveCSS("left", "190px");
    await expect(nodeFor(page, "Alpha")).toHaveCSS("top", "170px");
    expect(await edge.getAttribute("d")).not.toBe(beforeEdge);
    expect(await savedPosition(page)).toEqual({ x: 100, y: 100 });
    await page.mouse.up();
    await page.keyboard.up(modifier);
    await expect.poll(() => savedPosition(page)).toEqual({ x: 150, y: 130 });
    await expect(nodeFor(page, "Alpha")).toBeFocused();
    expect(
      await page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("soundbranch.graph.v2")!).document
            .graph.edges,
      ),
    ).toEqual(graph.graph.edges);
    // A modifier click with a little pointer jitter must not add an undo step.
    const current = await center(page, "Alpha");
    await page.keyboard.down(modifier);
    await page.mouse.move(current.x, current.y);
    await page.mouse.down();
    await page.mouse.move(current.x + 2, current.y);
    await page.mouse.up();
    await page.keyboard.up(modifier);
    await page.keyboard.press(`${modifier}+z`);
    await expect.poll(() => savedPosition(page)).toEqual({ x: 100, y: 100 });
    await page.keyboard.press(`${modifier}+Shift+z`);
    await expect.poll(() => savedPosition(page)).toEqual({ x: 150, y: 130 });
    await page.reload();
    await expect(nodeFor(page, "Alpha")).toHaveCSS("left", "190px");
    await expect(nodeFor(page, "Alpha")).toHaveCSS("top", "170px");
  });
}

test("modifier mouse dragging supports negative positions and cancels with Escape", async ({
  page,
}) => {
  const point = await center(page, "Alpha");
  await page.keyboard.down("Control");
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x - 150, point.y);
  await expect(nodeFor(page, "Alpha")).toHaveCSS("left", "-10px");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(nodeFor(page, "Alpha")).toHaveCSS("left", "140px");
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x - 150, point.y);
  await page.mouse.up();
  await page.keyboard.up("Control");
  await expect.poll(() => savedPosition(page)).toEqual({ x: -50, y: 100 });
  await page.keyboard.press("Control+z");
  await expect.poll(() => savedPosition(page)).toEqual({ x: 100, y: 100 });
});

test("Ctrl+touch drag moves a node, while cancellation and a second finger discard the preview", async ({
  page,
}) => {
  const touch = await touchInput(page);
  const point = await center(page, "Alpha");
  await touch("touchStart", [point], 2);
  const moved = { ...point, x: point.x + 60, y: point.y + 40 };
  await touch("touchMove", [moved], 2);
  await expect(nodeFor(page, "Alpha")).toHaveCSS("left", "200px");
  await touch("touchCancel", [], 2);
  await expect(nodeFor(page, "Alpha")).toHaveCSS("left", "140px");
  await touch("touchStart", [point], 2);
  await touch("touchMove", [moved], 2);
  const second = { ...moved, id: 2, x: moved.x + 100 };
  await touch("touchStart", [moved, second], 2);
  await expect(nodeFor(page, "Alpha")).toHaveCSS("left", "140px");
  await touch("touchMove", [moved, { ...second, x: second.x + 50 }], 2);
  await expect(page.locator(".zoom-controls output")).toHaveText("150%");
  await touch("touchEnd", [], 2);
  const zoomed = await center(page, "Alpha");
  await touch("touchStart", [zoomed], 2);
  await touch(
    "touchMove",
    [{ ...zoomed, x: zoomed.x + 60, y: zoomed.y + 30 }],
    2,
  );
  await touch("touchEnd", [], 2);
  await expect.poll(() => savedPosition(page)).toEqual({ x: 140, y: 120 });
  await page.keyboard.press("Control+z");
  await expect.poll(() => savedPosition(page)).toEqual({ x: 100, y: 100 });
});
