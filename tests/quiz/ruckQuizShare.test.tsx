// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/which-ruck",
}));

import WhichRuckPage from "@/app/which-ruck/page";
import RuckQuiz from "@/components/quiz/RuckQuiz";
import { ruckQuiz } from "@/lib/quiz/ruckQuiz";
import { buildShareMessage } from "@/lib/quiz/share";

function setNavigator(key: "share" | "clipboard", value: unknown) {
  Object.defineProperty(navigator, key, { value, configurable: true, writable: true });
}

/** Answers every question with its first option, then skips the reveal to the result. */
function playThrough() {
  fireEvent.click(screen.getByRole("button", { name: "Start the quiz" }));

  for (let i = 0; i < ruckQuiz.questions.length; i += 1) {
    fireEvent.click(screen.getAllByRole("button", { pressed: false })[0]);
  }

  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
}

function resultOutcome() {
  const name = screen.getByText("Your ruck is").nextElementSibling!.textContent;
  return ruckQuiz.outcomes.find((o) => o.name === name)!;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/which-ruck");
  setNavigator("share", undefined);
  setNavigator("clipboard", undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("opening a shared which-ruck link", () => {
  it("renders the start screen when ?r= is present", () => {
    window.history.replaceState(null, "", "/which-ruck?r=heathen");
    render(<WhichRuckPage />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Which ruck are you?" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start the quiz" })).toBeInTheDocument();
    expect(screen.queryByText("Your ruck is")).not.toBeInTheDocument();
  });

  it("tidies the address to /which-ruck without a new history entry", () => {
    window.history.replaceState(null, "", "/which-ruck?r=heathen");
    const pushState = vi.spyOn(window.history, "pushState");
    const before = window.history.length;

    render(<RuckQuiz />);

    expect(window.location.pathname).toBe("/which-ruck");
    expect(window.location.search).toBe("");
    expect(window.history.length).toBe(before);
    expect(pushState).not.toHaveBeenCalled();
  });

  it("handles old links with ru the same way", () => {
    window.history.replaceState(null, "", "/which-ruck?r=heathen&ru=gawn");
    render(<WhichRuckPage />);

    expect(screen.getByRole("button", { name: "Start the quiz" })).toBeInTheDocument();
    expect(screen.queryByText("Runner-up:", { exact: false })).not.toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("keeps the tab title on the quiz, not the sender's result", async () => {
    window.history.replaceState(null, "", "/which-ruck?r=heathen");
    render(<RuckQuiz />);

    // The server's ?r= title can land after the quiz has mounted.
    const late = document.createElement("title");
    late.textContent = "I'm The Ruck Heathen: Backup Midfielder | Footynomics";
    document.head.querySelectorAll("title").forEach((t) => t.remove());
    document.head.appendChild(late);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(document.title).toBe("Which ruck are you? | Footynomics");
  });

  it("leaves a clean address alone", () => {
    const replaceState = vi.spyOn(window.history, "replaceState");
    render(<RuckQuiz />);
    expect(replaceState).not.toHaveBeenCalled();
  });
});

describe("the which-ruck result screen", () => {
  it("does not write ?r= or ?ru= into the address", () => {
    render(<RuckQuiz />);
    const replaceState = vi.spyOn(window.history, "replaceState");
    const pushState = vi.spyOn(window.history, "pushState");

    playThrough();

    expect(screen.getByText("Your ruck is")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/which-ruck");
    expect(window.location.search).toBe("");
    expect(replaceState).not.toHaveBeenCalled();
    expect(pushState).not.toHaveBeenCalled();
  });

  it("Play again returns to the start screen at /which-ruck", () => {
    render(<RuckQuiz />);
    playThrough();

    fireEvent.click(screen.getByRole("button", { name: "Play again" }));

    expect(screen.getByRole("button", { name: "Start the quiz" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/which-ruck");
    expect(window.location.search).toBe("");
  });

  it("uses the Web Share API with the text and ?r= link", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    setNavigator("share", share);
    render(<RuckQuiz />);
    playThrough();
    const outcome = resultOutcome();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Share result" }));
    });

    const { text, url } = buildShareMessage(outcome);
    expect(share).toHaveBeenCalledWith({ title: "Which ruck are you?", text, url });
    expect(url).toMatch(new RegExp(`/which-ruck\\?r=${outcome.id}$`));
    expect(url).not.toContain("ru=");
  });

  it("copies the text and link and shows Copied without the Web Share API", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigator("clipboard", { writeText });
    render(<RuckQuiz />);
    playThrough();
    const outcome = resultOutcome();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Share result" }));
    });

    expect(writeText).toHaveBeenCalledWith(buildShareMessage(outcome).clipboardText);
    expect(screen.getByText("Copied")).toBeVisible();
  });

  it("shows the text and link to copy by hand without clipboard support", async () => {
    render(<RuckQuiz />);
    playThrough();
    const outcome = resultOutcome();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Share result" }));
    });

    expect(screen.getByText("Copy this to share your result:")).toBeVisible();
    expect(
      screen.getByRole("textbox", { name: "Message and link to share your result" }),
    ).toHaveValue(buildShareMessage(outcome).clipboardText);
  });

  it("falls back to the hand-copy box when the clipboard refuses", async () => {
    setNavigator("clipboard", { writeText: vi.fn().mockRejectedValue(new Error("denied")) });
    render(<RuckQuiz />);
    playThrough();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Share result" }));
    });

    expect(screen.getByRole("textbox")).toBeInTheDocument();
    expect(screen.queryByText("Copied")).not.toBeInTheDocument();
  });
});
