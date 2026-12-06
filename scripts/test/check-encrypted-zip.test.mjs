// Proves the sensor for the encrypted-zip exception (scripts/check-encrypted-zip.mjs). Zips are built here, tiny and
// empty of any image: only the headers matter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  ZIP_NAME,
  checkEncryptedZips,
  duplicateProblems,
  filesToCheck,
  zipEntryNames,
  zipProblems,
} from '../check-encrypted-zip.mjs';

/** A zip with one entry per `{ name, encrypted, method, strength }`; data is a few placeholder bytes. */
function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, encrypted = true, method = 99, strength = 3 } of entries) {
    const nameBuf = Buffer.from(name);
    const aes = Buffer.alloc(11);
    aes.writeUInt16LE(0x9901, 0);
    aes.writeUInt16LE(7, 2);
    aes.writeUInt16LE(2, 4);
    aes.write('AE', 6, 'latin1');
    aes[8] = strength;
    aes.writeUInt16LE(8, 9);
    const extra = method === 99 ? aes : Buffer.alloc(0);
    const flags = encrypted ? 1 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(51, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(4, 18);
    local.writeUInt32LE(4, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(extra.length, 28);
    const body = Buffer.concat([local, nameBuf, extra, Buffer.from('data')]);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(51, 4);
    central.writeUInt16LE(51, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(4, 20);
    central.writeUInt32LE(4, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(extra.length, 30);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, nameBuf, extra]));
    locals.push(body);
    offset += body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('a zip whose every entry is AES-256 encrypted passes', () => {
  assert.deepEqual(zipProblems(buildZip([{ name: 'a.png' }, { name: 'b.png' }])), []);
});

test('an entry without the encrypted flag is refused', () => {
  const problems = zipProblems(buildZip([{ name: 'a.png' }, { name: 'b.png', encrypted: false, method: 0 }]));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /"b.png" is not encrypted/);
});

test('legacy ZipCrypto and AES-128 are refused', () => {
  assert.match(zipProblems(buildZip([{ name: 'a.png', method: 8 }]))[0], /ZipCrypto/);
  assert.match(zipProblems(buildZip([{ name: 'a.png', strength: 1 }]))[0], /not AES-256/);
});

test('a file that is not a zip, and an empty zip, are refused', () => {
  assert.match(zipProblems(Buffer.from('not a zip at all, just text....'))[0], /not a zip/);
  assert.match(zipProblems(buildZip([]))[0], /no file entries/);
});

test('only encrypted zips and a README may live in the lab folder', () => {
  const read = () => buildZip([{ name: 'a.png' }]);
  assert.deepEqual(
    checkEncryptedZips(['apps/agent/ocr-lab/real-prints.zip', 'apps/agent/ocr-lab/README.md'], read),
    [],
  );
  const other = checkEncryptedZips(['apps/agent/ocr-lab/notes.txt', 'apps/agent/ocr-lab/x/y.zip'], read);
  assert.equal(other.length, 2);
  assert.match(other[0], /only encrypted .zip files and a README/);
});

test('an unencrypted zip in the lab folder is refused, and zips elsewhere are not this sensor', () => {
  const plain = () => buildZip([{ name: 'a.png', encrypted: false, method: 0 }]);
  assert.equal(checkEncryptedZips(['apps/agent/ocr-lab/real-prints.zip'], plain).length, 1);
  assert.deepEqual(checkEncryptedZips(['docs/x.zip'], plain), []);
});

test('every file committed in the lab folder passes', () => {
  const files = execFileSync('git', ['ls-files', 'apps/agent/ocr-lab/'], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
  assert.deepEqual(
    checkEncryptedZips(files, (f) => readFileSync(f)),
    [],
  );
});

// --- More than one zip (GitHub refuses a file over 100 MB, so new prints go in real-prints-<n>.zip) ---

const LAB = 'apps/agent/ocr-lab/';
const zipsOf = (byFile) => (file) => buildZip(byFile[file.slice(LAB.length)].map((name) => ({ name })));

test('the first zip and the numbered ones are the zips of the folder, nothing else', () => {
  for (const name of [
    'real-prints.zip',
    'real-prints-1.zip',
    'real-prints-2.zip',
    'real-prints-10.zip',
    'real-prints-99.zip',
  ]) {
    assert.match(name, ZIP_NAME, name);
  }
  for (const name of [
    'real-prints-0.zip',
    'real-prints-02.zip',
    'real-prints-x.zip',
    'real-prints-.zip',
    'real-prints-2-3.zip',
    'prints.zip',
    'real-prints.zip.bak',
    'real-prints-2.7z',
    'real-prints-1abc.zip',
    'real-prints-2.ZIP',
    'REAL-PRINTS.zip',
    'Real-Prints-2.zip',
    'old-real-prints.zip',
  ]) {
    assert.doesNotMatch(name, ZIP_NAME, name);
  }
});

test('the first zip and the numbered ones all pass when their files are different', () => {
  const read = zipsOf({
    'real-prints.zip': ['real-prints/a.png', 'real-prints/b.png'],
    'real-prints-2.zip': ['c.png', 'maintainer-gamesearch-expected.json'],
    'real-prints-3.zip': ['d.png'],
  });
  const files = ['real-prints.zip', 'real-prints-2.zip', 'real-prints-3.zip', 'README.md'].map(
    (f) => LAB + f,
  );
  assert.deepEqual(checkEncryptedZips(files, read), []);
});

test('every numbered zip is held to AES-256 like the first, and the problem names the zip', () => {
  const read = (file) =>
    file.endsWith('real-prints-2.zip')
      ? buildZip([{ name: 'c.png', encrypted: false, method: 0 }])
      : file.endsWith('real-prints-3.zip')
        ? buildZip([{ name: 'd.png', method: 8 }])
        : buildZip([{ name: 'a.png' }]);
  const problems = checkEncryptedZips(
    ['real-prints.zip', 'real-prints-2.zip', 'real-prints-3.zip'].map((f) => LAB + f),
    read,
  );
  assert.equal(problems.length, 2);
  assert.match(problems[0], /real-prints-2\.zip: entry "c\.png" is not encrypted/);
  assert.match(problems[1], /real-prints-3\.zip: entry "d\.png" uses legacy ZipCrypto/);
});

test('a zip with another name, or in a subfolder of the lab, is refused', () => {
  const read = () => buildZip([{ name: 'a.png' }]);
  const problems = checkEncryptedZips(
    [
      LAB + 'prints.zip',
      LAB + 'real-prints-0.zip',
      LAB + 'real-prints-02.zip',
      LAB + 'more/real-prints-2.zip',
    ],
    read,
  );
  assert.equal(problems.length, 4);
  assert.match(problems[0], /prints\.zip: a zip here is named real-prints\.zip or real-prints-<n>\.zip/);
  assert.match(problems[3], /only encrypted \.zip files and a README/);
});

test('a file name that two zips carry is refused: extracting flat would overwrite one', () => {
  const read = zipsOf({
    'real-prints.zip': ['real-prints/a.png', 'real-prints/b.png'],
    'real-prints-2.zip': ['c.png', 'b.png'],
  });
  const problems = checkEncryptedZips(
    ['real-prints.zip', 'real-prints-2.zip'].map((f) => LAB + f),
    read,
  );
  assert.deepEqual(problems, [
    `${LAB}real-prints-2.zip: "b.png" is also in ${LAB}real-prints.zip; extracting every zip into one folder would overwrite one`,
  ]);
});

test('the same name is a duplicate whatever its folder or case inside the zip', () => {
  const dup = duplicateProblems({
    one: ['dir/Maintainer-Select-Screen.png'],
    two: ['maintainer-select-screen.PNG'],
    three: ['other\\maintainer-select-screen.png'],
  });
  assert.equal(dup.length, 2);
  assert.match(dup[0], /^two: "maintainer-select-screen.png" is also in one/);
  assert.match(dup[1], /^three: .* is also in one/);
});

test('a zip that names a file twice is refused, and directory entries are not files', () => {
  assert.deepEqual(duplicateProblems({ z: ['a.png', 'a.png'] }), [
    'z: "a.png" is in the zip more than once; extracting flat would overwrite one',
  ]);
  assert.deepEqual(duplicateProblems({ z: ['real-prints/', 'x/real-prints/', 'a.png'] }), []);
  assert.deepEqual(zipEntryNames(buildZip([{ name: 'real-prints/' }, { name: 'real-prints/a.png' }])), [
    'real-prints/a.png',
  ]);
  assert.deepEqual(zipEntryNames(Buffer.from('not a zip')), []);
});

test('the expected-rows file may be in any one zip and not in two', () => {
  const name = 'maintainer-gamesearch-expected.json';
  for (const holder of ['real-prints.zip', 'real-prints-2.zip', 'real-prints-3.zip']) {
    const read = zipsOf({
      'real-prints.zip': holder === 'real-prints.zip' ? ['a.png', name] : ['a.png'],
      'real-prints-2.zip': holder === 'real-prints-2.zip' ? ['b.png', name] : ['b.png'],
      'real-prints-3.zip': holder === 'real-prints-3.zip' ? ['c.png', name] : ['c.png'],
    });
    const files = ['real-prints.zip', 'real-prints-2.zip', 'real-prints-3.zip'].map((f) => LAB + f);
    assert.deepEqual(checkEncryptedZips(files, read), [], holder);
  }
  const twice = zipsOf({ 'real-prints.zip': [name], 'real-prints-2.zip': [name] });
  assert.equal(
    checkEncryptedZips(
      ['real-prints.zip', 'real-prints-2.zip'].map((f) => LAB + f),
      twice,
    ).length,
    1,
  );
});

test('a zip added alone is still compared with the committed ones', () => {
  const exists = () => true;
  const committed = [LAB + 'README.md', LAB + 'real-prints.zip'];
  assert.deepEqual(filesToCheck([LAB + 'real-prints-2.zip'], committed, exists), [
    LAB + 'README.md',
    LAB + 'real-prints.zip',
    LAB + 'real-prints-2.zip',
  ]);
  assert.deepEqual(filesToCheck([LAB + 'real-prints.zip'], committed, exists), committed, 'listed once');
  assert.deepEqual(
    filesToCheck([LAB + 'real-prints.zip'], committed, (file) => !file.endsWith('real-prints.zip')),
    [LAB + 'README.md'],
    'a staged deletion has nothing left to read',
  );
  assert.deepEqual(filesToCheck([`${LAB.replaceAll('/', '\\')}real-prints-2.zip`], [], exists), [
    LAB + 'real-prints-2.zip',
  ]);
});
