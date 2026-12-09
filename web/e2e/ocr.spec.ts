/// <reference lib="dom" />
import { expect, test } from '@playwright/test';

// Real text recognition in a real browser. This also proves the Content-Security-Policy and the self-hosted
// worker, WebAssembly core and language data work together, which unit tests cannot show.
test('reads text from a screenshot on this device, with no request to another site', async ({ page }) => {
  test.setTimeout(180_000);

  const foreign: string[] = [];
  const violations: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (
      url.protocol.startsWith('http') &&
      url.origin !== new URL(page.url() === 'about:blank' ? request.url() : page.url()).origin
    ) {
      foreign.push(request.url());
    }
  });
  page.on('console', (message) => {
    if (/content security policy|refused to/i.test(message.text())) violations.push(message.text());
  });

  await page.goto('/');

  // Draw a screenshot-like image: dark text on white, as a messaging app would show.
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1100;
    canvas.height = 260;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no canvas');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#111111';
    context.font = '46px Arial, Helvetica, sans-serif';
    context.fillText('URGENT: verify your account today', 40, 100);
    context.fillText('at http://paypa1-login.top now', 40, 180);
    return canvas.toDataURL('image/png').split(',')[1] ?? '';
  });

  await page.getByLabel('Screenshot file').setInputFiles({
    name: 'screenshot.png',
    mimeType: 'image/png',
    buffer: Buffer.from(base64, 'base64'),
  });

  await expect(page.getByText(/Text added from the image/)).toBeVisible({ timeout: 150_000 });
  const text = await page.getByRole('textbox', { name: 'Content to analyze' }).inputValue();
  expect(text).toMatch(/urgent/i);
  expect(text).toMatch(/verify your account/i);

  // The recognized text goes through the normal analysis.
  await page.getByRole('button', { name: 'Analyze' }).click();
  await expect(page).toHaveURL(/\/analysis\//);

  expect(violations).toEqual([]);
  expect(foreign).toEqual([]);
});

test('rejects a file that is not an image without loading the reader', async ({ page }) => {
  await page.goto('/');
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));

  await page.getByLabel('Screenshot file').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not an image'),
  });

  await expect(page.getByRole('alert')).toContainText('PNG, JPEG or WebP');
  expect(requests.filter((url) => url.includes('/ocr/'))).toEqual([]);
});
