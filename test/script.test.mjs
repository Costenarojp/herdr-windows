// windows.ps1, or windows.py on Linux, against a folder made for the test. It starts no Herdr.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const linux = process.platform === "linux";
const script = fileURLToPath(new URL(`../mods/windows/windows.${linux ? "py" : "ps1"}`, import.meta.url));
const [program, args] = linux ? ["python3", ["-I", script]] : ["powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script]];
const windows = { skip: !linux && process.platform !== "win32" && "Windows and Linux only", concurrency: true };
function home() {
  const main = mkdtempSync(join(tmpdir(), "herdr-windows-"));
  mkdirSync(join(main, "data/windows/w1/mods"), { recursive: true });
  for (const mod of ["windows", "sqlserver"]) { mkdirSync(join(main, "mods", mod), { recursive: true }); writeFileSync(join(main, "mods", mod, "main.js"), mod); }
  return main;
}
let n = 0;
const ask = (main, request) => new Promise((done, fail) => {
  const file = join(main, `request-${n++}.json`);
  writeFileSync(file, JSON.stringify({ main, ...request }));
  execFile(program, [...args, file], (e, out) => { try { assert.ok(!existsSync(file), "the request stays"); done(JSON.parse(out)); } catch (x) { fail(e ?? x); } });
});

test(linux ? "windows.py" : "windows.ps1", windows, async (t) => {
  await Promise.all([
    t.test("copies mods, and takes SQL Server's answers to the main window", async () => {
      const main = home();
      assert.deepEqual(await ask(main, { do: "sync", id: "w1", mods: ["sqlserver"] }), { ok: true });
      assert.equal(readFileSync(join(main, "data/windows/w1/mods/sqlserver/main.js"), "utf8"), "sqlserver");
      const box = join(main, "data/sqlserver"), own = join(main, "data/windows/w1/data/sqlserver");
      mkdirSync(join(box, "inbox"), { recursive: true }); mkdirSync(join(own, "outbox"), { recursive: true });
      for (const id of ["aaaaaa", "bbbbbb"]) writeFileSync(join(box, `inbox/${id}.json`), "1");
      writeFileSync(join(own, "outbox/bbbbbb.json"), "answer");
      assert.deepEqual(await ask(main, { do: "relay", id: "w1", seen: ["aaaaaa"], taken: ["bbbbbb"], answers: ["bbbbbb"] }), { ok: true });
      assert.ok(existsSync(join(box, "inbox/aaaaaa.seen")) && existsSync(join(box, "inbox/aaaaaa.json")) && !existsSync(join(box, "inbox/bbbbbb.json")));
      assert.equal(readFileSync(join(box, "outbox/bbbbbb.json"), "utf8"), "answer");
      assert.ok(!existsSync(join(own, "outbox/bbbbbb.json")));
      // The link an earlier version made goes, and only the link.
      symlinkSync(join(box, "inbox"), join(own, "inbox"), "junction");
      assert.deepEqual(await ask(main, { do: "sync", id: "w1", mods: [] }), { ok: true });
      assert.ok(!existsSync(join(own, "inbox")));
      assert.deepEqual(await ask(main, { do: "remove", id: "w1" }), { ok: true });
      assert.ok(!existsSync(join(main, "data/windows/w1")));
      assert.ok(existsSync(join(box, "inbox/aaaaaa.json")), "removing a window emptied the main one's folder");
      rmSync(main, { recursive: true });
    }),
    t.test("a window that is a link is removed as one", async () => {
      const main = home(), other = mkdtempSync(join(tmpdir(), "herdr-other-"));
      writeFileSync(join(other, "mine.txt"), "x");
      symlinkSync(other, join(main, "data/windows/w2"), "junction");
      await ask(main, { do: "remove", id: "w2" });
      assert.ok(existsSync(join(other, "mine.txt")));
      assert.ok(!existsSync(join(main, "data/windows/w2")));
      rmSync(main, { recursive: true }); rmSync(other, { recursive: true });
    }),
    t.test("links inside a mod are not followed", async () => {
      const main = home(), other = mkdtempSync(join(tmpdir(), "herdr-other-"));
      writeFileSync(join(other, "secret.txt"), "x");
      symlinkSync(other, join(main, "mods/sqlserver/link"), "junction");
      await ask(main, { do: "sync", id: "w1", mods: ["sqlserver"] });
      assert.ok(!existsSync(join(main, "data/windows/w1/mods/sqlserver/link/secret.txt")));
      rmSync(main, { recursive: true }); rmSync(other, { recursive: true });
    }),
    t.test("nothing outside its folders", async () => {
      const main = home();
      const all = await Promise.all([{ do: "remove", id: ".." }, { do: "remove", id: "w1/../.." }, { do: "sync", id: "w1", mods: ["../../x"] }, { do: "open", id: "w1", mods: [], files: { "../x.json": "1" } },
        { do: "open", id: "w1", mods: [], files: { "mods/a.js": "1" } }, { do: "main", command: "tab.new", args: { mod: 'a" --x' } }, { do: "relay", id: "w1", taken: ["../../x"] }, { do: "x" }].map((r) => ask(main, r)));
      for (const a of all) assert.ok(a.error, JSON.stringify(a));
      rmSync(main, { recursive: true });
    }),
    t.test("a process id that is another program's is not a window", async () => {
      const main = home();
      writeFileSync(join(main, "data/windows/w1/window.pid"), `${process.pid} 1`); writeFileSync(join(main, "data/windows/main.pid"), "junk");
      assert.deepEqual((await ask(main, { do: "list" })).open, []);
      assert.deepEqual(await ask(main, { do: "alive" }), { alive: false });
      rmSync(main, { recursive: true });
    }),
  ]);
});
