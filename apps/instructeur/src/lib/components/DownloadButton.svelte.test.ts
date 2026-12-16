import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import DownloadButton from "./DownloadButton.svelte";

afterEach(cleanup);

test("a failed file generation shows an error and allows retry", async () => {
  const makeFileContentBlob = vi.fn().mockRejectedValue(new Error("offline"));
  render(DownloadButton, { makeFilename: () => "test.ods", makeFileContentBlob });
  const button = screen.getByRole("button", { name: "Télécharger" });
  await fireEvent.click(button);
  expect((await screen.findByRole("alert")).textContent).toContain("Le téléchargement a échoué");
  await fireEvent.click(button);
  expect(makeFileContentBlob).toHaveBeenCalledTimes(2);
});
