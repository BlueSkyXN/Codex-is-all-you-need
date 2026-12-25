import { spawn } from "node:child_process";

// Keep the bundled Node runtime as the parent of node_repl on macOS.
const [command, ...args] = process.argv.slice(2);
if (!command) {
  process.stderr.write("Missing Computer Use runtime command.\n");
  process.exit(1);
}

const runtime = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"] });

process.stdin.pipe(runtime.stdin);
runtime.stdout.pipe(process.stdout);

process.stdin.on("error", () => {
  runtime.stdin.end();
});

process.stdout.on("error", (error) => {
  if (error.code !== "EPIPE") {
    process.stderr.write("Unable to write Computer Use runtime output.\n");
  }
  runtime.stdout.unpipe(process.stdout);
  process.stdin.destroy();
  if (runtime.exitCode === null && runtime.signalCode === null) {
    runtime.kill("SIGTERM");
  }
});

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
  process.once(signal, () => {
    if (runtime.exitCode === null && runtime.signalCode === null) {
      runtime.kill(signal);
    }
  });
}
