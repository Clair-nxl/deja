#!/usr/bin/env node
// node:sqlite still emits an ExperimentalWarning on first import; hide just that
// warning so `deja mcp` (which must keep stderr clean for clients) stays quiet.
const originalEmit = process.emitWarning;
process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
  const text = typeof warning === 'string' ? warning : warning?.message ?? '';
  if (/sqlite/i.test(text)) return;
  return (originalEmit as (...args: unknown[]) => void).call(process, warning, ...rest);
}) as typeof process.emitWarning;

try {
  const { main } = await import('./main.js');
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
}
