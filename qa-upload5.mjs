export default async function run(page) {
  const out = { steps: [], console: [], failed: [], uploads: [] };
  page.on("console", (m) => {
    if (m.type() === "error") out.console.push(m.text().slice(0, 400));
  });
  page.on("response", (r) => {
    if (r.request().method() === "POST" && r.url().includes("/api/documents"))
      out.uploads.push(`${r.url()} -> ${r.status()}`);
    if (r.url().includes("/api/") && r.status() >= 400)
      out.failed.push(`${r.url()} -> ${r.status()}`);
  });

  await page.goto("http://localhost:3000/login");
  await page.context().addCookies([
    {
      name: "audit_auth",
      value:
        "eyJzdWIiOiJ2aWFubjIwNSIsImlhdCI6MTc5MzYxMTM1MywiZXhwIjoxNzkzNjE0OTUzfQ.Cm5g-94cm6Z2-Qx1LX1RRIJrDaULRf6cWu5i8omt4E4",
      url: "http://localhost:3000",
    },
  ]);
  // Open the audit to set scope
  await page.goto("http://localhost:3000/audits", {
    waitUntil: "domcontentloaded",
  });
  await page.waitForTimeout(2000);
  const open = page.getByRole("button", { name: "Open" }).first();
  if (await open.count()) {
    await open.click();
  }
  await page.waitForURL("**/dashboard", { timeout: 15000 }).catch(() => {});

  // Now documents, SECOND upload attempt
  await page.goto("http://localhost:3000/documents", {
    waitUntil: "domcontentloaded",
  });
  await page.waitForSelector('input[type="file"]', { timeout: 20000 });
  await page.waitForTimeout(1500);
  out.docUrl = page.url();

  const set = await page.evaluate(() => {
    const input = document.querySelector('input[type="file"]');
    const pdf =
      "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\nxref\n0 4\n0000000000 65535 f \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n0\n%%EOF";
    const bytes = new TextEncoder().encode(pdf);
    const f = new File([bytes], "test-doc-2.pdf", { type: "application/pdf" });
    const dt = new DataTransfer();
    dt.items.add(f);
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return input.files.length;
  });
  out.pick = set;
  await page.waitForTimeout(800);
  const btn = page.getByRole("button", { name: /Upload/ }).first();
  out.btnEnabled = await btn.isEnabled();
  await btn.click();
  await page.waitForTimeout(9000);
  out.afterUpload = await page.evaluate(() =>
    document.body.innerText.slice(0, 1600),
  );
  return out;
}
