import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import DossierFollowButton from "./DossierFollowButton.svelte";

afterEach(cleanup);

test("the button waits for a follow change and ignores clicks meanwhile", async () => {
  const done = Promise.withResolvers<void>();
  const follow = vi.fn(() => done.promise);
  render(DossierFollowButton, { followed: false, follow, leave: vi.fn() });
  const button = screen.getByRole("button", { name: "Suivre" });
  await fireEvent.click(button);
  expect(button).toHaveAttribute("aria-disabled", "true");
  await fireEvent.click(button);
  expect(follow).toHaveBeenCalledOnce();
  done.resolve();
  await expect.poll(() => button.getAttribute("aria-disabled")).toBe("false");
  expect(screen.queryByRole("alert")).toBeNull();
});

test.each([
  [false, "Suivre", "Le dossier n’a pas pu être suivi. Veuillez réessayer."],
  [true, "Ne plus suivre", "Le suivi du dossier n’a pas pu être arrêté. Veuillez réessayer."],
])(
  "a failed change (followed=%s) is reported and can be retried",
  async (followed, name, error) => {
    const change = vi
      .fn()
      .mockRejectedValueOnce(new Error("Refusé"))
      .mockResolvedValueOnce(undefined);
    render(DossierFollowButton, {
      followed,
      follow: followed ? vi.fn() : change,
      leave: followed ? change : vi.fn(),
    });
    const button = screen.getByRole("button", { name });
    button.focus();
    await fireEvent.click(button);
    expect((await screen.findByRole("alert")).textContent).toBe(error);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-disabled", "false");
    await fireEvent.click(button);
    await expect.poll(() => screen.queryByRole("alert")).toBeNull();
    expect(change).toHaveBeenCalledTimes(2);
  },
);
