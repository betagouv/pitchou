import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import "@gouvfr/dsfr/dist/dsfr.css";
import "../../../app.css";
import DossierFollowButton from "./DossierFollowButton.svelte";

afterEach(cleanup);

/** The DSFR's disabled text color, as computed in this page */
function disabledColor() {
  const probe = document.createElement("span");
  probe.style.color = "var(--text-disabled-grey)";
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

test("a pending change greys the star out while it stays focusable", async () => {
  const done = Promise.withResolvers<void>();
  render(DossierFollowButton, { followed: false, follow: () => done.promise, leave: vi.fn() });
  const button = screen.getByRole("button", { name: "Suivre" });
  const idle = getComputedStyle(button).color;
  expect(idle).not.toBe(disabledColor());
  button.focus();
  await fireEvent.click(button);
  expect(getComputedStyle(button).color).toBe(disabledColor());
  expect(button).toHaveFocus();
  done.resolve();
  await expect.poll(() => getComputedStyle(button).color).toBe(idle);
});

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
