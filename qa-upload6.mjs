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
  await page.goto("http://localhost:3000/audits", {
    waitUntil: "domcontentloaded",
  });
  await page.waitForTimeout(3000);
  const open = page.getByRole("button", { name: /Open|Continue/ }).first();
  if (await open.count()) {
    await open.click();
  }
  await page.waitForURL("**/dashboard**", { timeout: 20000 }).catch(() => {});
  out.afterOpen = page.url();

  await page.goto("http://localhost:3000/documents", {
    waitUntil: "domcontentloaded",
  });
  await page.waitForTimeout(8000);
  out.docUrl = page.url();
  out.fileInputs = await page.evaluate(
    () => document.querySelectorAll('input[type="file"]').length,
  );
  out.body = await page.evaluate(() => document.body.innerText.slice(0, 1200));
  return out;
}
