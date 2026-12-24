import type { APIRequestContext } from '@playwright/test';
import { SignJWT } from 'jose';
import { CAMERA_HEX } from './camera';

export const API_URL = process.env.API_URL ?? 'http://localhost:15180';
const SIGNING_KEY = process.env.E2E_SIGNING_KEY ?? '';

/** A token the API's Development build accepts (colorly-api: E2E:SigningKey). The same claims as an Entra token. */
export async function mintToken(userId: string, role?: 'Admin'): Promise<string> {
  const claims: Record<string, unknown> = { oid: userId, scp: 'access_as_user', name: userId };
  if (role) claims.roles = [role];
  return new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setIssuer('colorly-e2e').setExpirationTime('1h').sign(new TextEncoder().encode(SIGNING_KEY));
}

export type SeededPaint = { id: number; name: string; brandCode: string; brand: string; brandId: number; category: string; hex: string };

/** The Explore list of exactly the paints a run seeded: its own brand category, so no search is needed. */
export const listUrl = (paint: SeededPaint) => `/en/explore/paints?brandId=${paint.brandId}&category=${encodeURIComponent(paint.category)}`;

/** Paints with names no other run uses, so tests can look them up by name and never collide. */
export async function seedPaints(request: APIRequestContext, runId: string): Promise<{ paints: SeededPaint[]; cameraPaint: SeededPaint }> {
  const headers = { Authorization: `Bearer ${await mintToken('e2e-seeder', 'Admin')}` };
  const brands = (await (await request.get(`${API_URL}/api/v1/brands`)).json()) as { id: number; name: string }[];
  const vallejo = brands.find((brand) => brand.name === 'Vallejo');
  if (!vallejo) throw new Error('The API has no Vallejo brand: is it migrated?');

  const wanted = [
    { name: `Shiny Skin ${runId}`, hex: '#E0B49A', finish: 'Matte' },
    { name: `Off-White ${runId}`, hex: '#EFEBDD', finish: 'Matte' },
    { name: `Khaki ${runId}`, hex: '#8A7F4B', finish: 'Satin' },
  ];
  const category = `E2E ${runId}`;
  const seeded: SeededPaint[] = [];
  for (const [index, paint] of wanted.entries()) {
    const brandCode = `E2E-${runId}-${index}`;
    const response = await request.post(`${API_URL}/api/v1/paints`, {
      headers,
      data: { brandId: vallejo.id, name: paint.name, hexCode: paint.hex, brandCode, category, finish: paint.finish },
    });
    if (!response.ok()) throw new Error(`Seeding "${paint.name}" failed: ${response.status()} ${await response.text()}`);
    const created = (await response.json()) as { id: number };
    seeded.push({ id: created.id, name: paint.name, brandCode, brand: 'Vallejo', brandId: vallejo.id, category, hex: paint.hex });
  }

  // The paint the fake camera sees: its own category (so the 3-paint list is unchanged) and exactly the camera's color.
  const cameraCategory = `E2E Camera ${runId}`;
  const cameraName = `Camera Target ${runId}`;
  const cameraCode = `E2E-${runId}-cam`;
  const cameraResponse = await request.post(`${API_URL}/api/v1/paints`, {
    headers,
    data: { brandId: vallejo.id, name: cameraName, hexCode: CAMERA_HEX, brandCode: cameraCode, category: cameraCategory },
  });
  if (!cameraResponse.ok()) throw new Error(`Seeding the camera paint failed: ${cameraResponse.status()} ${await cameraResponse.text()}`);
  const camera = (await cameraResponse.json()) as { id: number };
  const cameraPaint: SeededPaint = { id: camera.id, name: cameraName, brandCode: cameraCode, brand: 'Vallejo', brandId: vallejo.id, category: cameraCategory, hex: CAMERA_HEX };
  return { paints: seeded, cameraPaint };
}

export type SeededBrand = { id: number; name: string; slug: string };

/**
 * A brand of its own with one paint in each of `categories`, as an Admin. A brand page lists a category per paint
 * range, so a test that needs many (the category search) cannot rely on what other runs left in the database.
 * Pass `noColor` to add a paint with no color (a varnish) in the first category.
 */
export async function seedBrand(request: APIRequestContext, runId: string, categories: string[], options: { noColor?: boolean } = {}): Promise<SeededBrand> {
  const headers = { Authorization: `Bearer ${await mintToken('e2e-seeder', 'Admin')}` };
  const name = `E2E Brand ${runId}`;
  const brandResponse = await request.post(`${API_URL}/api/v1/admin/brands`, { headers, data: { name } });
  if (!brandResponse.ok()) throw new Error(`Seeding the brand failed: ${brandResponse.status()} ${await brandResponse.text()}`);
  const brand = (await brandResponse.json()) as SeededBrand;

  const paints: { category: string; name: string; brandCode: string; hexCode?: string }[] = categories.map((category, index) => ({ category, name: `${category} Paint ${runId}`, brandCode: `E2EB-${runId}-${index}`, hexCode: '#336699' }));
  if (options.noColor) paints.push({ category: categories[0], name: `Clear Varnish ${runId}`, brandCode: `E2EB-${runId}-v` });
  for (const paint of paints) {
    const response = await request.post(`${API_URL}/api/v1/paints`, { headers, data: { brandId: brand.id, ...paint } });
    if (!response.ok()) throw new Error(`Seeding "${paint.name}" failed: ${response.status()} ${await response.text()}`);
  }
  return brand;
}

export type PaintPackageSeed = {
  volumeMl?: number | null;
  packageCode?: string | null;
  barcode?: string | null;
};

