import { expect, test } from "vitest";
import { parseRequest } from "./request.ts";

const request = {
  requestId: "e82d7cea-6c31-43c6-a251-e64e7c696a37",
  subject: "Saisine du CNPN",
  cc: [],
  attachmentIds: [],
};

test.each(["<p><br></p>", "<p>&nbsp;&#160;</p>"])(
  "rejects a mail body with no text: %s",
  (htmlBody) => {
    expect(() => parseRequest({ ...request, htmlBody })).toThrow(
      expect.objectContaining({
        status: 400,
        body: expect.objectContaining({ message: "Le corps du mail est vide." }),
      }),
    );
  },
);

test("accepts visible text with escaped punctuation", () => {
  const htmlBody = "<p>&lt;Dossier A&gt; &amp; annexes</p>";
  expect(parseRequest({ ...request, htmlBody }).htmlBody).toBe(htmlBody);
});
