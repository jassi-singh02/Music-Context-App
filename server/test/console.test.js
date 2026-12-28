const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createConsole } = require('../lib/console');

const config = { listenedPileMinPlays: 50 };

// A database that answers every query with one tag, and remembers what it was asked.
function fakeDb(name) {
  const asked = [];
  return {
    configured: true,
    asked,
    query: async (text, params) => {
      asked.push({ text, params });
      return { rows: [{ id: 1, name, filters: {} }], rowCount: 1 };
    },
  };
}

function consoleFor(db, topAlbums = []) {
  return createConsole({
    config, db, lastfm: { getTopAlbums: async () => topAlbums }, makeClaude: () => ({ askJson: async () => ({}) }),
  });
}

async function withServer(app, fn) {
  const server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
}

test('two consoles in one server each use only their own database', async () => {
  const [one, two] = [fakeDb('from one'), fakeDb('from two')];
  const app = express();
  app.use('/one', consoleFor(one).router);
  app.use('/two', consoleFor(two).router);
  assert.equal(one.asked.length + two.asked.length, 0, 'creating a console runs no queries');

  await withServer(app, async base => {
    const first = await (await fetch(`${base}/one/tags`)).text();
    assert.match(first, /from one/);
    assert.ok(one.asked.length > 0);
    assert.equal(two.asked.length, 0);

    const second = await (await fetch(`${base}/two/tags`)).text();
    assert.match(second, /from two/);
    assert.doesNotMatch(second, /from one/);
  });
});

test('without a database, the shelf says so and the chart still works', async () => {
  const app = express();
  app.use('/api', consoleFor({ configured: false }, [{ name: 'Tim' }]).router);
  await withServer(app, async base => {
    assert.equal((await fetch(`${base}/api/collection`)).status, 503);
    assert.deepEqual(await (await fetch(`${base}/api/albums?period=7day`)).json(), [{ name: 'Tim' }]);
  });
});
