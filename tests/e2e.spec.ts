import { expect, test, type Page } from '@playwright/test';

const VIEWPORTS = [
  { name: 'Desktop 1440x900', width: 1440, height: 900 },
  { name: 'Mobile 375x667 (iPhone SE)', width: 375, height: 667 },
] as const;

async function assertNoHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
}

async function slideUnlock(page: Page) {
  const track = page.getByTestId('unlock-slider-track');
  const thumb = page.getByTestId('unlock-slider-thumb');
  await expect(track).toBeVisible();
  await expect(thumb).toBeVisible();

  const trackBox = await track.boundingBox();
  const thumbBox = await thumb.boundingBox();
  expect(trackBox).not.toBeNull();
  expect(thumbBox).not.toBeNull();

  const startX = thumbBox!.x + thumbBox!.width / 2;
  const startY = thumbBox!.y + thumbBox!.height / 2;
  const endX = trackBox!.x + trackBox!.width - 10;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(endX, startY, { steps: 14 });
  await page.mouse.up();

  await expect(page.getByTestId('power-console')).toBeVisible();
  await expect(page.getByTestId('world-viewport')).toBeVisible();
}

async function swipeLeftToKill(page: Page, testId: string) {
  const card = page.getByTestId(testId);
  await expect(card).toBeVisible();
  const box = await card.boundingBox();
  expect(box).not.toBeNull();

  const startX = box!.x + box!.width * 0.78;
  const y = box!.y + box!.height / 2;
  const endX = box!.x + Math.max(4, box!.width * 0.12);

  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(endX, y, { steps: 10 });
  await page.mouse.up();
}

