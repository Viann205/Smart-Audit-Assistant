export default async function run(page, ui) {
  // go to transactions page
  if (!page.url().includes('/transactions')) {
    await page.goto('http://localhost:3000/transactions');
  }
  await page.waitForTimeout(1500);
  const before = await ui.snapshot();

  // find the hidden file input and set a file on it directly
  const csv = 'Date,Description,Amount,Category\n2026-01-01,Store A,-50,Groceries\n2026-01-02,Store B,-1200,Electronics\n';
  await page.setInputFiles('input[type=file]', {
    name: 'test.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8'),
  });
  await page.waitForTimeout(800);
  const after = await ui.snapshot();

  // click the Upload button
  const up = after.match(/@(e\d+) button "Upload[^\n]*/)?.[1];
  if (!up) return { error: 'no upload button', before, after };
  await ui.click(up);
  await page.waitForTimeout(6000);
  const final = await ui.snapshot({ full: true });
  return { uploadBtn: up, beforeHasChoose: before.includes('Choose'), queueAppeared: after !== before, final: final.slice(0, 3000) };
}
