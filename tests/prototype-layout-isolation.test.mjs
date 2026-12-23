import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const layout = await readFile(new URL('../app/layout.js', import.meta.url), 'utf8');
const globalStyles = await readFile(new URL('../styles/index.css', import.meta.url), 'utf8');

assert.match(
  layout,
  /const isPrototypeRoute = pathname === "\/prototype" \|\| pathname\.startsWith\("\/prototype\/"\);/,
  'prototype route matching must be exact and include descendants only',
);
assert.match(layout, /!isPrototypeRoute && !pathname\.includes\("\/dashboard"\) \? <Header \/> : null/,
  'global Header must remain as before on all non-prototype, non-dashboard routes');
assert.match(layout, /!isPrototypeRoute && !pathname\.includes\("\/dashboard"\) \? <Footer \/> : null/,
  'global Footer must remain as before on all non-prototype, non-dashboard routes');
assert.match(layout, /!isPrototypeRoute \? <ScrollToTop \/> : null/,
  'ScrollToTop must be omitted only on prototype and its descendants');
assert.match(layout, /import \{ Inter \} from "next\/font\/google";/,
  'retain the existing Next.js Inter font integration');
assert.match(layout, /const inter = Inter\(\{ subsets: \["latin"\] \}\);/,
  'retain the existing Inter configuration so Next.js can self-host its compiled font');
assert.doesNotMatch(globalStyles, /fonts\.googleapis\.com|fonts\.gstatic\.com/,
  'global CSS must not initiate a browser request to Google Fonts');
assert.match(globalStyles, /font-family: "Inter", sans-serif;/,
  'preserve the global Inter/system fallback declaration');

console.log('PASS exact /prototype and descendant route match');
console.log('PASS Header/Footer suppressed only for prototype while dashboard gate is retained');
console.log('PASS ScrollToTop suppressed only for prototype');
console.log('PASS Next.js local Inter integration retained');
console.log('PASS no Google Fonts CSS URL remains in global stylesheet');
console.log('PASS global Inter/system fallback declaration retained');
