import { expect, test } from './fixtures';

// What an iPhone needs to show the launch screen of the home-screen app. A browser cannot show the splash itself, so
// this checks each requirement: the Apple meta tag, a launch image whose media query matches the device, and that the
// image exists, has the device's pixel size, has the logo on it and matches the phone's light or dark appearance.
const iPhones = [
  { name: 'iPhone 16 Pro Max', width: 440, height: 956, ratio: 3 },
  { name: 'iPhone Air', width: 420, height: 912, ratio: 3 },
  { name: 'iPhone 16', width: 393, height: 852, ratio: 3 },
  { name: 'iPhone SE', width: 375, height: 667, ratio: 2 },
];

test.describe('launch screen', () => {
  for (const [device, colorScheme] of iPhones.flatMap((iPhone) => [[iPhone, 'light'], [iPhone, 'dark']] as const)) {
    test(`${device.name} has a ${colorScheme} launch screen with the logo`, async ({ browser, baseURL }, testInfo) => {
      test.skip(testInfo.project.name !== 'phone', 'the launch screen is for phones');
      const size = { width: device.width, height: device.height };
      const context = await browser.newContext({ baseURL, viewport: size, screen: size, deviceScaleFactor: device.ratio, isMobile: true, hasTouch: true, colorScheme });
      try {
        const page = await context.newPage();
        await page.goto('/en/login');

        await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');

        const matches = await page
          .locator('link[rel="apple-touch-startup-image"]')
          .evaluateAll((links) => links.filter((link) => window.matchMedia((link as HTMLLinkElement).media).matches).map((link) => link.getAttribute('href')!));
        expect(matches, 'exactly one launch image matches this screen').toHaveLength(1);

        const image = await page.evaluate(async (href) => {
          const picture = new Image();
          picture.src = href;
          await picture.decode();
          const canvas = document.createElement('canvas');
          canvas.width = picture.naturalWidth;
          canvas.height = picture.naturalHeight;
          const draw = canvas.getContext('2d')!;
          draw.drawImage(picture, 0, 0);
          const { data } = draw.getImageData(0, 0, canvas.width, canvas.height);
          let light = 0;
          let dark = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i] > 200) light++;
            else if (data[i] < 50) dark++;
          }
          const pixels = data.length / 4;
          return { width: picture.naturalWidth, height: picture.naturalHeight, corner: data[0], lightShare: light / pixels, darkShare: dark / pixels };
        }, matches[0]);

        expect({ width: image.width, height: image.height }).toEqual({ width: device.width * device.ratio, height: device.height * device.ratio });
        if (colorScheme === 'light') {
          expect(image.corner, 'a light background').toBeGreaterThan(200);
          expect(image.darkShare, 'the logo is drawn, not a plain light image').toBeGreaterThan(0.02);
        } else {
          expect(image.corner, 'a dark background').toBeLessThan(50);
          expect(image.lightShare, 'the logo is drawn, not a plain dark image').toBeGreaterThan(0.02);
        }
      } finally {
        await context.close();
      }
    });
  }
});
