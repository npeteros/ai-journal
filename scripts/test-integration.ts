/**
 * One-shot integration test run: starts the Docker test database, runs the suite, then always
 * removes the container (even when tests fail or the run is interrupted) and exits with the
 * test run's exit code.
 *
 * Usage: npm run test:integration:docker [-- <extra vitest args>]
 */
import { spawnSync } from 'node:child_process'

const COMPOSE = 'docker compose -f docker-compose.test.yml'

function run(command: string, args: string[] = []): number {
  // `shell` lets Windows resolve `npx`/`docker` the same way a terminal would.
  const result = spawnSync([command, ...args].join(' '), { stdio: 'inherit', shell: true })
  if (result.error) console.error(result.error)
  return result.status ?? 1
}

// Ctrl+C reaches the child processes directly; the script keeps going so it can tear down.
process.on('SIGINT', () => undefined)

console.info('Starting the integration test database...')
const upCode = run(`${COMPOSE} up -d --wait`)

let testCode = upCode
if (upCode === 0) {
  testCode = run('npx vitest run --config vitest.integration.config.mts', process.argv.slice(2))
} else {
  console.error('Could not start the test database. Is Docker running?')
}

console.info('Removing the integration test database...')
const downCode = run(`${COMPOSE} down -v`)
if (downCode !== 0) {
  console.error(`Teardown failed; run \`${COMPOSE} down -v\` to remove the container.`)
}

process.exit(testCode !== 0 ? testCode : downCode)
