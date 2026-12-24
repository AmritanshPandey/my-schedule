// Makes this file a module, so the names below stay local to it and don't clash with Node's types.
export {};

type Entry = { name: string; isDirectory(): boolean };
declare const __dirname: string;
// The app's types don't include Node's, so the three calls used here are typed by hand.
const { readdirSync, readFileSync } = jest.requireActual<{
  readdirSync(dir: string, opts: { withFileTypes: true }): Entry[];
  readFileSync(file: string, enc: 'utf8'): string;
}>('fs');
const { join } = jest.requireActual<{ join(...parts: string[]): string }>('path');

const SRC = join(__dirname, '../src');
/** The heading number inside the note editor's toolbar icon is part of the icon. */
const ICON_TEXT = ['components/notes/NoteEditor.tsx:11'];

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx$/.test(e.name) ? [join(dir, e.name)] : []));

test('no text is set smaller than 12pt', () => {
  const small = files(SRC).flatMap((f) =>
    [...readFileSync(f, 'utf8').matchAll(/text-\[([\d.]+)px\]/g)].filter((m) => Number(m[1]) < 12).map((m) => `${f.slice(SRC.length + 1)}:${m[1]}`),
  );
  expect(small.filter((s) => !ICON_TEXT.includes(s))).toEqual([]);
});

/** The 8-point ladder (DESIGN.md, "iPhone app scale"). Sizes a point apart read as one muddy size. */
const LADDER = [12, 14, 16, 20, 24, 32, 40, 48, 56, 64];

test('every text size is on the 8-point ladder', () => {
  const off = files(SRC).flatMap((f) =>
    [...readFileSync(f, 'utf8').matchAll(/text-\[([\d.]+)px\]/g)].filter((m) => !LADDER.includes(Number(m[1]))).map((m) => `${f.slice(SRC.length + 1)}:${m[1]}`),
  );
  expect(off.filter((s) => !ICON_TEXT.includes(s))).toEqual([]);
});
