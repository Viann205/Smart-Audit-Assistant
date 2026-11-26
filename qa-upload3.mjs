export default async function run(page) {
  const out = { steps: [], console: [], failed: [] };
  page.on("console", (m) => out.console.push(m.text().slice(0, 200)));
  page.on("response", (r) => {
    if (r.status() >= 400) out.failed.push(`${r.url()} -> ${r.status()}`);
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

  // Verify cookie present
  out.cookies = (await page.context().cookies("http://localhost:3000")).map(
    (c) => `${c.name}=${c.value.slice(0, 20)}`,
  );

  await page.goto("http://localhost:3000/documents", {
    waitUntil: "domcontentloaded",
  });
  out.url1 = page.url();
  await page.waitForTimeout(3000);
  out.url2 = page.url();
  out.bodySnippet = await page.evaluate(() =>
    document.body.innerText.slice(0, 600),
  );
  out.fileInputs = await page.evaluate(
    () => document.querySelectorAll('input[type="file"]').length,
  );
  return out;
}
