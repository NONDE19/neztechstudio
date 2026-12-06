import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AnimalStudioView } from "./AnimalStudioView.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("defaults long-video planning to three minutes and only offers at least three-minute durations", () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ jobs: [] }),
    })
  );

  render(<AnimalStudioView />);

  const durationSelect = screen.getByLabelText(
    "Target video duration"
  ) as HTMLSelectElement;
  expect(durationSelect.value).toBe("180");
  expect(Array.from(durationSelect.options).map((option) => option.value)).toEqual([
    "180",
    "240",
    "300",
  ]);

  fireEvent.change(durationSelect, { target: { value: "300" } });
  expect(durationSelect.value).toBe("300");
  expect(
    screen.getByRole("link", { name: /3–5 minute Storyboard Planner/ }).getAttribute("href")
  ).toBe("#creative-storyboard-planner");
});

it("previews and can remove an optional person reference image", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ jobs: [] }),
    })
  );

  render(<AnimalStudioView />);

  const fileInput = screen.getByLabelText(
    "Person reference image (optional)"
  ) as HTMLInputElement;
  const file = new File(["reference"], "person.png", { type: "image/png" });
  fireEvent.change(fileInput, { target: { files: [file] } });

  const preview = await screen.findByAltText("Person reference preview");
  expect(preview.getAttribute("src")).toMatch(/^data:image\/png;base64,/);

  fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  expect(screen.queryByAltText("Person reference preview")).toBeNull();
});
