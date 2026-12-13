import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function resolveRuntimeDir() {
  const emitted = join(root, "output/gopurs_runtime");
  if (existsSync(emitted)) {
    const rt = join(emitted, "runtime.go");
    if (!existsSync(rt) || /\bfunc\s+Func11\s*\(/.test(readFileSync(rt, "utf8"))) {
      return emitted;
    }
  }
  const fallback = resolve(root, "../gopurs/runtime");
  if (existsSync(fallback)) return fallback;
  if (existsSync(emitted)) return emitted;
  throw new Error(
    "gopurs runtime directory not found (checked output/gopurs_runtime and ../gopurs/runtime)",
  );
}

const runtimeDir = resolveRuntimeDir();
const work = mkdtempSync(join(tmpdir(), "gopurs-foreign-function-data-"));
try {
  const targetRuntime = join(work, "output/gopurs_runtime");
  mkdirSync(targetRuntime, { recursive: true });
  for (const entry of readdirSync(runtimeDir)) {
    if (entry.endsWith("_test.go")) continue;
    if (entry.endsWith(".go") || entry.endsWith(".s")) {
      copyFileSync(join(runtimeDir, entry), join(targetRuntime, entry));
    }
  }
  mkdirSync(join(work, "ffi"));
  writeFileSync(join(work, "go.mod"), "module gopurs\n\ngo 1.22\n");
  writeFileSync(join(work, "ffi/ffi.go"), readFileSync(join(root, "src/Foreign.go")));
  writeFileSync(join(work, "ffi/ffi_test.go"), readFileSync(join(root, "test/function-data_test.go")));
  const result = spawnSync("go", ["test", "-race", "-count=1", "./ffi"], {
    cwd: work,
    stdio: "inherit",
    env: { ...process.env, GOWORK: "off" },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
