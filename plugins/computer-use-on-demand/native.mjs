import { spawn } from "node:child_process";

// Keep the bundled Node runtime as the parent of node_repl on macOS.
const [command, ...args] = process.argv.slice(2);
const runtime = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"] });

process.stdin.pipe(runtime.stdin);
runtime.stdout.pipe(process.stdout);

runtime.stdin.on("error", (error) => {
  if (error.code !== "EPIPE") {
    process.stderr.write("Unable to write to the Computer Use runtime.\n");
  }
});

runtime.on("error", () => {
  process.stderr.write("Unable to start the Computer Use runtime.\n");
  process.stdin.destroy();
});

runtime.on("close", (code) => {
  process.exitCode = code ?? 1;
  process.stdin.destroy();
});

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.once(signal, () => runtime.kill(signal));
}
