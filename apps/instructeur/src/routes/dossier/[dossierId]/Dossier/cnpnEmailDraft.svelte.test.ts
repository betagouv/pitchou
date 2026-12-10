import { expect, test } from "vitest";
import { updateCnpnAttachmentList } from "./cnpnEmailDraft.ts";

test.each([
  '<p style="text-align: justify;"><strong>Liste des éléments transmis en PJ :</strong></p>',
  '<h2 style="text-align: center;"><em>Liste des éléments</em> transmis en <u>PJ :</u></h2>',
  "<p>Liste des éléments transmis en PJ :</p>",
])("updates attachment names as text under the formatted heading %s", (heading) => {
  const before = "<p>Introduction</p><ul><li>Ne pas modifier</li></ul>";
  const after = "<p>Conclusion</p><ul><li>Autre liste</li></ul>";
  const html = `${before}${heading}<ul class="attachments"><li><p>ancien.pdf</p></li></ul>${after}`;

  const updated = updateCnpnAttachmentList(html, ["saisine <CNPN>.pdf", "rapport-$&-$1.pdf"]);
  expect(updated).toBe(
    `${before}${heading}<ul class="attachments"><li>saisine &lt;CNPN&gt;.pdf</li><li>rapport-$&amp;-$1.pdf</li></ul>${after}`,
  );
  expect(updateCnpnAttachmentList(updated, [])).toBe(
    `${before}${heading}<ul class="attachments"><li>Aucune pièce jointe sélectionnée</li></ul>${after}`,
  );
});

test("keeps other lists when the attachment heading has been removed", () => {
  const html = "<p>Autre liste</p><ul><li>Texte conservé</li></ul>";
  expect(updateCnpnAttachmentList(html, ["rapport.pdf"])).toBe(html);
});