let eanCounter = 0;

/** Builds a valid, unique EAN-13 barcode (prefix 2 + 11 digits + check digit) for this test run. */
export function makeEan13(workerIndex = 0): string {
  const seq = eanCounter++ % 100;
  const stamp = String(Date.now()).slice(-8);
  const body = `2${workerIndex % 10}${stamp}${String(seq).padStart(2, '0')}`;
  const sum = body.split('').reduce((acc, digit, index) => acc + Number(digit) * (index % 2 ? 3 : 1), 0);
  const checkDigit = (10 - (sum % 10)) % 10;
  return `${body}${checkDigit}`;
}

/** One paint of a brand-new category, as an Admin, for a test that deletes it or needs a specific color: the shared seeded paints must stay. */
export async function createPaint(
  request: APIRequestContext,
  name: string,
  brandCode: string,
  options: { hexCode?: string; category?: string; packages?: PaintPackageSeed[]; otherBarcodes?: string[] } = {},
): Promise<{ id: number; name: string }> {
  const headers = { Authorization: `Bearer ${await mintToken('e2e-seeder', 'Admin')}` };
  const brands = (await (await request.get(`${API_URL}/api/v1/brands`)).json()) as { id: number; name: string }[];
  const vallejo = brands.find((brand) => brand.name === 'Vallejo');
  if (!vallejo) throw new Error('The API has no Vallejo brand: is it migrated?');
  const response = await request.post(`${API_URL}/api/v1/paints`, {
    headers,
    data: {
      brandId: vallejo.id,
      name,
      hexCode: options.hexCode ?? '#7A4B6E',
      brandCode,
      category: options.category ?? 'E2E Deleted',
      ...(options.packages ? { packages: options.packages } : {}),
      ...(options.otherBarcodes ? { otherBarcodes: options.otherBarcodes } : {}),
    },
  });
  if (!response.ok()) throw new Error(`Creating "${name}" failed: ${response.status()} ${await response.text()}`);
  return { id: ((await response.json()) as { id: number }).id, name };
}

/** Soft-deletes paints as an Admin, the way the Admin screen does. */
export async function deletePaintsAsAdmin(request: APIRequestContext, ids: number[], adminId = 'e2e-seeder'): Promise<void> {
  const headers = { Authorization: `Bearer ${await mintToken(adminId, 'Admin')}` };
  const response = await request.post(`${API_URL}/api/v1/admin/paints/delete`, { headers, data: { ids } });
  if (!response.ok()) throw new Error(`Deleting paints failed: ${response.status()} ${await response.text()}`);
}

/** Puts a paint in a user's Existences through the API, optionally setting how many pots they own. */
export async function addToExistences(request: APIRequestContext, userId: string, paintId: number, quantity?: number): Promise<void> {
  const headers = { Authorization: `Bearer ${await mintToken(userId)}` };
  const response = await request.put(`${API_URL}/api/v1/users/me/inventory/${paintId}`, {
    headers,
    params: quantity !== undefined ? { quantity } : undefined,
  });
  if (!response.ok()) throw new Error(`Adding paint ${paintId} to Existences failed: ${response.status()} ${await response.text()}`);
}

/** Puts a paint on a user's shopping list through the API, optionally setting how many pots to buy. */
export async function addToShoppingList(request: APIRequestContext, userId: string, paintId: number, quantity?: number): Promise<void> {
  const headers = { Authorization: `Bearer ${await mintToken(userId)}` };
  const response = await request.put(`${API_URL}/api/v1/users/me/shopping-list/${paintId}`, {
    headers,
    params: quantity !== undefined ? { quantity } : undefined,
  });
  if (!response.ok()) throw new Error(`Adding paint ${paintId} to shopping list failed: ${response.status()} ${await response.text()}`);
}

/** Creates a recipe for a user through the API and returns its id. */
export async function createRecipe(
  request: APIRequestContext,
  userId: string,
  recipe: { name: string; description?: string | null; ingredients: { paintId: number; ratio: number; order: number }[] },
): Promise<{ id: number }> {
  const headers = { Authorization: `Bearer ${await mintToken(userId)}` };
  const response = await request.post(`${API_URL}/api/v1/recipes`, {
    headers,
    data: { name: recipe.name, description: recipe.description ?? null, ingredients: recipe.ingredients },
  });
  if (!response.ok()) throw new Error(`Creating recipe "${recipe.name}" failed: ${response.status()} ${await response.text()}`);
  return { id: ((await response.json()) as { id: number }).id };
}

export type ProjectStepSeed = {
  stage: string;
  paintIds?: number[] | null;
  recipeId?: number | null;
  note?: string | null;
  isDone?: boolean;
};

/** Creates a project for a user through the API and returns its id. */
export async function createProject(
  request: APIRequestContext,
  userId: string,
  project: { name: string; notes?: string | null; steps: ProjectStepSeed[] },
): Promise<{ id: number }> {
  const headers = { Authorization: `Bearer ${await mintToken(userId)}` };
  const response = await request.post(`${API_URL}/api/v1/projects`, {
    headers,
    data: {
      name: project.name,
      notes: project.notes ?? null,
      steps: project.steps.map((step) => ({
        stage: step.stage,
        paintIds: step.paintIds ?? null,
        recipeId: step.recipeId ?? null,
        note: step.note ?? null,
        isDone: step.isDone ?? false,
      })),
    },
  });
  if (!response.ok()) throw new Error(`Creating project "${project.name}" failed: ${response.status()} ${await response.text()}`);
  return { id: ((await response.json()) as { id: number }).id };
}
