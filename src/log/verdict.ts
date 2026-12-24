import type { Action, Verdict } from '../film/types.ts';

const TEST = /(^|[\s;&|(])((npm|pnpm|yarn|bun|deno)\s+(run\s+)?(-\S+\s+)*(test|t|check)(:\S+)?|(npx|pnpm|bunx|yarn)\s+(exec\s+)?(vitest|jest|mocha|ava|playwright|cypress)|vitest|jest|mocha|pytest|python3?\s+-m\s+(pytest|unittest)|node\s+(\S+\s+)*--test|go\s+test|cargo\s+(test|nextest)|dotnet\s+test|(\.\/)?gradlew?\s+(\S+\s+)*test|mvn\s+(\S+\s+)*(test|verify)|rspec|bundle\s+exec\s+rspec|rails\s+test|phpunit|\S*\/phpunit|swift\s+test|make\s+(test|check)|mix\s+test|ctest)(?=$|[\s;&|):])/;
const BUILD = /(^|[\s;&|(])((npm|pnpm|yarn|bun)\s+(run\s+)?(build|lint|typecheck|compile)|(npx\s+|pnpm\s+)?(tsc|eslint|vite\s+build|next\s+build|biome|prettier)|cargo\s+(build|check|clippy)|go\s+(build|vet)|make|cmake|docker\s+build|(\.\/)?gradlew?\s+(\S+\s+)*(build|assemble)|mvn\s+(\S+\s+)*(package|compile))(?=$|[\s;&|):])/;
const COMMIT = /(^|[\s;&|(])git\s+(-\S+\s+(\S+\s+)?)*commit(?=$|\s)/;

/** Decides what a shell command was for. The command text itself is not kept. */
export function classifyCommand(command: string): Action {
  // Quoted text is data, not commands: `git commit -m "fix npm test"` is a commit.
  const bare = command.replace(/<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2/g, ' ').replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, ' ');
  if (TEST.test(bare)) return 'test';
  if (COMMIT.test(bare)) return 'commit';
  if (BUILD.test(bare)) return 'build';
  return 'command';
}

const FAILED = /\b[1-9]\d* (failed|failing|failures?)\b|\b(failures|errors)[=:] ?[1-9]|^\W*fail [1-9]|^(FAIL|FAILED)\b|^--- FAIL|^not ok\b|test result: FAILED/im;
const PASSED = /\b[1-9]\d* (passed|passing)\b|^\W*pass [1-9]|^(PASS|ok)\b|test result: ok|^OK\b|\b[1-9]\d* examples?, 0 failures/im;

/**
 * Did the tests pass? A pipe hides the exit code (`npm test | tail`), so the
 * output counts more than the status. When neither says anything, admit it.
 */
export function judgeTest(command: string, output: string, errored: boolean): Verdict {
  // eslint-disable-next-line no-control-regex
  const text = output.replace(/\u001b\[[0-9;]*m/g, '');
  if (/command not found|Missing script|No tests? (files? )?found/i.test(text) && !PASSED.test(text)) return 'unknown';
  if (FAILED.test(text)) return 'fail';
  if (errored) return 'fail';
  if (PASSED.test(text)) return 'pass';
  if (/\||;|\n/.test(command) || /running in (the )?background/i.test(text)) return 'unknown';
  return 'pass';
}
