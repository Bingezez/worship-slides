import { defineConfig } from 'tsup';

// Лише CommonJS: @prisma/client — CJS-пакет, його іменовані експорти недоступні з ESM.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['cjs'],
  // Згенерований клієнт не бандлимо: він завантажує бінарний рушій відносно свого каталогу.
  external: [/generated\/client/],
  dts: true,
  sourcemap: true,
  target: 'es2022',
});
