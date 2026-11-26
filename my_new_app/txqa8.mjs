export default async function run(page, ui) {
  await page.goto("http://localhost:3000/transactions");
  await page.waitForTimeout(2000);
  const r = await page.evaluate(() => {
    const input = document.querySelector("input[type=file]");
    const keys = [];
    for (const k in input) {
      keys.push(k);
    }
    const propsKey = keys.find((k) => k.startsWith("__reactProps"));
    const props = propsKey ? input[propsKey] : null;
    return {
      inKeysCount: keys.length,
      found: keys.filter((k) => k.includes("react")),
      hasOnChange: !!props?.onChange,
    };
  });
  return r;
}
