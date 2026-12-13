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
const skipIfNoRuntime = process.argv.includes("--skip-if-no-runtime");

function resolveRuntimeDir() {
  const emitted = join(root, "output/gopurs_runtime");
  if (existsSync(emitted)) {
    const rt = join(emitted, "runtime.go");
    if (!existsSync(rt) || /\bfunc\s+RecordDict5\s*\(/.test(readFileSync(rt, "utf8"))) {
      return emitted;
    }
  }
  const fallback = resolve(root, "../gopurs/runtime");
  if (existsSync(fallback)) return fallback;
  if (existsSync(emitted)) return emitted;
  return null;
}

const runtimeDir = resolveRuntimeDir();
if (!runtimeDir) {
  if (skipIfNoRuntime) process.exit(0);
  throw new Error(
    "gopurs runtime directory not found (checked output/gopurs_runtime and ../gopurs/runtime)",
  );
}

const work = mkdtempSync(join(tmpdir(), "gopurs-foreign-json-records-"));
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
  mkdirSync(join(work, "index"));
  writeFileSync(join(work, "go.mod"), "module gopurs\n\ngo 1.22\n");
  writeFileSync(join(work, "ffi/ffi.go"), readFileSync(join(root, "src/Foreign.go")));
  writeFileSync(join(work, "ffi/ffi_test.go"), readFileSync(join(root, "test/json-records_test.go")));
  writeFileSync(join(work, "index/index.go"), readFileSync(join(root, "src/Foreign/Index.go")));
  writeFileSync(join(work, "index/index_test.go"), readFileSync(join(root, "test/indexed-readers_test.go")));
  // The serializer, rather than Foreign transport, owns JSON's omission/null rules.
  const leaf = { absent: undefined, null: null, zero: 0 };
  writeFileSync(
    join(work, "ffi/json-boundary-reference.json"),
    JSON.stringify({
      object: { absent: undefined, nested: leaf, list: [undefined, null, leaf] },
      mixed: [undefined, null, { absent: undefined, null: null }],
    }),
  );
  const result = spawnSync("go", ["test", "-race", "-count=1", "-v", "./ffi", "./index"], {
    cwd: work,
    encoding: "utf8",
    env: { ...process.env, GOWORK: "off" },
    timeout: 120000,
  });
  process.stdout.write(result.stdout ?? "");
  process.stderr.write(result.stderr ?? "");
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
