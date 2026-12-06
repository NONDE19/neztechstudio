import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("./components/VideoPreviewStage.tsx", () => ({
  VideoPreviewStage: (props: {
    audioError: string | null;
    audioTrackName: string | null;
    onUploadAudio: (file: File) => Promise<void>;
  }) => (
    <div>
      {props.audioTrackName && <p>{props.audioTrackName}</p>}
      {props.audioError && <p role="alert">{props.audioError}</p>}
      <input
        type="file"
        aria-label="Upload audio track"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) void props.onUploadAudio(file);
        }}
      />
    </div>
  ),
}));

import App from "./App.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("signs in before rendering the studio and sends the password only in the request body", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ authenticated: false }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ authenticated: true }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ jobs: [] }),
    });
  vi.stubGlobal("fetch", fetchMock);

  render(<App />);

  const passwordInput = await screen.findByLabelText("Workspace password");
  expect(passwordInput.getAttribute("type")).toBe("password");
  fireEvent.change(passwordInput, {
    target: { value: "private-local-test-password" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Show password" }));
  expect(passwordInput.getAttribute("type")).toBe("text");
  fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
  expect(passwordInput.getAttribute("type")).toBe("password");
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

  expect(
    await screen.findByRole("heading", { name: "Product Studio" })
  ).toBeTruthy();

  const loginCall = fetchMock.mock.calls.find(
    ([url]) => url === "/api/login"
  );
  expect(loginCall).toBeTruthy();
  expect(JSON.parse(loginCall?.[1]?.body as string)).toEqual({
    password: "private-local-test-password",
  });
  expect(String(loginCall?.[0])).not.toContain("private-local-test-password");
});

it("loads a custom audio track into the studio and rejects non-audio files", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ authenticated: true }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ jobs: [] }),
    });
  vi.stubGlobal("fetch", fetchMock);

  render(<App />);

  const audioInput = await screen.findByLabelText("Upload audio track");
  fireEvent.change(audioInput, {
    target: {
      files: [new File(["audio bytes"], "custom-track.mp3", { type: "audio/mpeg" })],
    },
  });
  expect(await screen.findByText("custom-track.mp3")).toBeTruthy();

  fireEvent.change(audioInput, {
    target: {
      files: [new File(["image bytes"], "not-audio.png", { type: "image/png" })],
    },
  });
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Choose a supported audio file."
  );
});