for (const vp of VIEWPORTS) {
  test.describe(`E2E Acceptance — ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test('LockScreen unlock, hardware slider/toggles, swipe-to-kill, and zero overflow', async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
      });

      await page.goto('/?seed=42');
      await expect(page.getByTestId('lock-screen')).toBeVisible();
      await expect(page.getByTestId('startup-guide-card')).toBeVisible();
      await assertNoHorizontalOverflow(page);

      // Verify lock-screen slide-to-takeover fits inside viewport without vertical clipping
      const trackBox = await page.getByTestId('unlock-slider-track').boundingBox();
      expect(trackBox).not.toBeNull();
      expect(trackBox!.y + trackBox!.height).toBeLessThanOrEqual(vp.height);

      // Slide unlock into Act 1
      await slideUnlock(page);
      await assertNoHorizontalOverflow(page);

      // Verify pauseable ? Quick Guide modal opens and resumes cleanly
      await page.getByTestId('help-guide-btn').click();
      await expect(page.getByTestId('help-guide-modal')).toBeVisible();
      await page.getByTestId('btn-resume-from-help').click();
      await expect(page.getByTestId('help-guide-modal')).toHaveCount(0);

      // Verify brightness slider updates brightness value and instantaneous drain
      const drainBefore = Number(await page.getByTestId('current-drain').textContent());
      const slider = page.getByTestId('brightness-slider');
      await slider.fill('20');
      await expect(page.getByTestId('brightness-value')).toHaveText('20%');

      // Toggle network to 2G and GPS OFF
      await page.getByTestId('net-btn-2G').click();
      await page.getByTestId('gps-toggle').click();
      const drainAfter = Number(await page.getByTestId('current-drain').textContent());
      expect(drainAfter).toBeLessThan(drainBefore);

      // Swipe left on rain-night music process card to kill it
      await expect(page.getByTestId('process-card-music')).toBeVisible();
      await swipeLeftToKill(page, 'process-swipe-music');
      await expect(page.getByTestId('process-card-music')).toHaveCount(0);

      await assertNoHorizontalOverflow(page);
      expect(errors).toEqual([]);
    });

    test('Act 3 flashlight puddle bypass, rogue kill, and 0.8s long-press freeze on slash_price', async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));

      // Jump straight into Act 3 at 3x speed with full 250 mAh
      await page.goto('/?act=3&fast=1&seed=42&mah=250');
      await slideUnlock(page);

      // Turn flashlight ON right away to pass Puddle #1 cleanly (no +10s trip delay)
      await page.getByTestId('flashlight-toggle').click();
      await page.waitForTimeout(3200); // ~9.6s simTime -> past Puddle #1 (100..103s)
      await page.getByTestId('flashlight-toggle').click();

      // Kill ecommerce_popup when it hijacks brightness at ~112s
      const ecomCard = page.getByTestId('process-swipe-ecommerce_popup');
      await expect(ecomCard).toBeVisible({ timeout: 8_000 });
      await swipeLeftToKill(page, 'process-swipe-ecommerce_popup');
      await page.getByTestId('brightness-slider').fill('20');

      // Wait for dual-process rogue slash_price to spawn at simTime 132s (~6.5s later at 3x)
      const slashCard = page.getByTestId('process-swipe-slash_price');
      await expect(slashCard).toBeVisible({ timeout: 14_000 });

      const box = await slashCard.boundingBox();
      expect(box).not.toBeNull();
      const cx = box!.x + box!.width / 2;
      const cy = box!.y + box!.height / 2;

      // Press and hold still for 950ms (> 0.8s) to deep-freeze, confirming progress bar renders mid-hold
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await expect(page.getByTestId('process-freeze-progress')).toBeVisible({ timeout: 600 });
      await page.waitForTimeout(850);
      await page.mouse.up();

      // Confirm permanently frozen (gone and stays gone past the 2s revival window)
      await expect(page.getByTestId('process-card-slash_price')).toHaveCount(0);
      await page.waitForTimeout(1000);
      await expect(page.getByTestId('process-card-slash_price')).toHaveCount(0);

      await assertNoHorizontalOverflow(page);
      expect(errors).toEqual([]);
    });

    test('Direct ?act=5&mah=45 reaches final choice and renders non-empty 750x1100 Will Poster Canvas', async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));

      await page.goto('/?act=5&mah=45&seed=42');
      await slideUnlock(page);

      // Verify Act 5 dual-keepalive unlocked modal appears with 45.0 mAh
      await expect(page.getByTestId('final-choice-modal')).toBeVisible();
      await expect(page.getByTestId('act5-entry-mah')).toContainText('45.0');
      await expect(page.getByTestId('btn-start-miracle')).toBeVisible();
      await assertNoHorizontalOverflow(page);

      // Start 15s dual-keepalive challenge, set 12% brightness + 2G, kill music & final rogue -> True Ending C!
      await page.getByTestId('btn-start-miracle').click();
      await expect(page.getByTestId('act5-dual-checklist')).toBeVisible();

      await page.getByTestId('brightness-slider').fill('12');
      await page.getByTestId('net-btn-2G').click();

      // Kill music if present to keep safe margin
      if ((await page.getByTestId('process-swipe-music').count()) > 0) {
        await swipeLeftToKill(page, 'process-swipe-music');
      }

      // Wait for final wave ecommerce_popup (~3.0s into window) and kill it + re-dim brightness
      const finalEcom = page.getByTestId('process-swipe-ecommerce_popup');
      await expect(finalEcom).toBeVisible({ timeout: 6_000 });
      await swipeLeftToKill(page, 'process-swipe-ecommerce_popup');
      await page.getByTestId('brightness-slider').fill('12');

      // Wait for 12s dual-keepalive to complete -> True Ending C WillPosterModal!
      await expect(page.getByTestId('will-poster-modal')).toBeVisible({ timeout: 18_000 });
      await expect(page.getByTestId('will-poster-modal')).toContainText('结局 C');

      // Verify 750x1100 Canvas dimensions and non-empty rendered pixels + PNG data URL
      const posterCheck = await page.evaluate(() => {
        const canvas = document.querySelector(
          '[data-testid="will-poster-canvas"]'
        ) as HTMLCanvasElement | null;
        const img = document.querySelector(
          '[data-testid="will-poster-image"]'
        ) as HTMLImageElement | null;
        if (!canvas) return null;
        const ctx = canvas.getContext('2d');
        const pixels = ctx ? ctx.getImageData(0, 0, canvas.width, canvas.height).data : null;
        let nonZeroAlpha = 0;
        let colorVariety = new Set<number>();
        if (pixels) {
          for (let i = 0; i < pixels.length; i += 400) {
            if (pixels[i + 3] > 0) nonZeroAlpha++;
            colorVariety.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
          }
        }
        return {
          width: canvas.width,
          height: canvas.height,
          nonZeroAlpha,
          colorVariety: colorVariety.size,
          imgSrcPrefix: img?.src.slice(0, 22) ?? '',
          imgSrcLen: img?.src.length ?? 0,
        };
      });

      expect(posterCheck).not.toBeNull();
      expect(posterCheck!.width).toBe(750);
      expect(posterCheck!.height).toBe(1100);
      expect(posterCheck!.nonZeroAlpha).toBeGreaterThan(100);
      expect(posterCheck!.colorVariety).toBeGreaterThan(10);
      expect(posterCheck!.imgSrcPrefix).toBe('data:image/png;base64,');
      expect(posterCheck!.imgSrcLen).toBeGreaterThan(10_000);

      await expect(page.getByTestId('btn-download-poster')).toBeVisible();
      await assertNoHorizontalOverflow(page);
      expect(errors).toEqual([]);
    });
  });
}
